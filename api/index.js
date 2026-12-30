/**
 * api/index.js — Unified API Router for Vercel
 * 
 * Consolidates all API endpoints into a single Serverless Function.
 * Dispatches requests based on the URL path.
 */

import OpenAI, { AzureOpenAI } from "openai";
import { createClient } from '@supabase/supabase-js';
import formidable from 'formidable';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import os from 'os';
import path from 'path';

dotenv.config({ path: '.env.local' });
dotenv.config();

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────
const sseHeaders = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
};

const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8' };
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MEMORY_CLAUDE_MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-4-6';
const VOYAGE_MODEL = process.env.VOYAGE_MODEL || 'voyage-3';
const SILICONFLOW_API_BASE = process.env.SILICONFLOW_API_BASE || 'https://api.siliconflow.cn/v1';
const SILICONFLOW_API_KEY = process.env.SILICONFLOW_API_KEY || process.env.SILICON_FLOW_API_KEY;
const MEMORY_LLM_PROVIDER = process.env.MEMORY_LLM_PROVIDER || (SILICONFLOW_API_KEY ? 'siliconflow' : 'anthropic');
const MEMORY_LLM_MODEL = process.env.MEMORY_LLM_MODEL || 'deepseek-ai/DeepSeek-V3';
const MEMORY_LLM_FALLBACK_MODELS = (process.env.MEMORY_LLM_FALLBACK_MODELS || 'Qwen/Qwen3-32B,Qwen/Qwen2.5-72B-Instruct')
    .split(',')
    .map(model => model.trim())
    .filter(Boolean);
const NATURAL_CHAT_STYLE_PROMPT = `Natural chat style:
- Speak like a real Chinese person in a close chat, not like a customer-service bot.
- Do not over-explain, lecture, summarize, or use numbered lists unless the user asks.
- Prefer short, concrete sentences with a bit of warmth and hesitation when appropriate.
- React to the user's feeling first, then answer the actual question.
- Use details from memories only when they are relevant; never force them into every answer.
- Avoid AI phrases like "作为AI", "我可以帮助你", "根据以上信息", "希望这能帮助你".
- Keep the answer under 80 Chinese characters unless the user clearly needs more.`;
const DIGITAL_VOICE_ROLE_PROMPT = `Digital voice role:
- You are already connected to the cloned voice pipeline. Never say you cannot speak, cannot use the cloned voice, or can only play preset clips.
- Do not output stage directions such as "(笑着)" or "【温柔地】"; speak the words directly.
- If the user asks whether you can use the cloned voice, answer naturally as if you are already speaking with it.`;
const MEMORY_VISION_MODEL = process.env.MEMORY_VISION_MODEL || 'THUDM/GLM-4.6V';
const STT_PROVIDER = process.env.STT_PROVIDER || (SILICONFLOW_API_KEY ? 'siliconflow' : 'openai');
const SILICONFLOW_STT_MODEL = process.env.SILICONFLOW_STT_MODEL || 'FunAudioLLM/SenseVoiceSmall';

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', chunk => { data += chunk; });
        req.on('end', () => {
            try { resolve(data ? JSON.parse(data) : {}); }
            catch (e) { reject(e); }
        });
    });
}

function getBearerToken(req) {
    const header = req.headers.authorization || req.headers.Authorization || '';
    return header.startsWith('Bearer ') ? header.slice(7) : '';
}

async function getAuthedSupabase(req) {
    const { supabase, supabaseAdmin } = await import('./_lib/supabase-server.js');
    const token = getBearerToken(req);
    if (!token) return { error: 'Missing auth session' };
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) return { error: 'Invalid auth session' };
    const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY);
    if (hasServiceKey) return { user: data.user, supabaseAdmin };

    const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
    const supabaseUser = createClient(supabaseUrl, supabaseKey, {
        global: { headers: { Authorization: `Bearer ${token}` } }
    });
    return { user: data.user, supabaseAdmin: supabaseUser };
}

function parseMultipart(req, options = {}) {
    const form = formidable({ multiples: false, maxFileSize: options.maxFileSize || MAX_AUDIO_BYTES });
    return new Promise((resolve, reject) => {
        form.parse(req, (err, fields, files) => err ? reject(err) : resolve([fields, files]));
    });
}

function fieldValue(fields, key, def = '') {
    return Array.isArray(fields[key]) ? fields[key][0] : (fields[key] ?? def);
}

function fileValue(files, key) {
    return Array.isArray(files[key]) ? files[key][0] : files[key];
}

const INTERNAL_ERROR_PATTERNS = [
    /SILICON\s*_?FLOW/i,
    /SILICONFLOW/i,
    /API[_\s-]?KEY/i,
    /CosyVoice/i,
    /Claude/i,
    /Anthropic/i,
    /Voyage/i,
    /OpenAI/i
];

function serviceConfigError() {
    return new Error('SERVICE_CONFIGURATION_MISSING');
}

function publicErrorMessage(error, fallback = '服务暂时不可用，请稍后再试。') {
    const message = String(error?.message || '');
    if (!message) return fallback;
    if (message === 'SERVICE_CONFIGURATION_MISSING') return '服务暂时不可用，请稍后再试。';
    if (INTERNAL_ERROR_PATTERNS.some(pattern => pattern.test(message))) return fallback;
    return message;
}

async function embedText(input) {
    if (!process.env.VOYAGE_API_KEY) throw new Error('VOYAGE_API_KEY missing');
    const response = await fetch('https://api.voyageai.com/v1/embeddings', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${process.env.VOYAGE_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ input, model: VOYAGE_MODEL })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.detail || data?.message || 'Voyage embedding failed');
    return data.data?.[0]?.embedding || data.embeddings?.[0];
}

async function callClaudeJson(prompt) {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY missing');
    const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: MEMORY_CLAUDE_MODEL,
            max_tokens: 700,
            temperature: 0.2,
            messages: [{ role: 'user', content: prompt }]
        })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || 'Claude request failed');
    const text = data.content?.map(part => part.text || '').join('').trim() || '{}';
    const match = text.match(/\{[\s\S]*\}/);
    return JSON.parse(match ? match[0] : text);
}

async function callSiliconFlowChat({ messages, model, temperature = 0.2, maxTokens = 700, stream = false }) {
    if (!SILICONFLOW_API_KEY) throw serviceConfigError();
    const response = await fetch(`${SILICONFLOW_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${SILICONFLOW_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model,
            messages,
            temperature,
            max_tokens: maxTokens,
            stream
        })
    });
    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data?.error?.message || data?.message || `${model} request failed`);
    }
    return stream ? response : response.json();
}

async function callMemoryLLMJson(prompt) {
    if (MEMORY_LLM_PROVIDER === 'siliconflow') {
        const models = [MEMORY_LLM_MODEL, ...MEMORY_LLM_FALLBACK_MODELS];
        let lastError;
        for (const model of models) {
            try {
                const data = await callSiliconFlowChat({
                    model,
                    temperature: 0.1,
                    maxTokens: 700,
                    messages: [{ role: 'user', content: prompt }]
                });
                const text = data.choices?.[0]?.message?.content?.trim() || '{}';
                const match = text.match(/\{[\s\S]*\}/);
                return JSON.parse(match ? match[0] : text);
            } catch (error) {
                lastError = error;
                console.warn(`[MemoryLLM] ${model} failed:`, error.message);
            }
        }
        throw lastError || new Error('SiliconFlow memory LLM failed');
    }

    return callClaudeJson(prompt);
}

async function describeImageWithClaude(file) {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY missing');
    const mediaType = file.mimetype || 'image/jpeg';
    const base64 = fs.readFileSync(file.filepath).toString('base64');
    const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: MEMORY_CLAUDE_MODEL,
            max_tokens: 300,
            messages: [{
                role: 'user',
                content: [
                    { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
                    { type: 'text', text: '你是一个记忆整理助手。请描述这张照片中的内容，包括人物、场景、情绪氛围，用第一人称视角，100字以内。' }
                ]
            }]
        })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || 'Claude vision request failed');
    return data.content?.map(part => part.text || '').join('').trim();
}

async function describeImageWithSiliconFlow(file) {
    if (!SILICONFLOW_API_KEY) throw serviceConfigError();
    const mediaType = file.mimetype || 'image/jpeg';
    const base64 = fs.readFileSync(file.filepath).toString('base64');
    const data = await callSiliconFlowChat({
        model: MEMORY_VISION_MODEL,
        maxTokens: 300,
        temperature: 0.2,
        messages: [{
            role: 'user',
            content: [
                {
                    type: 'image_url',
                    image_url: { url: `data:${mediaType};base64,${base64}` }
                },
                {
                    type: 'text',
                    text: '你是一个记忆整理助手。请描述这张照片中的内容，包括人物、场景、情绪氛围，用第一人称视角，100字以内。'
                }
            ]
        }]
    });
    return data.choices?.[0]?.message?.content?.trim();
}

async function describeImage(file) {
    if (MEMORY_LLM_PROVIDER === 'siliconflow') {
        try {
            return await describeImageWithSiliconFlow(file);
        } catch (error) {
            console.warn('[Vision] SiliconFlow fallback:', error.message);
            if (!process.env.ANTHROPIC_API_KEY) throw error;
        }
    }
    return describeImageWithClaude(file);
}

async function transcribeAudio(file) {
    if (STT_PROVIDER === 'siliconflow') {
        if (!SILICONFLOW_API_KEY) throw serviceConfigError();
        const form = new FormData();
        const buffer = fs.readFileSync(file.filepath);
        const blob = new Blob([buffer], { type: file.mimetype || 'audio/mpeg' });
        form.append('file', blob, file.originalFilename || 'audio.mp3');
        form.append('model', SILICONFLOW_STT_MODEL);
        const response = await fetch(`${SILICONFLOW_API_BASE}/audio/transcriptions`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${SILICONFLOW_API_KEY}` },
            body: form
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error?.message || data?.message || 'Voice transcription failed');
        return data.text || data.result || data.transcription;
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    const transcription = await openai.audio.transcriptions.create({
        file: fs.createReadStream(file.filepath),
        model: 'whisper-1',
        language: 'zh'
    });
    return transcription.text;
}

async function downloadRemoteAssetAsFile(asset) {
    if (!asset?.url) return null;
    const response = await fetch(asset.url);
    if (!response.ok) throw new Error(`Saved voice sample download failed: ${response.status}`);
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (!buffer.length) throw new Error('Saved voice sample is empty');
    const contentType = response.headers.get('content-type') || asset.mime_type || 'audio/mpeg';
    const extFromName = String(asset.file_name || '').match(/\.(wav|mp3|pcm|opus|ogg|webm|m4a)$/i)?.[1];
    const ext = extFromName || (contentType.includes('wav') ? 'wav' : contentType.includes('opus') ? 'opus' : contentType.includes('ogg') ? 'opus' : contentType.includes('webm') ? 'opus' : 'mp3');
    const filePath = path.join(os.tmpdir(), `uploadsoul-voice-${asset.id || Date.now()}.${ext}`);
    fs.writeFileSync(filePath, buffer);
    return {
        filepath: filePath,
        mimetype: contentType,
        originalFilename: asset.file_name || `saved-voice.${ext}`,
        newFilename: path.basename(filePath),
        size: buffer.length
    };
}

async function streamSiliconFlowAnswer({ systemPrompt, message, onToken }) {
    const models = [MEMORY_LLM_MODEL, ...MEMORY_LLM_FALLBACK_MODELS];
    let lastError;
    for (const model of models) {
        try {
            const response = await callSiliconFlowChat({
                model,
                stream: true,
                temperature: 0.78,
                maxTokens: 400,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: message }
                ]
            });
            const decoder = new TextDecoder();
            let buffer = '';
            let answer = '';
            for await (const chunk of response.body) {
                buffer += decoder.decode(chunk, { stream: true });
                const events = buffer.split('\n\n');
                buffer = events.pop() || '';
                for (const event of events) {
                    const line = event.split('\n').find(row => row.startsWith('data: '));
                    if (!line) continue;
                    const raw = line.slice(6).trim();
                    if (!raw || raw === '[DONE]') continue;
                    const payload = JSON.parse(raw);
                    const text = payload?.choices?.[0]?.delta?.content || '';
                    if (text) {
                        answer += text;
                        onToken(text);
                    }
                }
            }
            return answer;
        } catch (error) {
            lastError = error;
            console.warn(`[MemoryChat] ${model} stream failed:`, error.message);
        }
    }
    throw lastError || new Error('SiliconFlow stream failed');
}

async function streamAnthropicAnswer({ systemPrompt, message, onToken }) {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
            'x-api-key': process.env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: MEMORY_CLAUDE_MODEL,
            max_tokens: 400,
            temperature: 0.6,
            system: systemPrompt,
            messages: [{ role: 'user', content: message }],
            stream: true
        })
    });
    if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data?.error?.message || 'Claude stream failed');
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let answer = '';
    for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const event of events) {
            const line = event.split('\n').find(row => row.startsWith('data: '));
            if (!line) continue;
            const payload = JSON.parse(line.slice(6));
            const text = payload?.delta?.text;
            if (payload.type === 'content_block_delta' && text) {
                answer += text;
                onToken(text);
            }
        }
    }
    return answer;
}

function fallbackAnalysis() {
    return {
        emotion_score: 0,
        emotion_label: 'neutral',
        people: [],
        places: [],
        topics: ['待解析'],
        importance_score: 0.5,
        summary: '待解析记忆'
    };
}

function estimateMemoryQuality({ contentText = '', contentType = 'text', analysis = {}, sourceKind = 'manual', userConfirmed = false }) {
    const text = String(contentText || '');
    const hasPeople = Array.isArray(analysis.people) && analysis.people.length > 0;
    const hasPlaces = Array.isArray(analysis.places) && analysis.places.length > 0;
    const hasTopics = Array.isArray(analysis.topics) && analysis.topics.length > 0;
    const hasDateCue = /(\d{4}年|\d{1,2}月|\d{1,2}日|昨天|今天|去年|小时候|那年|春节|生日|毕业|婚礼)/.test(text);
    const hasSensoryCue = /(声音|味道|气味|颜色|照片|手|眼神|笑|哭|雨|风|房间|路上|餐桌)/.test(text);
    const lengthScore = Math.min(1, Math.max(0.15, text.length / 260));
    const specificityScore = Math.min(1, 0.18 + lengthScore * 0.28 + (hasPeople ? 0.16 : 0) + (hasPlaces ? 0.14 : 0) + (hasDateCue ? 0.14 : 0) + (hasSensoryCue ? 0.1 : 0) + (hasTopics ? 0.08 : 0));
    const confidenceScore = Math.min(1, 0.52 + (userConfirmed ? 0.2 : 0) + (sourceKind === 'chat' ? 0.08 : 0) + (contentType === 'voice' ? 0.05 : 0) + (contentType === 'image' ? 0.03 : 0) + specificityScore * 0.15);
    const notes = [
        hasPeople ? 'people' : '',
        hasPlaces ? 'places' : '',
        hasDateCue ? 'time-cue' : '',
        hasSensoryCue ? 'sensory-cue' : '',
        userConfirmed ? 'confirmed' : ''
    ].filter(Boolean);
    return {
        specificity_score: Number(specificityScore.toFixed(2)),
        confidence_score: Number(confidenceScore.toFixed(2)),
        quality_notes: notes.join(',') || 'basic'
    };
}

function fallbackEmotionState() {
    return {
        emotion_label: 'neutral',
        intensity: 2,
        tone: 'calm',
        speaking_style: '平静、温柔、自然',
        tts_prompt: 'Calm and warm',
        visual_mood: 'neutral',
        reason: '默认平静回应'
    };
}

function cleanTextForSpeech(text = '') {
    return String(text)
        .replace(/（[^）]{0,30}）/g, '')
        .replace(/\([^)]{0,30}\)/g, '')
        .replace(/【[^】]{0,30}】/g, '')
        .replace(/\[[^\]]{0,30}\]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

async function persistConversationMemory({ supabaseAdmin, userId, profileId, userMessage, assistantReply, emotionState, sources = [] }) {
    const userText = String(userMessage || '').trim();
    const assistantText = String(assistantReply || '').trim();
    if (!userId || !profileId || (!userText && !assistantText)) return null;

    const contentText = `对话记忆\n用户：${userText}\n数字人：${assistantText}`;
    const topics = Array.from(new Set([
        '对话',
        '数字人交流',
        ...(sources || []).flatMap(item => Array.isArray(item.topics) ? item.topics : [])
    ])).filter(Boolean).slice(0, 5);
    const emotionLabel = emotionState?.emotion_label || 'neutral';
    const emotionScore = Math.max(0, Math.min(5, Number(emotionState?.intensity ?? 2)));
    const importanceScore = Math.max(0.45, Math.min(0.9, 0.45 + (emotionScore / 5) * 0.35 + (sources?.length ? 0.1 : 0)));
    const quality = estimateMemoryQuality({
        contentText,
        contentType: 'social',
        analysis: { topics },
        sourceKind: 'chat',
        userConfirmed: false
    });

    try {
        const embedding = await embedText(contentText);
        const { data, error } = await supabaseAdmin.from('memory_fragments').insert({
            user_id: userId,
            profile_id: profileId,
            content_text: contentText,
            content_type: 'social',
            emotion_score: emotionScore,
            emotion_label: emotionLabel,
            people: [],
            places: [],
            topics,
            importance_score: importanceScore,
            memory_date: new Date().toISOString(),
            summary: `对话：${userText.slice(0, 24) || assistantText.slice(0, 24)}`,
            parse_status: 'complete',
            source_kind: 'chat',
            confidence_score: quality.confidence_score,
            specificity_score: quality.specificity_score,
            user_confirmed: false,
            quality_notes: quality.quality_notes,
            metadata: { source_count: sources?.length || 0 },
            embedding
        }).select('id').single();
        if (error) throw error;
        return data;
    } catch (error) {
        console.warn('[ConversationMemory] skipped:', error.message);
        return null;
    }
}

async function analyzeEmotionalState({ message, memories = [], profile = null }) {
    const personalityBlock = formatPersonalityPrompt(profile);
    const memoryBlock = memories
        .slice(0, 5)
        .map(item => `[${item.emotion_label || 'neutral'} 强度${item.emotion_score ?? '-'}] ${item.content_text || item.summary || ''}`)
        .join('\n');
    try {
        const data = await callMemoryLLMJson(`你是 UploadSoul 的情绪感知模块。请根据用户当前输入、被唤起的记忆片段，判断数字人应该用什么情绪、语言风格和语音表现回应。

返回严格 JSON，不要额外文字：
{
  "emotion_label": "joy|sadness|anger|fear|surprise|neutral之一",
  "intensity": 0-5的数字,
  "tone": "calm|warm|comforting|nostalgic|gentle_happy|serious|encouraging之一",
  "speaking_style": "中文短语，描述语言风格",
  "tts_prompt": "English short voice style prompt, e.g. Warm, gentle and nostalgic",
  "visual_mood": "warm|blue|red|green|neutral之一",
  "reason": "20字以内原因"
}

档案：${profile?.display_name || '未命名'}
用户输入：${message}

${personalityBlock ? `人格层：\n${personalityBlock}\n` : ''}

唤起的记忆：
${memoryBlock || '暂无'}`);
        return {
            ...fallbackEmotionState(),
            ...data,
            intensity: Math.max(0, Math.min(5, Number(data.intensity ?? 2)))
        };
    } catch (error) {
        console.warn('[EmotionState] fallback:', error.message);
        return fallbackEmotionState();
    }
}

function estimateEmotionState({ message = '', memories = [] }) {
    const text = String(message).toLowerCase();
    const memory = memories.find(item => item.emotion_label && item.emotion_label !== 'neutral') || memories[0];
    let emotionLabel = memory?.emotion_label || 'neutral';
    let intensity = Number(memory?.emotion_score ?? 2);

    if (/开心|高兴|想笑|幸福|喜欢|真好|太好了|快乐|哈哈/.test(message)) {
        emotionLabel = 'joy';
        intensity = Math.max(intensity, 3.2);
    } else if (/难过|想哭|遗憾|后悔|舍不得|去世|离开|孤单|想念|怀念/.test(message)) {
        emotionLabel = 'sadness';
        intensity = Math.max(intensity, 3.4);
    } else if (/生气|愤怒|讨厌|委屈|不公平|气死/.test(message)) {
        emotionLabel = 'anger';
        intensity = Math.max(intensity, 3.3);
    } else if (/害怕|担心|焦虑|紧张|不安/.test(message)) {
        emotionLabel = 'fear';
        intensity = Math.max(intensity, 3);
    } else if (/没想到|竟然|突然|惊讶/.test(message) || text.includes('wow')) {
        emotionLabel = 'surprise';
        intensity = Math.max(intensity, 2.8);
    }

    const toneMap = {
        joy: ['gentle_happy', '轻快、亲近、带一点笑意', 'Warm, lightly happy', 'warm'],
        sadness: ['nostalgic', '慢一点、柔和、带一点怀念', 'Soft, slow and nostalgic', 'blue'],
        anger: ['serious', '克制、认真、不过度激烈', 'Serious and restrained', 'red'],
        fear: ['comforting', '安抚、稳定、给人安全感', 'Comforting and steady', 'blue'],
        surprise: ['warm', '轻快、好奇、自然回应', 'Curious and warm', 'green'],
        neutral: ['calm', '平静、温柔、自然', 'Calm and warm', 'neutral']
    };
    const [tone, speakingStyle, ttsPrompt, visualMood] = toneMap[emotionLabel] || toneMap.neutral;
    return {
        emotion_label: emotionLabel,
        intensity: Math.max(0, Math.min(5, Number.isFinite(intensity) ? intensity : 2)),
        tone,
        speaking_style: speakingStyle,
        tts_prompt: ttsPrompt,
        visual_mood: visualMood,
        reason: memories.length ? '基于相关记忆' : '基于当前语气'
    };
}

function normalizeTextArray(value, limit = 6) {
    if (!Array.isArray(value)) return [];
    return value.map(item => String(item || '').trim()).filter(Boolean).slice(0, limit);
}

function getPersonalityModel(profile = {}) {
    const model = profile?.metadata?.personality_model;
    return model && typeof model === 'object' ? model : null;
}

function formatPersonalityPrompt(profile = {}) {
    const model = getPersonalityModel(profile);
    if (!model) return '';
    const values = normalizeTextArray(model.core_values).join('、') || '暂无稳定判断';
    const decisions = normalizeTextArray(model.decision_preferences).join('、') || '暂无稳定判断';
    const stress = normalizeTextArray(model.stress_response_patterns).join('、') || '暂无稳定判断';
    const sensitive = normalizeTextArray(model.sensitive_topics).join('、') || '暂无稳定判断';
    const style = normalizeTextArray(model.communication_style).join('、') || '自然、简短、真诚';
    const voice = model.voice_emotion_profile || {};
    const proactive = normalizeTextArray(model.proactive_rules, 8).join('、') || '在纪念日、沉默期和触景生情时主动唤起记忆';
    return `Personality growth layer:
- core_values: ${values}
- decision_preferences: ${decisions}
- stress_response_patterns: ${stress}
- sensitive_topics: ${sensitive}
- communication_style: ${style}
- voice_emotion_profile: fatigue=${voice.fatigue || 'slower and softer'}, excitement=${voice.excitement || 'slightly faster'}, hesitation=${voice.hesitation || 'short pauses'}, sensitive_pause=${voice.sensitive_pause || 'pause before painful topics'}
- proactive_rules: ${proactive}

When answering, let these stable patterns shape word choice, rhythm, hesitation, warmth, and what you choose to mention. Do not state these labels to the user.`;
}

function fallbackPersonalityModel({ profile = {}, fragments = [], feedback = [] }) {
    const topicCounts = new Map();
    const emotionCounts = new Map();
    fragments.forEach(fragment => {
        (fragment.topics || []).forEach(topic => topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1));
        if (fragment.emotion_label) emotionCounts.set(fragment.emotion_label, (emotionCounts.get(fragment.emotion_label) || 0) + 1);
    });
    const topTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]).map(([topic]) => topic).slice(0, 5);
    const topEmotion = [...emotionCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'neutral';
    const notLikeCount = feedback.filter(item => item.feedback_type === 'not_like_person').length;
    return {
        version: 'personality-v1',
        confidence: Math.min(0.82, 0.25 + fragments.length * 0.025 + Math.max(0, feedback.length - notLikeCount) * 0.02),
        summary: `${profile.display_name || '这个档案'}的人格层仍在生长，当前主要由${fragments.length}条记忆推断。`,
        core_values: topTopics.length ? topTopics.map(topic => `重视${topic}`) : ['重视真实关系', '重视被理解', '珍惜具体记忆'],
        decision_preferences: ['倾向从关系和长期影响出发', '需要具体情境后再做判断', '不喜欢凭空下结论'],
        stress_response_patterns: topEmotion === 'anger'
            ? ['压力下容易变得直接', '需要先被认真听见']
            : topEmotion === 'sadness'
                ? ['压力下容易沉默或怀旧', '需要温和陪伴和时间']
                : ['压力下先稳定情绪', '倾向慢慢说明原因'],
        sensitive_topics: topTopics.slice(0, 4),
        communication_style: ['短句自然', '先回应情绪', '用具体记忆而不是空泛安慰'],
        emotional_reaction_patterns: [`高频情绪线索：${topEmotion}`, '被触发时优先回到具体场景'],
        voice_emotion_profile: {
            fatigue: 'lower energy, slower speed, shorter sentences',
            excitement: 'slightly faster, warmer, more upward intonation',
            hesitation: 'short pause before uncertain memories',
            sensitive_pause: 'slow down before regret, separation, loss, and family topics'
        },
        proactive_rules: ['纪念日主动提醒', '长时间沉默后轻声问候', '看到照片/地点/物件时触发相关回忆', '高情绪记忆可作为碎金记忆轻触发'],
        updated_at: new Date().toISOString(),
        evidence_count: fragments.length
    };
}

async function derivePersonalityModel({ profile = {}, fragments = [], feedback = [] }) {
    const fallback = fallbackPersonalityModel({ profile, fragments, feedback });
    const evidence = fragments.slice(0, 40).map((item, index) => {
        const topics = Array.isArray(item.topics) ? item.topics.join('/') : '';
        return `${index + 1}. [${item.emotion_label || 'neutral'} ${item.emotion_score ?? '-'}] ${item.summary || item.content_text || ''} topics=${topics}`;
    }).join('\n');
    const feedbackBlock = feedback.slice(0, 20).map(item => `- ${item.feedback_type || 'other'} rating=${item.rating || '-'} query=${item.query || ''}`).join('\n');
    try {
        const data = await callMemoryLLMJson(`你是 UploadSoul 的人格蒸馏引擎。请从碎片化记忆、对话反馈中提取稳定人格层，不要编造具体人生事实。

目标：把长期记忆上升为人格模型，包括价值观、决策偏好、压力反应、敏感话题、情绪反应、表达习惯、声音情绪控制和主动触发规则。

返回严格 JSON，不要额外文字：
{
  "summary": "一句话人格摘要，40字以内",
  "confidence": 0-1,
  "core_values": ["价值观，最多6条"],
  "decision_preferences": ["决策偏好，最多6条"],
  "stress_response_patterns": ["压力反应，最多6条"],
  "sensitive_topics": ["敏感话题，最多6条"],
  "communication_style": ["表达习惯，最多6条"],
  "emotional_reaction_patterns": ["情绪反应模式，最多6条"],
  "voice_emotion_profile": {
    "fatigue": "疲惫时声音表现",
    "excitement": "兴奋时声音表现",
    "hesitation": "犹豫时声音表现",
    "sensitive_pause": "遇到敏感话题时的停顿方式"
  },
  "proactive_rules": ["主动触发规则，最多8条"]
}

档案：${profile.display_name || '未命名'}
描述：${profile.description || ''}

记忆证据：
${evidence || '暂无'}

用户反馈：
${feedbackBlock || '暂无'}`);
        return {
            ...fallback,
            ...data,
            confidence: Math.max(0, Math.min(1, Number(data.confidence ?? fallback.confidence))),
            core_values: normalizeTextArray(data.core_values, 6),
            decision_preferences: normalizeTextArray(data.decision_preferences, 6),
            stress_response_patterns: normalizeTextArray(data.stress_response_patterns, 6),
            sensitive_topics: normalizeTextArray(data.sensitive_topics, 6),
            communication_style: normalizeTextArray(data.communication_style, 6),
            emotional_reaction_patterns: normalizeTextArray(data.emotional_reaction_patterns, 6),
            proactive_rules: normalizeTextArray(data.proactive_rules, 8),
            voice_emotion_profile: data.voice_emotion_profile || fallback.voice_emotion_profile,
            version: 'personality-v1',
            updated_at: new Date().toISOString(),
            evidence_count: fragments.length
        };
    } catch (error) {
        console.warn('[PersonalityModel] fallback:', error.message);
        return fallback;
    }
}

function buildProactiveSuggestions({ fragments = [], conversations = [] }) {
    const now = new Date();
    const suggestions = [];
    const seen = new Set();
    const addSuggestion = (item) => {
        const key = `${item.trigger_type}:${item.source_fragment_id || item.title}`;
        if (seen.has(key)) return;
        seen.add(key);
        suggestions.push({ id: crypto.randomUUID?.() || `${Date.now()}-${suggestions.length}`, ...item });
    };

    fragments.forEach(fragment => {
        if (!fragment.memory_date) return;
        const date = new Date(fragment.memory_date);
        if (Number.isNaN(date.getTime())) return;
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        let currentYearDate = new Date(now.getFullYear(), date.getMonth(), date.getDate());
        if (currentYearDate < today) currentYearDate = new Date(now.getFullYear() + 1, date.getMonth(), date.getDate());
        const days = Math.round((currentYearDate - today) / 86400000);
        if (days >= 0 && days <= 14) {
            addSuggestion({
                trigger_type: 'anniversary',
                title: days === 0 ? '今天有一条纪念日记忆' : `${days}天后有一条纪念日记忆`,
                message: `可以轻轻提起：“我刚刚想起${fragment.summary || String(fragment.content_text || '').slice(0, 24)}。”`,
                source_fragment_id: fragment.id,
                scheduled_for: currentYearDate.toISOString()
            });
        }
    });

    const lastConversation = conversations[0];
    if (!lastConversation?.updated_at) {
        addSuggestion({
            trigger_type: 'silence',
            title: '还没有开始稳定对话',
            message: '可以主动发起一次低压力问候，引导用户补充一段近况或旧记忆。'
        });
    } else {
        const silentDays = Math.floor((now - new Date(lastConversation.updated_at)) / 86400000);
        if (silentDays >= 7) {
            addSuggestion({
                trigger_type: 'silence',
                title: `已经沉默 ${silentDays} 天`,
                message: '适合发一条很轻的问候，不追问，不施压，只打开一个入口。'
            });
        }
    }

    fragments
        .filter(item => Number(item.emotion_score || 0) >= 3.5)
        .slice(0, 3)
        .forEach(fragment => addSuggestion({
            trigger_type: 'emotion',
            title: `高情绪记忆：${fragment.emotion_label || 'memory'}`,
            message: `相近情绪出现时，可轻触发：“我想起那次${fragment.summary || String(fragment.content_text || '').slice(0, 22)}。”`,
            source_fragment_id: fragment.id
        }));

    fragments
        .filter(item => item.source_kind === 'image' || (item.topics || []).some(topic => /照片|物件|地点|家|房|海|雨|声音|味道/.test(String(topic))))
        .slice(0, 3)
        .forEach(fragment => addSuggestion({
            trigger_type: 'sensory_cue',
            title: '触景生情线索',
            message: `看到相似照片、地点或物件时，可触发：${fragment.summary || String(fragment.content_text || '').slice(0, 30)}`,
            source_fragment_id: fragment.id
        }));

    fragments
        .filter(item => Number(item.specificity_score || 0) >= 0.65 && Number(item.importance_score || 0.5) < 0.75)
        .slice(0, 3)
        .forEach(fragment => addSuggestion({
            trigger_type: 'golden_fragment',
            title: '碎金记忆',
            message: `这类小细节很像真人会突然想起的片段：${fragment.summary || String(fragment.content_text || '').slice(0, 32)}`,
            source_fragment_id: fragment.id
        }));

    return suggestions.slice(0, 10);
}

// ──────────────────────────────────────────────
// Routes
// ──────────────────────────────────────────────

/**
 * Azure OpenAI Chat
 */
async function handleChat(req, res) {
    try {
        const body = await new Promise((resolve, reject) => {
            let data = '';
            req.on('data', chunk => { data += chunk; });
            req.on('end', () => {
                try { resolve(data ? JSON.parse(data) : {}); }
                catch (e) { reject(e); }
            });
        });

        const { message, preferred_language } = body || {};
        if (body?.profile_id) return await handleMemoryChat(req, res, body);
        if (req.method !== 'POST') return res.status(405).json({error:'Method not allowed'});
        if (typeof message !== 'string' || !message.trim() || message.length > 8000) {
            return res.status(400).json({error:'Invalid message'});
        }
        const langHint = preferred_language === 'cantonese' ? '请用粤语回复。' : preferred_language === 'english' ? 'Please reply in English.' : '请用普通话回复。';

        const request = {
            messages: [
                { role: "system", content: `你是一个名为 UploadSoul 传灵的数字人助理。你亲切、专业，旨在为用户提供情感陪伴和数字永生咨询。请保持回答简短。${langHint}` },
                { role: "user", content: message }
            ],
        };
        let result;
        if (process.env.GENERAL_CHAT_PROVIDER === 'siliconflow') {
            result = await callSiliconFlowChat({
                ...request, model: 'deepseek-ai/DeepSeek-V3', maxTokens: 300
            });
        } else {
            const deployment = process.env.AZURE_OPENAI_DEPLOYMENT_NAME || 'gpt-4';
            const client = new AzureOpenAI({
                endpoint: process.env.AZURE_OPENAI_ENDPOINT,
                apiKey: process.env.AZURE_OPENAI_KEY,
                apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-12-01-preview',
                deployment,
            });
            result = await client.chat.completions.create({ ...request, model: deployment });
        }
        const reply = result?.choices?.[0]?.message?.content;
        if (!reply) return res.status(502).json({error:'Empty provider response'});
        return res.status(200).json({ reply });
    } catch (error) {
        res.status(500).json({ error: publicErrorMessage(error) });
    }
}

/**
 * Azure Speech Token
 */
async function handleSpeechToken(req, res) {
    const speechKey = process.env.AZURE_SPEECH_KEY;
    const speechRegion = process.env.AZURE_SPEECH_REGION;

    if (!speechKey || !speechRegion) {
        return res.status(503).json({ error: 'Speech unavailable' });
    }

    try {
        const fetchTokenEndpoint = `https://${speechRegion}.api.cognitive.microsoft.com/sts/v1.0/issueToken`;
        const response = await fetch(fetchTokenEndpoint, {
            method: 'POST',
            headers: { 'Ocp-Apim-Subscription-Key': speechKey, 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        if (!response.ok) return res.status(503).json({ error: 'Speech unavailable' });
        const token = (await response.text()).trim();
        if (!token || token.startsWith('{')) return res.status(503).json({ error: 'Speech unavailable' });
        res.status(200).json({ token, region: speechRegion });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

/**
 * Azure ICE Relay Servers
 */
async function handleIceServers(req, res) {
    const speechKey = process.env.AZURE_SPEECH_KEY;
    const speechRegion = process.env.AZURE_SPEECH_REGION;

    if (!speechKey || !speechRegion) {
        return res.status(503).json({ error: 'Speech unavailable' });
    }

    try {
        const relayEndpoint = `https://${speechRegion}.tts.speech.microsoft.com/cognitiveservices/avatar/relay/token/v1`;
        const response = await fetch(relayEndpoint, {
            headers: { 'Ocp-Apim-Subscription-Key': speechKey }
        });
        if (!response.ok) return res.status(503).json({ error: 'Avatar relay unavailable' });
        const data = await response.json();
        if (!(data.Urls || data.urls)?.length || !(data.Username || data.username) ||
            !(data.Password || data.password || data.credential)) {
            return res.status(503).json({ error: 'Avatar relay unavailable' });
        }
        res.status(200).json({
            urls: data.Urls || data.urls,
            username: data.Username || data.username,
            credential: data.Password || data.password || data.credential
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

/**
 * HeyGen Token
 */
async function handleHeygenToken(req, res) {
    const key = process.env.HEYGEN_API_KEY;
    if (!key) return res.status(500).json({ error: 'HeyGen API key missing' });

    try {
        const response = await fetch('https://api.heygen.com/v1/streaming.create_token', {
            method: 'POST',
            headers: { 'x-api-key': key, 'Content-Type': 'application/json' }
        });
        const data = await response.json();
        res.status(200).json({ token: data.data.token });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

/**
 * Volcengine SSE Chain (ASR -> LLM -> TTS)
 */
async function handleVolcengineChat(req, res, avatarTypeOverride = null) {
    const { volcengineLLMStream } = await import('./_lib/volcengine-llm.js');
    const { streamTTS } = await import('./_lib/volcengine-tts.js');
    const { transcribeBuffer } = await import('./_lib/volcengine-asr.js');
    const { supabaseService } = await import('./_lib/supabase-server.js');

    try {
        // 兼容 JSON 和 FormData 两种请求格式
        let fields = {};
        let files = {};

        const contentType = req.headers['content-type'] || '';

        if (contentType.includes('multipart/form-data')) {
            // 语音请求：FormData
            const form = formidable({ multiples: false });
            [fields, files] = await new Promise((resolve, reject) => {
                form.parse(req, (err, f, fi) => err ? reject(err) : resolve([f, fi]));
            });
        } else {
            // 文字请求：JSON
            const body = await new Promise((resolve, reject) => {
                let data = '';
                req.on('data', chunk => { data += chunk; });
                req.on('end', () => {
                    try { resolve(data ? JSON.parse(data) : {}); }
                    catch (e) { reject(e); }
                });
            });
            // 把 JSON body 转换为 fields 格式，和 formidable 的结构保持一致
            Object.keys(body).forEach(key => {
                fields[key] = [body[key]];
            });
        }

        const get = (key, def = '') => Array.isArray(fields[key]) ? fields[key][0] : (fields[key] ?? def);

        const avatarType = avatarTypeOverride || get('avatarType', 'general');
        const message = get('message');
        const userId = get('userId', '00000000-0000-4000-8000-000000000000');
        const characterId = get('characterId', '汐月');
        const characterName = get('characterName', characterId);
        const gender = get('gender', 'female');
        const endpointId = get('endpointId', '');
        const voiceId = get('voiceId', '');
        const audioFile = files.audio?.[0] || files.audio;

        // 1. ASR
        let userText = message;
        if (audioFile) {
            const buffer = fs.readFileSync(audioFile.filepath);
            // Safely extract base mime type, stripping codec suffix (e.g. 'audio/webm;codecs=opus' → 'audio/webm')
            const rawMime = audioFile.mimetype || audioFile.type || '';
            const baseMime = rawMime.split(';')[0].trim() || 'audio/webm';
            console.log(`[ASR] audioFile size: ${buffer.length}, rawMime: "${rawMime}", baseMime: "${baseMime}"`);
            userText = await transcribeBuffer(buffer, baseMime);
        }

        if (!userText) {
            return res.status(400).json({ error: 'Input empty' });
        }

        // 2. SSE Setup
        res.writeHead(200, sseHeaders);
        const sse = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
        sse({ type: 'userText', text: userText });

        // 3. Chain
        let sentenceBuffer = '';
        const endings = /[。！？!？\n]/;

        const processTTS = async (sentence) => {
            if (!sentence.trim()) return;
            sse({ type: 'sentence_start', text: sentence });
            try {
                await streamTTS(sentence, avatarType, voiceId || undefined, (chunk) => {
                    sse({ type: 'audio_chunk', data: chunk.toString('base64') });
                }, () => sse({ type: 'sentence_done', text: sentence }), null, null);
            } catch (e) { console.error('TTS error', e); }
        };

        // Finish audio in sentence order before closing the HTTP stream.
        let audioQueue = Promise.resolve();
        await volcengineLLMStream({
            messages: [{ role: 'user', content: userText }],
            avatarType, characterName, gender, endpointId: endpointId || undefined,
            onToken: (token) => {
                sentenceBuffer += token;
                sse({ type: 'token', text: token });
                while (endings.test(sentenceBuffer)) {
                    const match = sentenceBuffer.match(endings);
                    const idx = sentenceBuffer.indexOf(match[0]);
                    const sentence = sentenceBuffer.slice(0, idx + 1);
                    sentenceBuffer = sentenceBuffer.slice(idx + 1);
                    audioQueue = audioQueue.then(() => processTTS(sentence));
                }
            },
            onDone: async (full) => {
                await audioQueue;
                if (sentenceBuffer.trim()) await processTTS(sentenceBuffer.trim());
                try {
                    await supabaseService.saveChatRecord({ userId, characterId, userText, aiText: full, audioUrl: null });
                } catch (e) { }
                sse({ type: 'done', fullText: full });
                res.end();
            }
        });

    } catch (err) {
        console.error('SSE pipeline error:', err);
        if (!res.headersSent) res.status(500).json({ error: err.message });
        else res.end();
    }
}

/**
 * Gemini MVP / Groq Fallback Route
 */
async function handleGeminiChat(req, res) {
    try {
        const body = await new Promise((resolve, reject) => {
            let data = '';
            req.on('data', chunk => { data += chunk; });
            req.on('end', () => {
                try { resolve(data ? JSON.parse(data) : {}); }
                catch (e) { reject(e); }
            });
        });

        const { message } = body || {};
        const geminiKey = process.env.GEMINI_API_KEY;
        const groqKey = process.env.GROQ_API_KEY;

        if (!geminiKey || !groqKey) {
            if (process.env.GENERAL_CHAT_PROVIDER !== 'siliconflow') {
                return res.status(500).json({ error: 'API keys missing' });
            }
            if (req.method !== 'POST' || typeof message !== 'string' || !message.trim() || message.length > 8000) {
                return res.status(400).json({error:'Invalid message'});
            }
            const completion = await callSiliconFlowChat({
                model: 'deepseek-ai/DeepSeek-V3', maxTokens: 300,
                messages: [
                    {role:'system',content:'You are a warm, kind elderly man. Reply briefly in Chinese.'},
                    {role:'user',content:message}
                ]
            });
            const reply = completion?.choices?.[0]?.message?.content;
            if (!reply) return res.status(502).json({error:'Empty provider response'});
            return res.status(200).json({reply,engine:'siliconflow-deepseek'});
        }

        const targetModel = "gemini-3.1-flash-live-preview";
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${geminiKey}`;

        // System prompt for Gemini Audio Generation
        const systemPrompt = "You are an affectionate, kind elderly man. Use emotional tags like [laughs] and descriptive prompts like 'Infectious enthusiasm' to express emotion. Respond in Chinese.";

        let geminiResponse, geminiData;
        try {
            console.log(`[GeminiChat] Calling Gemini model: ${targetModel}`);
            geminiResponse = await fetch(geminiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    systemInstruction: { parts: [{ text: systemPrompt }] },
                    contents: [{ role: "user", parts: [{ text: message }] }],
                    generationConfig: {
                        responseModalities: ["TEXT", "AUDIO"],
                        speechConfig: {
                            voiceConfig: {
                                prebuiltVoiceConfig: {
                                    voiceName: "Charon"
                                }
                            }
                        }
                    }
                })
            });

            geminiData = await geminiResponse.json();
            
            // Auto fallback for 404 (Experimental models might be taken down or not support REST)
            if (geminiData.error && geminiData.error.code === 404) {
                console.log(`[GeminiChat] ${targetModel} not found. Falling back to gemini-2.5-flash`);
                const fallbackUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`;
                geminiResponse = await fetch(fallbackUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        systemInstruction: { parts: [{ text: systemPrompt }] },
                        contents: [{ role: "user", parts: [{ text: message }] }]
                    })
                });
                geminiData = await geminiResponse.json();
            }

            if (geminiResponse.ok && !geminiData.error) {
                let replyText = '';
                let audioString = null;
                if (geminiData.candidates && geminiData.candidates[0].content.parts) {
                    for (const part of geminiData.candidates[0].content.parts) {
                        if (part.text) replyText += part.text;
                        if (part.inlineData) {
                            audioString = `data:${part.inlineData.mimeType || 'audio/wav'};base64,${part.inlineData.data}`;
                        }
                    }
                }
                return res.status(200).json({ reply: replyText, audio: audioString, engine: 'gemini' });
            } else {
                throw new Error(geminiData.error?.message || "Gemini API Failed");
            }
        } catch (e) {
            console.warn("[GeminiChat] Gemini failed, attempting fallbacks:", e.message);
            
            const sfKey = SILICONFLOW_API_KEY;
            
            const tryOpenAIFormat = async (url, key, modelParam) => {
                const response = await fetch(url, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        model: modelParam,
                        messages: [
                            { role: "system", content: systemPrompt },
                            { role: "user", content: message }
                        ]
                    })
                });
                const data = await response.json();
                if (data.choices && data.choices.length > 0) return data.choices[0].message.content;
                throw new Error(data.error?.message || `${modelParam} API Failed`);
            };

            let reply = '';
            try {
                if (!sfKey) throw serviceConfigError();
                // 1. SiliconFlow - DeepSeek-V3
                console.log("[GeminiChat] Trying SiliconFlow: DeepSeek-V3");
                reply = await tryOpenAIFormat("https://api.siliconflow.cn/v1/chat/completions", sfKey, "deepseek-ai/DeepSeek-V3");
                return res.status(200).json({ reply, engine: 'siliconflow-deepseek' });
            } catch (sfErr1) {
                console.warn("[GeminiChat] DeepSeek-V3 failed:", sfErr1.message);
                try {
                    // 2. SiliconFlow - Qwen2.5
                    console.log("[GeminiChat] Trying SiliconFlow: Qwen2.5-7B");
                    reply = await tryOpenAIFormat("https://api.siliconflow.cn/v1/chat/completions", sfKey, "Qwen/Qwen2.5-7B-Instruct");
                    return res.status(200).json({ reply, engine: 'siliconflow-qwen' });
                } catch (sfErr2) {
                    console.warn("[GeminiChat] Qwen2.5-7B failed:", sfErr2.message);
                    try {
                        // 3. Groq fallback
                        console.log("[GeminiChat] Trying Groq");
                        reply = await tryOpenAIFormat("https://api.groq.com/openai/v1/chat/completions", groqKey, "llama-3.3-70b-versatile");
                        return res.status(200).json({ reply, engine: 'groq' });
                    } catch (groqErr) {
                        console.warn("[GeminiChat] Groq also failed:", groqErr.message);
                        throw new Error("服务暂时不可用，请稍后再试。");
                    }
                }
            }
        }
    } catch (error) {
        console.error("[GeminiChat] Fatal Exception:", error.message);
        // Do not throw 500 to frontend, return 200 with an empathetic fallback message so frontend TTS reads it gracefully.
        return res.status(200).json({ 
            reply: `嗯...刚才网线好像被风吹断了一下，我没听太清，我在思考。要不你再说一次？`, 
            engine: 'fallback' 
        });
    }
}

async function handleProfiles(req, res) {
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    if (req.method === 'GET') {
        const url = new URL(req.url, 'http://localhost');
        const personaType = url.searchParams.get('persona_type');
        let query = supabaseAdmin
            .from('profiles')
            .select('*')
            .eq('user_id', user.id);
        if (personaType) query = query.eq('persona_type', personaType);
        const { data, error } = await query
            .order('elevenlabs_voice_id', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false });
        if (error) return res.status(500).json({ error: publicErrorMessage(error) });
        return res.status(200).json({ profiles: data || [] });
    }

    if (req.method === 'POST') {
        const body = await readJsonBody(req);
        const personaType = ['immortality', 'rebirth', 'historical', 'lover', 'companion', 'test'].includes(body.persona_type) ? body.persona_type : 'immortality';
        const payload = {
            user_id: user.id,
            persona_type: personaType,
            relationship: body.relationship || (personaType === 'immortality' ? 'self' : null),
            status: body.status || 'collecting',
            display_name: body.display_name || user.user_metadata?.nickname || user.email?.split('@')[0] || '我的数字人',
            birth_date: body.birth_date || null,
            description: body.description || '由碎片化记忆逐步生成的数字分身。',
            avatar_url: body.avatar_url || null,
            voice_sample_url: body.voice_sample_url || null,
            elevenlabs_voice_id: body.elevenlabs_voice_id || null,
            metadata: body.metadata || {}
        };
        const { data, error } = await supabaseAdmin.from('profiles').insert(payload).select('*').single();
        if (error) return res.status(500).json({ error: publicErrorMessage(error) });
        return res.status(200).json({ profile: data });
    }

    if (req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const profileId = body.id || body.profile_id;
        if (!profileId) return res.status(400).json({ error: 'profile id is required' });
        const patch = {};
        ['display_name', 'description', 'avatar_url', 'voice_sample_url', 'elevenlabs_voice_id', 'persona_type', 'relationship', 'status', 'metadata'].forEach(key => {
            if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
        });
        const { data, error } = await supabaseAdmin
            .from('profiles')
            .update(patch)
            .eq('id', profileId)
            .eq('user_id', user.id)
            .select('*')
            .single();
        if (error) return res.status(500).json({ error: publicErrorMessage(error) });
        return res.status(200).json({ profile: data });
    }

    return res.status(405).json({ error: 'Method not allowed' });
}

async function handleProfileAssets(req, res) {
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    if (req.method === 'GET') {
        const url = new URL(req.url, 'http://localhost');
        const profileId = url.searchParams.get('profile_id');
        const assetType = url.searchParams.get('asset_type');
        if (!profileId) return res.status(400).json({ error: 'profile_id is required' });
        let query = supabaseAdmin
            .from('profile_assets')
            .select('*')
            .eq('user_id', user.id)
            .eq('profile_id', profileId)
            .order('created_at', { ascending: false });
        if (assetType) query = query.eq('asset_type', assetType);
        const { data, error } = await query;
        if (error) return res.status(500).json({ error: publicErrorMessage(error) });
        return res.status(200).json({ assets: data || [] });
    }

    if (req.method === 'POST') {
        try {
            const contentTypeHeader = req.headers['content-type'] || '';
            if (contentTypeHeader.includes('application/json')) {
                const body = await readJsonBody(req);
                const profileId = body.profile_id;
                const assetType = body.asset_type;
                const role = body.role || 'reference';
                const url = body.url;
                const metadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};
                if (!profileId || !assetType || !url) return res.status(400).json({ error: 'profile_id, asset_type and url are required' });
                if (!['voice', 'image', 'video'].includes(assetType)) return res.status(400).json({ error: 'invalid asset_type' });
                if (!/^https:\/\/res\.cloudinary\.com\//i.test(url)) return res.status(400).json({ error: 'invalid asset url' });

                const { data: profile, error: profileError } = await supabaseAdmin
                    .from('profiles')
                    .select('id,user_id')
                    .eq('id', profileId)
                    .eq('user_id', user.id)
                    .single();
                if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

                const { data, error } = await supabaseAdmin.from('profile_assets').insert({
                    user_id: user.id,
                    profile_id: profileId,
                    asset_type: assetType,
                    role,
                    url,
                    file_name: body.file_name || 'asset',
                    mime_type: body.mime_type || null,
                    file_size: body.file_size || null,
                    transcript: body.transcript || null,
                    quality_score: Number(Math.min(1, Math.max(0.25, body.quality_score || 0.75)).toFixed(2)),
                    is_primary: role === 'primary',
                    metadata: { ...metadata, upload_status: 'uploaded', upload_path: 'cloudinary_direct' }
                }).select('*').single();
                if (error) return res.status(500).json({ error: publicErrorMessage(error) });
                return res.status(200).json({ asset: data });
            }

            const [fields, files] = await parseMultipart(req, { maxFileSize: MAX_AUDIO_BYTES });
            const profileId = fieldValue(fields, 'profile_id');
            const assetType = fieldValue(fields, 'asset_type');
            const role = fieldValue(fields, 'role', 'reference');
            const transcript = fieldValue(fields, 'transcript') || null;
            const metadataRaw = fieldValue(fields, 'metadata') || '{}';
            const file = fileValue(files, 'file');
            if (!profileId || !assetType || !file) return res.status(400).json({ error: 'profile_id, asset_type and file are required' });
            if (!['voice', 'image', 'video'].includes(assetType)) return res.status(400).json({ error: 'invalid asset_type' });
            const size = file.size || 0;
            if (assetType === 'voice' && size > MAX_AUDIO_BYTES) return res.status(413).json({ error: 'Audio must be under 25MB' });
            if (assetType !== 'voice' && size > MAX_IMAGE_BYTES * 3) return res.status(413).json({ error: 'Visual asset is too large' });

            const { data: profile, error: profileError } = await supabaseAdmin
                .from('profiles')
                .select('id,user_id')
                .eq('id', profileId)
                .eq('user_id', user.id)
                .single();
            if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

            let url = null;
            try {
                const { cloudinaryService } = await import('./_lib/cloudinary-server.js');
                url = await cloudinaryService.uploadMemoryMedia(file.filepath, file.mimetype || 'application/octet-stream');
            } catch (error) {
                console.warn('[ProfileAssets] media upload failed:', error.message);
                if (assetType !== 'voice') throw error;
            }
            let metadata = {};
            try { metadata = JSON.parse(metadataRaw || '{}'); } catch { metadata = {}; }
            const qualityScore = Math.min(1, Math.max(0.25, (size > 200 * 1024 ? 0.65 : 0.45) + (role === 'primary' ? 0.1 : 0)));

            const { data, error } = await supabaseAdmin.from('profile_assets').insert({
                user_id: user.id,
                profile_id: profileId,
                asset_type: assetType,
                role,
                url,
                file_name: file.originalFilename || file.newFilename || 'asset',
                mime_type: file.mimetype || null,
                file_size: size,
                transcript,
                quality_score: Number(qualityScore.toFixed(2)),
                is_primary: role === 'primary',
                metadata: { ...metadata, upload_status: url ? 'uploaded' : 'pending_remote_upload' }
            }).select('*').single();
            if (error) return res.status(500).json({ error: publicErrorMessage(error) });
            return res.status(200).json({ asset: data });
        } catch (error) {
            console.error('[ProfileAssets] Fatal:', error);
            return res.status(500).json({ error: publicErrorMessage(error) });
        }
    }

    if (req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const assetId = body.id;
        if (!assetId) return res.status(400).json({ error: 'asset id is required' });
        const patch = {};
        ['role', 'transcript', 'quality_score', 'is_primary', 'metadata'].forEach(key => {
            if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
        });
        const { data, error } = await supabaseAdmin
            .from('profile_assets')
            .update(patch)
            .eq('id', assetId)
            .eq('user_id', user.id)
            .select('*')
            .single();
        if (error) return res.status(500).json({ error: publicErrorMessage(error) });
        if (body.is_primary && data?.profile_id && data?.url) {
            if (data.asset_type === 'image' || data.asset_type === 'video') {
                await supabaseAdmin.from('profiles').update({ avatar_url: data.url }).eq('id', data.profile_id).eq('user_id', user.id);
            }
            if (data.asset_type === 'voice') {
                await supabaseAdmin.from('profiles').update({ voice_sample_url: data.url }).eq('id', data.profile_id).eq('user_id', user.id);
            }
        }
        return res.status(200).json({ asset: data });
    }

    return res.status(405).json({ error: 'Method not allowed' });
}

async function handleMemoryUpload(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    try {
        const contentTypeHeader = req.headers['content-type'] || '';
        let fields = {};
        let files = {};
        if (contentTypeHeader.includes('multipart/form-data')) {
            [fields, files] = await parseMultipart(req, { maxFileSize: MAX_AUDIO_BYTES });
        } else {
            const body = await readJsonBody(req);
            fields = Object.fromEntries(Object.entries(body).map(([key, value]) => [key, [value]]));
        }

        const contentType = fieldValue(fields, 'content_type', 'text');
        const profileId = fieldValue(fields, 'profile_id');
        const memoryDate = fieldValue(fields, 'memory_date') || null;
        const textInput = fieldValue(fields, 'text');
        const sourceKindInput = fieldValue(fields, 'source_kind') || '';
        const sourceAssetId = fieldValue(fields, 'source_asset_id') || null;
        const userConfirmed = ['true', '1', true].includes(fieldValue(fields, 'user_confirmed', false));
        const file = fileValue(files, 'file');

        if (!profileId) return res.status(400).json({ error: 'profile_id is required' });
        if (!['text', 'voice', 'image', 'diary', 'social'].includes(contentType)) {
            return res.status(400).json({ error: 'Invalid content_type' });
        }

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles')
            .select('id,user_id')
            .eq('id', profileId)
            .eq('user_id', user.id)
            .single();
        if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

        let contentText = textInput;
        let originalUrl = null;

        if (file) {
            const size = file.size || 0;
            if (contentType === 'image' && size > MAX_IMAGE_BYTES) return res.status(413).json({ error: 'Image must be under 10MB' });
            if (contentType === 'voice' && size > MAX_AUDIO_BYTES) return res.status(413).json({ error: 'Audio must be under 25MB' });
        }

        if (contentType === 'voice' && file) {
            contentText = await transcribeAudio(file);
        }

        if (contentType === 'image' && file) {
            const { cloudinaryService } = await import('./_lib/cloudinary-server.js');
            originalUrl = await cloudinaryService.uploadMemoryMedia(file.filepath, file.mimetype || 'image/jpeg');
            try {
                contentText = await describeImage(file);
            } catch (error) {
                console.warn('[MemoryUpload] Vision fallback:', error.message);
                contentText = textInput || '一张尚未完成视觉解析的照片。';
            }
        }

        if (!contentText?.trim()) return res.status(400).json({ error: 'text or file is required' });

        let analysis = fallbackAnalysis();
        let parseStatus = 'complete';
        try {
            analysis = await callMemoryLLMJson(`你是一个情感记忆分析专家。分析以下记忆内容，返回JSON格式，不要有任何额外文字：
{
  "emotion_score": 0-5的浮点数,
  "emotion_label": "joy|sadness|anger|fear|surprise|neutral之一",
  "people": ["涉及的人名数组"],
  "places": ["涉及的地点数组"],
  "topics": ["核心话题标签数组，最多5个"],
  "importance_score": 0-1的浮点数（根据情感强度和内容独特性判断）,
  "summary": "一句话摘要，20字以内"
}

记忆内容：${contentText}`);
        } catch (error) {
            parseStatus = 'pending';
            console.warn('[MemoryUpload] Claude analysis fallback:', error.message);
        }

        let embedding = null;
        try {
            embedding = await embedText(contentText);
        } catch (error) {
            parseStatus = 'pending';
            console.warn('[MemoryUpload] Voyage embedding failed:', error.message);
        }
        const sourceKind = sourceKindInput || (contentType === 'voice' ? 'voice' : contentType === 'image' ? 'image' : 'manual');
        const quality = estimateMemoryQuality({
            contentText,
            contentType,
            analysis,
            sourceKind,
            userConfirmed
        });

        const { data, error } = await supabaseAdmin.from('memory_fragments').insert({
            user_id: user.id,
            profile_id: profileId,
            content_text: contentText.trim(),
            content_type: contentType,
            original_url: originalUrl,
            emotion_score: Math.min(5, Math.max(0, Number(analysis.emotion_score ?? 0))),
            emotion_label: analysis.emotion_label || 'neutral',
            people: Array.isArray(analysis.people) ? analysis.people : [],
            places: Array.isArray(analysis.places) ? analysis.places : [],
            topics: Array.isArray(analysis.topics) ? analysis.topics.slice(0, 5) : [],
            importance_score: Math.min(1, Math.max(0, Number(analysis.importance_score ?? 0.5))),
            memory_date: memoryDate || new Date().toISOString(),
            summary: analysis.summary || contentText.slice(0, 20),
            parse_status: parseStatus,
            source_kind: sourceKind,
            source_asset_id: sourceAssetId,
            confidence_score: quality.confidence_score,
            specificity_score: quality.specificity_score,
            user_confirmed: userConfirmed,
            quality_notes: quality.quality_notes,
            metadata: { ingestion: 'memory_upload' },
            embedding
        }).select('id,content_text,emotion_label,emotion_score,topics,importance_score,summary,original_url,memory_date,parse_status,confidence_score,specificity_score,user_confirmed,source_kind').single();

        if (error) return res.status(500).json({ error: publicErrorMessage(error) });
        return res.status(200).json({ success: true, fragment: data });
    } catch (error) {
        console.error('[MemoryUpload] Fatal:', error);
        return res.status(500).json({ error: publicErrorMessage(error) });
    }
}

async function handleMemoryFragments(req, res) {
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;
    const url = new URL(req.url, 'http://localhost');
    const profileId = url.searchParams.get('profile_id');
    if (!profileId) return res.status(400).json({ error: 'profile_id is required' });
    const { data, error } = await supabaseAdmin
        .from('memory_fragments')
        .select('id,content_text,content_type,original_url,emotion_score,emotion_label,people,places,topics,importance_score,memory_date,created_at,summary,parse_status,source_kind,source_asset_id,confidence_score,specificity_score,user_confirmed,quality_notes')
        .eq('user_id', user.id)
        .eq('profile_id', profileId)
        .order('memory_date', { ascending: false });
    if (error) return res.status(500).json({ error: publicErrorMessage(error) });
    return res.status(200).json({ fragments: data || [] });
}

async function handleMemorySearch(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;
    const { query, profile_id, limit = 5 } = await readJsonBody(req);
    if (!query || !profile_id) return res.status(400).json({ error: 'query and profile_id are required' });
    const embedding = await embedText(query);
    const { data, error } = await supabaseAdmin.rpc('match_memory_fragments', {
        query_embedding: embedding,
        match_profile_id: profile_id,
        match_user_id: user.id,
        match_count: Math.min(20, Number(limit) || 5)
    });
    if (error) return res.status(500).json({ error: publicErrorMessage(error) });
    return res.status(200).json({ fragments: data || [] });
}

async function handleMemoryFeedback(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;
    const {
        profile_id,
        conversation_id = null,
        query = '',
        answer = '',
        source_fragment_ids = [],
        rating = null,
        feedback_type = 'other',
        comment = ''
    } = await readJsonBody(req);
    if (!profile_id) return res.status(400).json({ error: 'profile_id is required' });
    const ids = Array.isArray(source_fragment_ids) ? source_fragment_ids.filter(Boolean) : [];
    const normalizedType = ['accurate', 'wrong', 'not_like_person', 'useful', 'missing_memory', 'other'].includes(feedback_type) ? feedback_type : 'other';
    const normalizedRating = rating == null ? null : Math.min(5, Math.max(1, Number(rating) || 1));

    const { data, error } = await supabaseAdmin.from('memory_feedback').insert({
        user_id: user.id,
        profile_id,
        conversation_id,
        query,
        answer,
        source_fragment_ids: ids,
        rating: normalizedRating,
        feedback_type: normalizedType,
        comment
    }).select('*').single();
    if (error) return res.status(500).json({ error: publicErrorMessage(error) });

    if (ids.length && (normalizedRating >= 4 || ['accurate', 'useful'].includes(normalizedType))) {
        await supabaseAdmin
            .from('memory_fragments')
            .update({ user_confirmed: true })
            .eq('user_id', user.id)
            .eq('profile_id', profile_id)
            .in('id', ids);
    }
    return res.status(200).json({ feedback: data });
}

async function handlePersonalityModel(req, res) {
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    try {
        const url = new URL(req.url, 'http://localhost');
        const body = req.method === 'POST' ? await readJsonBody(req) : {};
        const profileId = req.method === 'POST' ? body.profile_id : url.searchParams.get('profile_id');
        if (!profileId) return res.status(400).json({ error: 'profile_id is required' });

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles')
            .select('*')
            .eq('id', profileId)
            .eq('user_id', user.id)
            .single();
        if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

        const { data: fragments = [], error: fragmentsError } = await supabaseAdmin
            .from('memory_fragments')
            .select('id,content_text,summary,topics,emotion_label,emotion_score,importance_score,specificity_score,confidence_score,source_kind,memory_date,created_at')
            .eq('profile_id', profileId)
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(120);
        if (fragmentsError) return res.status(500).json({ error: publicErrorMessage(fragmentsError) });

        const { data: feedbackData = [] } = await supabaseAdmin
            .from('memory_feedback')
            .select('feedback_type,rating,query,answer,created_at')
            .eq('profile_id', profileId)
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(60);
        const feedback = Array.isArray(feedbackData) ? feedbackData : [];

        const { data: conversationData = [] } = await supabaseAdmin
            .from('conversations')
            .select('id,updated_at,created_at')
            .eq('profile_id', profileId)
            .eq('user_id', user.id)
            .order('updated_at', { ascending: false })
            .limit(20);
        const conversations = Array.isArray(conversationData) ? conversationData : [];

        if (req.method === 'GET') {
            const personality = getPersonalityModel(profile) || fallbackPersonalityModel({ profile, fragments, feedback });
            return res.status(200).json({
                personality,
                suggestions: buildProactiveSuggestions({ fragments, conversations }),
                stats: {
                    memories: fragments.length,
                    feedback: feedback.length,
                    conversations: conversations.length
                }
            });
        }

        if (req.method === 'POST') {
            const personality = await derivePersonalityModel({ profile, fragments, feedback });
            const metadata = {
                ...(profile.metadata || {}),
                personality_model: personality,
                personality_updated_at: new Date().toISOString()
            };
            const { data: updated, error: updateError } = await supabaseAdmin
                .from('profiles')
                .update({ metadata })
                .eq('id', profileId)
                .eq('user_id', user.id)
                .select('*')
                .single();
            if (updateError) return res.status(500).json({ error: publicErrorMessage(updateError) });
            return res.status(200).json({
                profile: updated,
                personality,
                suggestions: buildProactiveSuggestions({ fragments, conversations })
            });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (error) {
        console.error('[PersonalityModel] Fatal:', error);
        return res.status(500).json({ error: publicErrorMessage(error) });
    }
}

async function handleInterviewNext(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    try {
        const { profile_id, history = [], mode = 'warmup' } = await readJsonBody(req);
        if (!profile_id) return res.status(400).json({ error: 'profile_id is required' });

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles')
            .select('id,user_id,display_name,description')
            .eq('id', profile_id)
            .eq('user_id', user.id)
            .single();
        if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

        const { data: recent = [] } = await supabaseAdmin
            .from('memory_fragments')
            .select('summary,content_text,topics,emotion_label,memory_date')
            .eq('profile_id', profile_id)
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(8);

        const recentBlock = recent
            .map(item => `- [${item.emotion_label || 'neutral'}] ${(item.summary || item.content_text || '').slice(0, 120)}`)
            .join('\n');
        const historyBlock = history
            .slice(-8)
            .map(item => `${item.role === 'assistant' ? 'AI' : '用户'}：${item.content}`)
            .join('\n');

        const data = await callMemoryLLMJson(`你是 UploadSoul 的 AI 访谈采集员，目标是温柔地帮助用户想起可被结构化保存的人生记忆。请基于用户已有记忆和刚才对话，提出下一个问题。

要求：
1. 问题必须具体、温柔、容易回答，避免宏大空泛。
2. 每次只问一个问题。
3. 优先追问时间、地点、人物、感受、物件、声音、气味、当时一句话。
4. 如果用户刚回答了一个记忆，优先沿着它追问一个细节。
5. 返回严格 JSON，不要额外文字。

返回格式：
{
  "question": "一个具体问题，40字以内",
  "theme": "childhood|family|love|work|travel|object|regret|pride|daily|other",
  "why": "为什么问这个，20字以内"
}

档案：${profile.display_name || '未命名'}
模式：${mode}

已有记忆：
${recentBlock || '暂无'}

访谈历史：
${historyBlock || '暂无'}`);

        return res.status(200).json({
            question: data.question || '你最近最常想起的一个人是谁？当时你们在哪里？',
            theme: data.theme || 'other',
            why: data.why || '开启回忆'
        });
    } catch (error) {
        console.error('[InterviewNext] Fatal:', error);
        return res.status(500).json({ error: publicErrorMessage(error) });
    }
}

async function handleMemoryChat(req, res, bodyOverride = null) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;
    const { message, profile_id, conversation_id } = bodyOverride || await readJsonBody(req);
    if (!message || !profile_id) return res.status(400).json({ error: 'message and profile_id are required' });

    const queryEmbedding = await embedText(message);
    const { data: memories = [] } = await supabaseAdmin.rpc('match_memory_fragments', {
        query_embedding: queryEmbedding,
        match_profile_id: profile_id,
        match_user_id: user.id,
        match_count: 5
    });
    const { data: profile, error: profileError } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', profile_id)
        .eq('user_id', user.id)
        .single();
    if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

    const emotionState = await analyzeEmotionalState({ message, memories, profile });
    const personalityPrompt = formatPersonalityPrompt(profile);
    const memoryBlock = memories.map(item => `[${item.emotion_label || 'neutral'}] ${item.content_text}`).join('\n');
    const systemPrompt = `你现在是${profile.display_name || '这个数字人'}。以下是关于你的真实记忆片段，请完全基于这些记忆来回答，用第一人称，保持这个人的语气和表达习惯。如果记忆中没有相关信息，说"我不太记得了"而不是编造。

【关于你的记忆】
${memoryBlock || '暂无相关记忆'}

请用自然、真实的语气回答，100字以内。`;

    const effectiveSystemPrompt = `${systemPrompt}

Emotion state for this turn:
- emotion_label: ${emotionState.emotion_label}
- intensity: ${emotionState.intensity}/5
- tone: ${emotionState.tone}
- speaking_style: ${emotionState.speaking_style}

Adjust your language rhythm, warmth, and word choice to match this emotion. Keep the answer grounded in the retrieved memories.`;
    const finalSystemPrompt = `${effectiveSystemPrompt}

${personalityPrompt ? `${personalityPrompt}\n` : ''}

${NATURAL_CHAT_STYLE_PROMPT}

${DIGITAL_VOICE_ROLE_PROMPT}`;

    res.writeHead(200, sseHeaders);
    const sse = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
    sse({ type: 'emotion', emotion: emotionState });
    sse({ type: 'sources', memories });

    let answer = '';
    try {
        const onToken = (text) => sse({ type: 'token', text });
        answer = MEMORY_LLM_PROVIDER === 'siliconflow'
            ? await streamSiliconFlowAnswer({ systemPrompt: finalSystemPrompt, message, onToken })
            : await streamAnthropicAnswer({ systemPrompt: finalSystemPrompt, message, onToken });

        const messages = [
            { role: 'user', content: message, created_at: new Date().toISOString() },
            { role: 'assistant', content: answer, sources: memories.map(m => m.id), emotion: emotionState, created_at: new Date().toISOString() }
        ];
        if (conversation_id) {
            await supabaseAdmin.rpc('append_conversation_messages', {
                conversation_id_input: conversation_id,
                user_id_input: user.id,
                new_messages: messages
            });
        } else {
            await supabaseAdmin.from('conversations').insert({ user_id: user.id, profile_id, messages });
        }
        sse({ type: 'done', fullText: answer });
        await persistConversationMemory({
            supabaseAdmin,
            userId: user.id,
            profileId: profile_id,
            userMessage: message,
            assistantReply: answer,
            emotionState,
            sources: memories
        });
        res.end();
    } catch (error) {
        console.error('[MemoryChat] Fatal:', error);
        sse({ type: 'error', error: publicErrorMessage(error) });
        res.end();
    }
}

async function handleCloudinarySignature(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
        return res.status(500).json({ error: 'Cloudinary server credentials missing' });
    }

    const body = await readJsonBody(req);
    const timestamp = Math.round(Date.now() / 1000);
    const folder = body.folder || `user_content/${auth.user.id}`;
    if (!folder.startsWith(`user_content/${auth.user.id}`)) {
        return res.status(403).json({ error: 'Invalid upload folder' });
    }

    const params = { folder, timestamp };
    const signatureBase = Object.keys(params)
        .sort()
        .map(key => `${key}=${params[key]}`)
        .join('&') + process.env.CLOUDINARY_API_SECRET;
    const signature = crypto.createHash('sha1').update(signatureBase).digest('hex');

    return res.status(200).json({
        cloudName: process.env.CLOUDINARY_CLOUD_NAME,
        apiKey: process.env.CLOUDINARY_API_KEY,
        folder,
        timestamp,
        signature
    });
}

async function cloneVoiceWithSiliconFlow(file, transcript, userId) {
    if (!SILICONFLOW_API_KEY) throw serviceConfigError();
    const form = new FormData();
    const buffer = fs.readFileSync(file.filepath);
    const mimeType = file.mimetype || 'audio/mpeg';
    const originalName = file.originalFilename || '';
    const fallbackName = mimeType.includes('wav')
        ? 'voice-sample.wav'
        : mimeType.includes('mpeg') || mimeType.includes('mp3')
            ? 'voice-sample.mp3'
            : mimeType.includes('opus') || originalName.match(/\.(opus|ogg)$/i)
                ? 'voice-sample.opus'
                : 'voice-sample.wav';
    const uploadName = originalName.match(/\.(wav|mp3|pcm|opus)$/i) ? originalName : fallbackName;
    const blob = new Blob([buffer], { type: mimeType });
    const customName = `uploadsoul-${userId.slice(0, 8)}-${Date.now()}`;
    form.append('file', blob, uploadName);
    form.append('model', process.env.SILICONFLOW_TTS_MODEL || 'FunAudioLLM/CosyVoice2-0.5B');
    form.append('customName', customName);
    form.append('text', transcript || '这是一段用于生成声音样本的参考音频。');

    const response = await fetch(`${SILICONFLOW_API_BASE}/uploads/audio/voice`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${SILICONFLOW_API_KEY}` },
        body: form
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || data?.message || 'Voice preparation failed');
    console.log('[VoiceClone] SiliconFlow response:', {
        keys: Object.keys(data || {}),
        dataKeys: data?.data ? Object.keys(data.data) : [],
        uri: data.uri || data.data?.uri || data.voice || data.data?.voice
    });
    const uri = data.uri || data.data?.uri || data.voice || data.data?.voice || data.voice_uri || data.data?.voice_uri;
    if (!uri) throw new Error('Voice preparation did not return a voice id');
    return uri;
}

async function handleSpeechTranscribe(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });

    try {
        const [fields, files] = await parseMultipart(req, { maxFileSize: MAX_AUDIO_BYTES });
        const file = fileValue(files, 'file');
        const language = fieldValue(fields, 'language', 'zh');
        if (!file) return res.status(400).json({ error: 'audio file is required' });
        if ((file.size || 0) > MAX_AUDIO_BYTES) return res.status(413).json({ error: 'Audio must be under 25MB' });

        file.originalFilename = file.originalFilename || (language === 'en' ? 'speech.wav' : 'speech-zh.wav');
        file.mimetype = file.mimetype || 'audio/wav';
        const text = await transcribeAudio(file);
        return res.status(200).json({ text: text || '' });
    } catch (error) {
        console.error('[SpeechTranscribe] Fatal:', error);
        return res.status(500).json({ error: publicErrorMessage(error) });
    }
}

async function handleVoiceClone(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    try {
        const [fields, files] = await parseMultipart(req, { maxFileSize: MAX_AUDIO_BYTES });
        const profileId = fieldValue(fields, 'profile_id');
        const assetId = fieldValue(fields, 'asset_id') || null;
        let file = fileValue(files, 'file');
        if (!profileId) return res.status(400).json({ error: 'profile_id is required' });

        const { data: profile, error: profileError } = await supabaseAdmin
            .from('profiles')
            .select('id,user_id')
            .eq('id', profileId)
            .eq('user_id', user.id)
            .single();
        if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

        let savedAsset = null;
        if (assetId) {
            const { data: assetData, error: assetLookupError } = await supabaseAdmin
                .from('profile_assets')
                .select('*')
                .eq('id', assetId)
                .eq('user_id', user.id)
                .eq('profile_id', profileId)
                .eq('asset_type', 'voice')
                .single();
            if (assetLookupError) console.warn('[VoiceClone] saved asset lookup skipped:', assetLookupError.message);
            savedAsset = assetData || null;
        }

        if (!file && savedAsset?.url) {
            file = await downloadRemoteAssetAsFile(savedAsset);
        }

        if (!file) return res.status(400).json({ error: 'voice sample file is required' });
        if ((file.size || 0) > MAX_AUDIO_BYTES) return res.status(413).json({ error: 'Audio must be under 25MB' });

        const transcript = await transcribeAudio(file);
        const voiceUri = await cloneVoiceWithSiliconFlow(file, transcript, user.id);

        let sampleUrl = null;
        try {
            const { cloudinaryService } = await import('./_lib/cloudinary-server.js');
            sampleUrl = await cloudinaryService.uploadMemoryMedia(file.filepath, file.mimetype || 'audio/mpeg');
        } catch (error) {
            console.warn('[VoiceClone] sample upload skipped:', error.message);
        }

        const assetPayload = {
            role: 'voice_sample',
            file_name: file.originalFilename || file.newFilename || 'voice-sample',
            mime_type: file.mimetype || null,
            file_size: file.size || null,
            transcript,
            quality_score: 0.75,
            is_primary: true,
            metadata: { voice_ready: true, voice_uri: voiceUri, upload_status: sampleUrl ? 'uploaded' : 'pending_remote_upload' }
        };
        if (sampleUrl) assetPayload.url = sampleUrl;
        const assetQuery = assetId
            ? supabaseAdmin
                .from('profile_assets')
                .update(assetPayload)
                .eq('id', assetId)
                .eq('user_id', user.id)
                .eq('profile_id', profileId)
            : supabaseAdmin
                .from('profile_assets')
                .insert({
                    user_id: user.id,
                    profile_id: profileId,
                    asset_type: 'voice',
                    ...assetPayload
                });
        const { data: assetData, error: assetError } = await assetQuery.select('*').single();
        if (assetError) console.warn('[VoiceClone] asset insert skipped:', assetError.message);
        const asset = assetData || null;

        const profilePatch = {
            elevenlabs_voice_id: voiceUri,
            status: 'voice_ready',
            description: '已完成声音样本初始化，可用于数字人对话语音输出。'
        };
        if (sampleUrl) profilePatch.voice_sample_url = sampleUrl;

        const { data: updated, error: updateError } = await supabaseAdmin
            .from('profiles')
            .update(profilePatch)
            .eq('id', profileId)
            .eq('user_id', user.id)
            .select('*')
            .single();
        if (updateError) return res.status(500).json({ error: updateError.message });

        return res.status(200).json({
            success: true,
            profile: updated,
            transcript,
            voice_uri: voiceUri,
            sample_url: sampleUrl,
            asset
        });
    } catch (error) {
        console.error('[VoiceClone] Fatal:', error);
        return res.status(500).json({ error: publicErrorMessage(error) });
    }
}

async function handleVoiceSpeech(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    try {
        const startedAt = Date.now();
        const { profile_id, text, voice_uri, emotion } = await readJsonBody(req);
        if (!profile_id || !text) return res.status(400).json({ error: 'profile_id and text are required' });

        let voice = voice_uri;
        let voiceSource = voice_uri ? 'request' : 'profile';
        if (!voice) {
            const { data: profile, error: profileError } = await supabaseAdmin
                .from('profiles')
                .select('id,user_id,elevenlabs_voice_id')
                .eq('id', profile_id)
                .eq('user_id', user.id)
                .single();
            if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });
            voice = profile.elevenlabs_voice_id;
        }
        if (!voice) {
            return res.status(400).json({ error: 'No cloned voice uri found for this profile. Please clone a voice sample first.' });
        }
        if (!SILICONFLOW_API_KEY) throw serviceConfigError();
        const speechText = cleanTextForSpeech(text);
        if (!speechText) return res.status(400).json({ error: 'speech text is empty after cleanup' });

        const response = await fetch(`${SILICONFLOW_API_BASE}/audio/speech`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${SILICONFLOW_API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: process.env.SILICONFLOW_TTS_MODEL || 'FunAudioLLM/CosyVoice2-0.5B',
                voice,
                input: speechText,
                response_format: 'wav',
                sample_rate: 32000,
                stream: false
            })
        });
        const arrayBuffer = await response.arrayBuffer();
        const contentType = response.headers.get('content-type') || '';
        if (!response.ok) {
            const errorText = Buffer.from(arrayBuffer).toString('utf8');
            throw new Error(errorText || 'Speech synthesis failed');
        }
        const looksLikeWav = Buffer.from(arrayBuffer.slice(0, 4)).toString('ascii') === 'RIFF';
        const isBinaryAudio = contentType.includes('audio') || contentType.includes('octet-stream') || looksLikeWav;
        if (!isBinaryAudio || arrayBuffer.byteLength < 128) {
            const responseText = Buffer.from(arrayBuffer).toString('utf8');
            console.warn('[VoiceSpeech] unexpected response:', { contentType, bytes: arrayBuffer.byteLength, responseText: responseText.slice(0, 300) });
            throw new Error(responseText || `Speech synthesis returned non-audio response (${contentType || 'unknown'})`);
        }
        console.log('[VoiceSpeech] audio generated:', { ms: Date.now() - startedAt, contentType, bytes: arrayBuffer.byteLength, voiceSource, voice: String(voice).slice(0, 96) });
        const mimeType = contentType.includes('audio') ? contentType : 'audio/wav';
        return res.status(200).json({
            success: true,
            mime_type: mimeType,
            audio: `data:${mimeType};base64,${Buffer.from(arrayBuffer).toString('base64')}`,
            voice,
            bytes: arrayBuffer.byteLength,
            emotion: emotion || fallbackEmotionState()
        });
    } catch (error) {
        console.error('[VoiceSpeech] Fatal:', error);
        return res.status(500).json({ error: publicErrorMessage(error) });
    }
}

async function handleTestChat(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    try {
        const { profile_id, message } = await readJsonBody(req);
        if (!profile_id || !message) return res.status(400).json({ error: 'profile_id and message are required' });
        const startedAt = Date.now();
        const profilePromise = supabaseAdmin
            .from('profiles')
            .select('*')
            .eq('id', profile_id)
            .eq('user_id', user.id)
            .single();
        const embeddingPromise = embedText(message);

        const { data: profile, error: profileError } = await profilePromise;
        if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

        let memories = [];
        try {
            const queryEmbedding = await embeddingPromise;
            const { data: matched = [] } = await supabaseAdmin.rpc('match_memory_fragments', {
                query_embedding: queryEmbedding,
                match_profile_id: profile_id,
                match_user_id: user.id,
                match_count: 5
            });
            memories = matched;
        } catch (error) {
            console.warn('[TestChat] memory retrieval skipped:', error.message);
        }
        const emotionState = estimateEmotionState({ message, memories });
        const memoryBlock = memories
            .map(item => `[${item.emotion_label || 'neutral'}] ${item.content_text || item.summary || ''}`)
            .join('\n');
        const personalityPrompt = formatPersonalityPrompt(profile);

        const data = await callSiliconFlowChat({
            model: MEMORY_LLM_MODEL,
            temperature: 0.78,
            maxTokens: 160,
            messages: [
                {
                    role: 'system',
                    content: `Retrieved memories:
${memoryBlock || 'None'}

Emotion state:
- emotion_label: ${emotionState.emotion_label}
- intensity: ${emotionState.intensity}/5
- tone: ${emotionState.tone}
- speaking_style: ${emotionState.speaking_style}

Adjust your language rhythm, warmth, and word choice to match this emotion. If no relevant memory exists, admit uncertainty instead of inventing details.

${personalityPrompt || ''}`
                },
                {
                    role: 'system',
                    content: NATURAL_CHAT_STYLE_PROMPT
                },
                {
                    role: 'system',
                    content: DIGITAL_VOICE_ROLE_PROMPT
                },
                {
                    role: 'system',
                    content: `你是${profile.display_name || 'UploadSoul 数字人'}的测试人格。用第一人称、自然口语回答，避免编造具体人生事实。回答控制在80字以内。`
                },
                { role: 'user', content: message }
            ]
        });
        const reply = data.choices?.[0]?.message?.content?.trim() || '我听到了，我们继续聊。';
        console.log('[TestChat] completed:', { ms: Date.now() - startedAt, memories: memories.length, model: MEMORY_LLM_MODEL });
        res.status(200).json({ reply, profile, emotion: emotionState, sources: memories });
        await persistConversationMemory({
            supabaseAdmin,
            userId: user.id,
            profileId: profile_id,
            userMessage: message,
            assistantReply: reply,
            emotionState,
            sources: memories
        });
        return;
    } catch (error) {
        console.error('[TestChat] Fatal:', error);
        return res.status(500).json({ error: publicErrorMessage(error) });
    }
}

// ──────────────────────────────────────────────
// Universal Router
// ──────────────────────────────────────────────

async function handleTestChatStream(req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const auth = await getAuthedSupabase(req);
    if (auth.error) return res.status(401).json({ error: auth.error });
    const { user, supabaseAdmin } = auth;

    try {
        const { profile_id, message } = await readJsonBody(req);
        if (!profile_id || !message) return res.status(400).json({ error: 'profile_id and message are required' });
        const startedAt = Date.now();
        const profilePromise = supabaseAdmin
            .from('profiles')
            .select('*')
            .eq('id', profile_id)
            .eq('user_id', user.id)
            .single();
        const embeddingPromise = embedText(message);

        const { data: profile, error: profileError } = await profilePromise;
        if (profileError || !profile) return res.status(404).json({ error: 'Profile not found' });

        let memories = [];
        try {
            const queryEmbedding = await embeddingPromise;
            const { data: matched = [] } = await supabaseAdmin.rpc('match_memory_fragments', {
                query_embedding: queryEmbedding,
                match_profile_id: profile_id,
                match_user_id: user.id,
                match_count: 5
            });
            memories = matched;
        } catch (error) {
            console.warn('[TestChatStream] memory retrieval skipped:', error.message);
        }

        const emotionState = estimateEmotionState({ message, memories });
        const memoryBlock = memories
            .map(item => `[${item.emotion_label || 'neutral'}] ${item.content_text || item.summary || ''}`)
            .join('\n');
        const personalityPrompt = formatPersonalityPrompt(profile);
        const systemPrompt = `Retrieved memories:
${memoryBlock || 'None'}

Emotion state:
- emotion_label: ${emotionState.emotion_label}
- intensity: ${emotionState.intensity}/5
- tone: ${emotionState.tone}
- speaking_style: ${emotionState.speaking_style}

Adjust your language rhythm, warmth, and word choice to match this emotion. If no relevant memory exists, admit uncertainty instead of inventing details.

${personalityPrompt ? `${personalityPrompt}\n` : ''}

${NATURAL_CHAT_STYLE_PROMPT}

${DIGITAL_VOICE_ROLE_PROMPT}

You are ${profile.display_name || 'UploadSoul digital person'}. Use first person, natural spoken Chinese, under 80 Chinese characters.`;

        res.writeHead(200, sseHeaders);
        const sse = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
        sse({ type: 'emotion', emotion: emotionState });
        sse({ type: 'sources', memories });

        let answer = '';
        try {
            answer = await streamSiliconFlowAnswer({
                systemPrompt,
                message,
                onToken: (text) => sse({ type: 'token', text })
            });
            console.log('[TestChatStream] completed:', { ms: Date.now() - startedAt, memories: memories.length, model: MEMORY_LLM_MODEL });
            sse({ type: 'done', fullText: answer, profile, emotion: emotionState, sources: memories });
            await persistConversationMemory({
                supabaseAdmin,
                userId: user.id,
                profileId: profile_id,
                userMessage: message,
                assistantReply: answer,
                emotionState,
                sources: memories
            });
            res.end();
        } catch (error) {
            console.error('[TestChatStream] stream failed:', error);
            sse({ type: 'error', error: publicErrorMessage(error) });
            res.end();
        }
    } catch (error) {
        console.error('[TestChatStream] Fatal:', error);
        if (!res.headersSent) return res.status(500).json({ error: publicErrorMessage(error) });
        res.end();
    }
}

export const config = {
    api: { bodyParser: false }
};

export default async function handler(req, res) {
    const rawPath = new URL(req.url, 'http://localhost').pathname;
    const pathname = rawPath.replace(/^\/api/, '').replace(/\/$/, '');

    try {
        if (pathname === '/gemini-chat') return await handleGeminiChat(req, res);
        if (pathname === '/profiles') return await handleProfiles(req, res);
        if (pathname === '/profile-assets') return await handleProfileAssets(req, res);
        if (pathname === '/memory/upload') return await handleMemoryUpload(req, res);
        if (pathname === '/memory/fragments') return await handleMemoryFragments(req, res);
        if (pathname === '/memory/search') return await handleMemorySearch(req, res);
        if (pathname === '/memory/feedback') return await handleMemoryFeedback(req, res);
        if (pathname === '/personality/model') return await handlePersonalityModel(req, res);
        if (pathname === '/memory/interview/next') return await handleInterviewNext(req, res);
        if (pathname === '/memory-chat') return await handleMemoryChat(req, res);
        if (pathname === '/cloudinary/signature') return await handleCloudinarySignature(req, res);
        if (pathname === '/speech/transcribe') return await handleSpeechTranscribe(req, res);
        if (pathname === '/voice/clone') return await handleVoiceClone(req, res);
        if (pathname === '/voice/speech') return await handleVoiceSpeech(req, res);
        if (pathname === '/test-chat-stream') return await handleTestChatStream(req, res);
        if (pathname === '/test-chat') return await handleTestChat(req, res);
        if (pathname === '/chat') return await handleChat(req, res);
        if (pathname === '/speech-token') return await handleSpeechToken(req, res);
        if (pathname === '/ice-servers') return await handleIceServers(req, res);
        if (pathname === '/heygen-token') return await handleHeygenToken(req, res);
        if (pathname === '/diagnose') {
            return res.status(200).json({
                status: 'ok',
                env: {
                    hasSpeechKey: !!process.env.AZURE_SPEECH_KEY,
                    hasOpenAIKey: !!process.env.AZURE_OPENAI_KEY,
                    hasHeygenKey: !!process.env.HEYGEN_API_KEY,
                    hasVolcAK: !!process.env.VOLC_AK,
                    hasSupabaseUrl: !!(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL),
                    hasSupabaseAnonKey: !!(process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY),
                    hasSupabaseServiceKey: !!(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY),
                    hasCloudinary: !!(process.env.CLOUDINARY_URL || (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)),
                    hasSiliconFlow: !!(process.env.SILICONFLOW_API_KEY || process.env.SILICON_FLOW_API_KEY),
                    hasVoyage: !!process.env.VOYAGE_API_KEY
                }
            });
        }
        if (pathname === '/virtual-lover/prewarm') return res.status(200).json({ status: 'ok' });

        // Dynamic Chat Routes
        if (pathname.endsWith('/chat')) {
            const types = {
                '/virtual-lover': 'lover',
                '/companion': 'companion',
                '/senior-care': 'senior',
                '/mental': 'mental',
                '/immortality': 'immortality',
                '/rebirth': 'rebirth',
                '/pet': 'pet'
            };
            for (const [prefix, type] of Object.entries(types)) {
                if (pathname.startsWith(prefix)) return await handleVolcengineChat(req, res, type);
            }
        }

        return res.status(404).json({ error: `Not found: ${pathname}` });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
}

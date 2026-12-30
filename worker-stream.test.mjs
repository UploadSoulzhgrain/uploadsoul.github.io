import test from 'node:test';
import assert from 'node:assert/strict';
import SpeechSocket from './worker-socket.mjs';
import { volcengineLLMStream } from './api/_lib/volcengine-llm.js';

test('awaits audio completion even when SSE splits Chinese code points', async t => {
  const data = new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:'第一句。第二句！'}}]})+'\n\ndata: [DONE]\n\n');
  t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({
    start(controller){for(const b of data)controller.enqueue(Uint8Array.of(b));controller.close();}
  })));
  const events=[];
  await volcengineLLMStream({messages:[{role:'user',content:'test'}],avatarType:'lover',
    onToken:value=>events.push(value),onDone:async value=>{await new Promise(done=>setTimeout(done,5));events.push(value);}
  });
  assert.deepEqual(events,['第一句。第二句！','第一句。第二句！']);
});

test('speech upgrades only the provider endpoint and forwards binary frames', async t=>{
  const ws=new EventTarget();
  const sent=[];
  ws.accept=()=>{};
  ws.close=()=>{};
  ws.send=data=>sent.push(data);
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url.protocol,'https:');
    assert.equal(init.headers.Upgrade,'websocket');
    assert.equal(init.headers['X-Api-App-Key'],'fixture');
    return {webSocket:ws};
  });
  const client=new SpeechSocket('wss://openspeech.bytedance.com/api/v3/tts/ws',{headers:{'X-Api-App-Key':'fixture'}});
  await new Promise((resolve,reject)=>{client.on('open',resolve);client.on('error',reject);});
  client.send('fixture');
  assert.deepEqual(sent,['fixture']);
  const received=new Promise(resolve=>client.on('message',resolve));
  ws.dispatchEvent(new MessageEvent('message',{data:new Uint8Array([1,2]).buffer}));
  assert.deepEqual(await received,Buffer.from([1,2]));
  client.close();
  assert.equal(client.readyState,3);
});

import { speakReply } from './src/browser-speech.mjs';
test('prefers local Chinese speech at a natural pitch and completes once', () => {
  let done = 0;
  const preferred = {lang:'zh-CN',localService:true};
  let line;
  speakReply('您好', () => done++, {
    SpeechSynthesisUtterance: class { constructor(text){this.text=text;} },
    speechSynthesis: {
      getVoices:()=>[{lang:'zh-CN',localService:false},preferred],
      speak: value=>{line=value;}
    }
  });
  assert.equal(line.text,'您好');
  assert.equal(line.voice,preferred);
  assert.equal(line.pitch,1);
  line.onerror();
  line.onend();
  assert.equal(done,1);
});
test('unavailable speech does not block the next message', () => {
  let done=0;
  speakReply('你好',()=>done++,{});
  assert.equal(done,1);
});

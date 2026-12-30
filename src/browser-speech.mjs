export function speakReply(text, done, host = window) {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    done();
  };
  const timer = setTimeout(finish, Math.max(15000, text.length * 600));
  try {
    if (!text || !host.speechSynthesis || !host.SpeechSynthesisUtterance) return finish();
    const speech = host.speechSynthesis;
    const line = new host.SpeechSynthesisUtterance(text);
    line.lang = 'zh-CN';
    const voices = speech.getVoices().filter(v => /^zh[-_]/i.test(v.lang));
    const preferred = voices.find(v => v.localService && /^zh[-_]CN/i.test(v.lang)) ||
      voices.find(v => v.localService) || voices.find(v => /^zh[-_]CN/i.test(v.lang));
    if (preferred) line.voice = preferred;
    line.pitch = 1;
    line.rate = 0.94;
    line.onend = line.onerror = finish;
    if (speech.paused) speech.resume();
    speech.speak(line);
  } catch { finish(); }
}

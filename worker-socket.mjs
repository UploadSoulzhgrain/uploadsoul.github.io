// Workers outbound WebSockets need an HTTP Upgrade to pass provider headers.
import { EventEmitter } from 'node:events';
import { Buffer } from 'node:buffer';
export default class SpeechSocket extends EventEmitter {
  static OPEN = 1;
  readyState = 0;
  constructor(address, options) {
    super();
    this.connect(address, options).catch(error => {
      if (this.readyState !== 3) {
        this.readyState = 3;
        this.emit('error', error);
      }
    });
  }
  async connect(address, { headers }) {
    const url = new URL(address);
    if (url.protocol !== 'wss:' || url.hostname !== 'openspeech.bytedance.com') throw Error('Unexpected speech host');
    url.protocol = 'https:';
    const response = await fetch(url, {
      headers: { ...headers, Upgrade: 'websocket' }, redirect: 'manual',
      signal: AbortSignal.timeout(15000)
    });
    const ws = response.webSocket;
    if (!ws) throw Error('Speech socket upgrade failed: '+response.status);
    this.socket = ws;
    ws.binaryType = 'arraybuffer';
    ws.addEventListener('message', ({data}) => this.emit('message',typeof data==='string'?data:Buffer.from(data)));
    ws.addEventListener('error', () => this.emit('error', Error('Speech connection failed')));
    ws.addEventListener('close', ({code, reason}) => {
      this.readyState = 3;
      this.emit('close', code, reason);
    });
    ws.accept();
    if (this.readyState===3) return ws.close();
    this.readyState = 1;
    this.emit('open');
  }
  send(data) { this.socket.send(data); }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.socket?.close(1000);
  }
}

import { createServer } from 'node:http';
import { httpServerHandler } from 'cloudflare:node';
import handler from './api/index.js';

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.status = code => { res.statusCode = code; return res; };
  res.json = value => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(value));
  };
  try {
    await handler(req, res);
  } catch {
    if (!res.headersSent) res.status(500).json({ error: 'Service unavailable' });
    else res.end();
  }
});
server.listen(8080);
const api = httpServerHandler({ port: 8080 });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname.endsWith('.workers.dev')) {
      if (!env.PREVIEW_KEY || request.headers.get('x-upload-preview') !== env.PREVIEW_KEY)
        return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
      const headers = new Headers(request.headers);
      headers.delete('x-upload-preview');
      request = new Request(request, {headers});
    }
    if (url.hostname === 'uploadsoul.com' || url.protocol === 'http:' && url.hostname === 'www.uploadsoul.com') {
      url.protocol = 'https:';
      url.host = 'www.uploadsoul.com';
      return Response.redirect(url.href, 308);
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const response = await api.fetch(request, env, ctx);
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'private, no-store');
      return new Response(response.body, { status: response.status, headers });
    }
    if (!['GET','HEAD'].includes(request.method)) return new Response(null, {status:405});
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404 || /\.[^/]+$/.test(url.pathname) || url.pathname.startsWith('/assets/')) return asset;
    return env.ASSETS.fetch(new Request(new URL('/',url), request));
  }
};

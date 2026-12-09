// 家族記帳 LINE OA：Cloudflare Worker 入口
import { verifySignature, lineClient } from './line.js';
import { handleEvent } from './bot.js';
import { handleWeb } from './web.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/webhook' && request.method === 'POST') {
      const body = await request.text();
      if (!(await verifySignature(env.LINE_CHANNEL_SECRET, body, request.headers.get('x-line-signature')))) {
        return new Response('invalid signature', { status: 400 });
      }
      let events = [];
      try { events = JSON.parse(body).events || []; } catch { return new Response('bad json', { status: 400 }); }
      // 先回 200 給 LINE，事件在背景依序處理（同一人的連續操作不能亂序）
      ctx.waitUntil(processEvents(env, url.origin, events));
      return new Response('OK');
    }

    if (url.pathname === '/health') {
      return Response.json({ status: 'ok', service: 'family-line-oa' });
    }

    const res = await handleWeb(request, env, url);
    return res || new Response('not found', { status: 404 });
  },
};

export async function processEvents(env, origin, events) {
  const line = lineClient(env.LINE_CHANNEL_ACCESS_TOKEN);
  for (const ev of events) {
    try {
      await handleEvent(env, line, origin, ev);
    } catch (e) {
      console.error('event failed', ev.type, e && e.stack ? e.stack : e);
    }
  }
}

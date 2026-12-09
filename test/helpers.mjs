// 測試用：以 node:sqlite 模擬 D1，並攔截對 LINE API 的 fetch
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { sign } from '../src/line.js';

export const SECRET = 'test-channel-secret';
export const ORIGIN = 'https://family.test';
export const uid = (n) => 'U' + String(n).padStart(32, '0');
export const GROUP = 'C' + 'a'.repeat(32);

function d1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../src/schema.sql', import.meta.url), 'utf8'));
  const stmt = (text, args = []) => ({
    bind: (...a) => stmt(text, a),
    first: async () => sql.prepare(text).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(text).all(...args) }),
    run: async () => {
      const r = sql.prepare(text).run(...args);
      return { meta: { changes: Number(r.changes) } };
    },
  });
  return { prepare: (text) => stmt(text), batch: async (list) => Promise.all(list.map((s) => s.run())), sql };
}

export function setup() {
  const env = { DB: d1(), LINE_CHANNEL_SECRET: SECRET, LINE_CHANNEL_ACCESS_TOKEN: 'tok', SETUP_CODE: 'open-sesame' };
  const sent = []; // { kind: 'reply' | 'push', to, messages }
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.endsWith('/message/reply')) sent.push({ kind: 'reply', messages: JSON.parse(init.body).messages });
    else if (u.endsWith('/message/push')) { const b = JSON.parse(init.body); sent.push({ kind: 'push', to: b.to, messages: b.messages }); }
    else if (u.includes('/profile/') || u.includes('/member/')) return Response.json({ displayName: '名字' + u.slice(-2) });
    else throw new Error('unexpected fetch ' + u);
    return Response.json({});
  };

  // 送一個 webhook 事件，回傳這次 LINE 收到的訊息
  async function hook(ev, { badSignature = false } = {}) {
    const body = JSON.stringify({ events: [].concat(ev) });
    const pending = [];
    const before = sent.length;
    const res = await worker.fetch(new Request(ORIGIN + '/webhook', {
      method: 'POST', body,
      headers: { 'x-line-signature': badSignature ? 'AAAA' : await sign(SECRET, body) },
    }), env, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    return { status: res.status, out: sent.slice(before) };
  }

  const source = (n, group) => (group ? { type: 'group', groupId: group, userId: uid(n) } : { type: 'user', userId: uid(n) });
  const say = (n, text, group) => hook({ type: 'message', replyToken: 'r', source: source(n, group), message: { type: 'text', text } });
  const tap = (n, data, group) => hook({ type: 'postback', replyToken: 'r', source: source(n, group), postback: { data } });

  async function web(path, { cookie, body, origin = ORIGIN, method } = {}) {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body) { headers['content-type'] = 'application/json'; if (origin) headers.origin = origin; }
    return worker.fetch(new Request(ORIGIN + path, {
      method: method || (body ? 'POST' : 'GET'), headers, body: body && JSON.stringify(body), redirect: 'manual',
    }), env, { waitUntil() {} });
  }

  // 走一次「輸入報表 → 開連結 → 拿 cookie」
  async function login(n) {
    const { out } = await say(n, '報表');
    const link = /https:\/\/\S+/.exec(out[0].messages[0].text);
    if (!link) return null;
    const res = await web(new URL(link[0]).pathname + new URL(link[0]).search);
    return res.headers.get('set-cookie').split(';')[0];
  }

  return { env, sent, hook, say, tap, web, login, source };
}

export const textOf = (r) => r.out[0]?.messages.map((m) => m.text || m.altText).join('\n') ?? '';

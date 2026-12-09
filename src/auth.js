// 報表網頁的登入：機器人在一對一聊天室發一條有時效的個人連結，
// 開啟後換成 cookie。簽章金鑰用 LINE channel secret，不另外存密碼。
import { sign } from './line.js';

const LINK_TTL = 10 * 60;        // 連結 10 分鐘內有效
const COOKIE_TTL = 12 * 60 * 60; // 登入維持 12 小時
const COOKIE = 'oa_session';

const now = () => Math.floor(Date.now() / 1000);
const b64url = (s) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function make(secret, kind, userId, ttl) {
  const payload = `${userId}.${now() + ttl}`;
  return `${payload}.${b64url(await sign(secret, `session:${kind}:${payload}`))}`;
}

async function check(secret, kind, token) {
  const m = /^(U[0-9a-f]{32})\.(\d+)\.([\w-]+)$/.exec(token || '');
  if (!m || !secret || Number(m[2]) < now()) return null;
  const expect = b64url(await sign(secret, `session:${kind}:${m[1]}.${m[2]}`));
  // 長度相同才逐字比，避免提早結束洩漏比對位置
  if (expect.length !== m[3].length) return null;
  let diff = 0;
  for (let i = 0; i < expect.length; i++) diff |= expect.charCodeAt(i) ^ m[3].charCodeAt(i);
  return diff === 0 ? m[1] : null;
}

export const makeLinkToken = (secret, userId) => make(secret, 'link', userId, LINK_TTL);
export const checkLinkToken = (secret, token) => check(secret, 'link', token);

export async function sessionCookie(secret, userId) {
  return `${COOKIE}=${await make(secret, 'cookie', userId, COOKIE_TTL)}; Path=/; Max-Age=${COOKIE_TTL}; HttpOnly; Secure; SameSite=Lax`;
}

export function sessionUser(secret, request) {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.get('cookie') || '');
  return m ? check(secret, 'cookie', m[1]) : null;
}

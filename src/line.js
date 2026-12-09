// LINE Messaging API：簽章驗證、回覆、推播、讀取個人資料

const enc = new TextEncoder();

const hmacKey = (secret, usage) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, usage);

function b64ToBytes(s) {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

// X-Line-Signature = base64(HMAC-SHA256(channel secret, 原始 body))
export async function verifySignature(secret, body, signature) {
  const sig = b64ToBytes(signature || '');
  if (!secret || !sig) return false;
  return crypto.subtle.verify('HMAC', await hmacKey(secret, ['verify']), sig, enc.encode(body));
}

export async function sign(secret, text) {
  const buf = await crypto.subtle.sign('HMAC', await hmacKey(secret, ['sign']), enc.encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}

export const text = (t, quickReply) => (quickReply ? { type: 'text', text: t, quickReply } : { type: 'text', text: t });

export function lineClient(token) {
  const call = async (method, path, body) => {
    const r = await fetch('https://api.line.me' + path, {
      method,
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`LINE ${method} ${path} ${r.status}: ${await r.text()}`);
    return r.json();
  };
  return {
    reply: (replyToken, messages) =>
      call('POST', '/v2/bot/message/reply', { replyToken, messages: [].concat(messages) }),
    push: (to, messages) => call('POST', '/v2/bot/message/push', { to, messages: [].concat(messages) }),
    // 群組裡的人不一定加了好友，要改用群組成員的端點
    profile: (userId, groupId) =>
      call('GET', groupId ? `/v2/bot/group/${groupId}/member/${userId}` : `/v2/bot/profile/${userId}`),
  };
}

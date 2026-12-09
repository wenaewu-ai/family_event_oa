// 報表／管理網頁與它的 API。成員唯讀，管理員可改成員、設定、刪除誤植的紀錄。
import * as db from './db.js';
import { checkLinkToken, sessionCookie, sessionUser } from './auth.js';
import PAGE from './page.js';

const SECURITY = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY } });
const html = (body, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, ...SECURITY } });
const fail = (status, error) => json({ error }, status);

const str = (v, max) => String(v ?? '').trim().slice(0, max);

export async function handleWeb(request, env, url) {
  const secret = env.LINE_CHANNEL_SECRET;
  const path = url.pathname;

  // 從 LINE 的個人連結進來：換成 cookie 後導向報表，網址列不留 token
  if (path === '/r' && request.method === 'GET') {
    const userId = await checkLinkToken(secret, url.searchParams.get('t'));
    if (!userId) return html(notice('連結已失效', '請回到 LINE，在與機器人的一對一聊天室點選單的「查看報表」，取得新的連結。'), 401);
    return new Response(null, {
      status: 302,
      headers: { location: '/report', 'set-cookie': await sessionCookie(secret, userId), ...SECURITY },
    });
  }

  if (path !== '/report' && !path.startsWith('/api/')) return null;

  const userId = await sessionUser(secret, request);
  const me = userId && (await db.getMember(env.DB, userId));
  const admin = db.isAdmin(me);
  const allowed = me && (admin || me.family_unit);

  if (path === '/report' && request.method === 'GET') {
    return allowed
      ? html(PAGE)
      : html(notice('需要從 LINE 開啟', '請在與機器人的一對一聊天室點選單的「查看報表」，用它回覆的連結開啟。'), 401);
  }

  if (!allowed) return fail(401, '請重新從 LINE 開啟報表連結');

  if (request.method === 'GET') {
    if (path === '/api/data') return json(await snapshot(env.DB, me, admin));
    const m = /^\/api\/export\/(members|fund|events|expenses)\.csv$/.exec(path);
    if (m) return admin ? exportCsv(env.DB, m[1]) : fail(403, '只有管理員可以匯出');
    return fail(404, 'not found');
  }

  if (request.method !== 'POST') return fail(405, 'method not allowed');
  if (!admin) return fail(403, '只有管理員可以修改');
  // 只接受本站頁面送出的 JSON，擋掉跨站表單
  if (request.headers.get('origin') !== url.origin) return fail(403, 'forbidden');
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) return fail(415, 'json only');
  let body;
  try { body = await request.json(); } catch { return fail(400, 'bad json'); }

  const fn = MUTATIONS[path];
  if (!fn) return fail(404, 'not found');
  const err = await fn(env.DB, body || {}, me);
  return err ? fail(400, err) : json(await snapshot(env.DB, await db.getMember(env.DB, me.line_user_id), true));
}

const MUTATIONS = {
  async '/api/member'(d, b, me) {
    const target = await db.getMember(d, str(b.id, 64));
    if (!target) return '找不到這位成員';
    const role = b.role === db.ADMIN ? db.ADMIN : '成員';
    if (target.role === db.ADMIN && role !== db.ADMIN && (await db.adminCount(d)) <= 1) return '至少要保留一位管理員';
    const display_name = str(b.display_name, 40);
    if (!display_name) return '名稱不能空白';
    const family_unit = str(b.family_unit, 20);
    const note = str(b.note, 100);
    await db.updateMember(d, target.line_user_id, {
      display_name, family_unit, role, note: family_unit ? note.replace(/^待分配家庭$/, '') : note || '待分配家庭',
    });
  },

  async '/api/member/delete'(d, b, me) {
    const target = await db.getMember(d, str(b.id, 64));
    if (!target) return '找不到這位成員';
    if (target.line_user_id === me.line_user_id) return '不能刪除自己';
    if (target.role === db.ADMIN && (await db.adminCount(d)) <= 1) return '至少要保留一位管理員';
    await db.deleteMember(d, target.line_user_id);
  },

  async '/api/settings'(d, b) {
    const opening = Number(b.opening_balance);
    if (!Number.isSafeInteger(opening)) return '期初餘額必須是整數';
    const group = str(b.group_id, 64);
    if (group && !/^C[0-9a-f]{32}$/.test(group)) return '群組 ID 格式不對（C 開頭加 32 個字元）';
    await db.setSetting(d, 'opening_balance', opening);
    await db.setSetting(d, 'group_id', group);
  },

  async '/api/fund/delete'(d, b) {
    if (!Number.isInteger(b.id)) return 'bad id';
    await db.deleteFundRow(d, b.id);
  },

  async '/api/expense/delete'(d, b) {
    if (!Number.isInteger(b.id)) return 'bad id';
    await db.deleteExpense(d, b.id);
  },
};

async function snapshot(d, me, admin) {
  const [members, fund, fundRows, events, expenses, opening, groupId] = await Promise.all([
    db.getAllMembers(d), db.getFundBalance(d), db.getFundRows(d), db.getEvents(d), db.getAllExpenses(d),
    db.getSetting(d, 'opening_balance', '0'), db.getSetting(d, 'group_id'),
  ]);
  const subsidy = {};
  for (const r of fundRows) if (r.ref_event_id && r.type === '支出') subsidy[r.ref_event_id] = (subsidy[r.ref_event_id] || 0) + r.amount;
  return {
    me: { id: me.line_user_id, name: me.display_name, family: me.family_unit, admin },
    balance: fund.balance,
    fund: fundRows,
    events: events.map((e) => {
      const rows = expenses.filter((x) => x.event_id === e.event_id).reverse();
      return { ...e, split: db.splitOf(rows, subsidy[e.event_id] || 0), expenses: rows };
    }),
    // 成員只看得到名字與家庭；LINE ID 與設定只給管理員
    members: admin
      ? members
      : members.filter((m) => m.family_unit).map((m) => ({ display_name: m.display_name, family_unit: m.family_unit, role: m.role })),
    settings: admin ? { opening_balance: parseInt(opening, 10) || 0, group_id: groupId } : null,
  };
}

const TABLES = {
  members: ['line_user_id', 'display_name', 'family_unit', 'role', 'joined_at', 'note'],
  fund: ['id', 'ts', 'type', 'amount', 'description', 'operator', 'ref_event_id'],
  events: ['event_id', 'event_name', 'event_date', 'status', 'created_by', 'created_at'],
  expenses: ['id', 'event_id', 'family_unit', 'submitter', 'item_name', 'amount', 'receipt_url', 'submitted_at', 'is_settled', 'settled_at', 'settled_by'],
};

// 試算表會把 = + - @ 開頭的儲存格當公式，前面補一個單引號
export function csvCell(v) {
  let s = String(v ?? '');
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function exportCsv(d, table) {
  const cols = TABLES[table];
  const rows = (await d.prepare(`SELECT ${cols.join(', ')} FROM ${table} ORDER BY 1`).all()).results;
  const lines = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))];
  return new Response('﻿' + lines.join('\r\n') + '\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${table}-${db.nowStr().slice(0, 10).replace(/\//g, '')}.csv"`,
      ...SECURITY,
    },
  });
}

function notice(title, body) {
  return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.7 system-ui,-apple-system,"PingFang TC","Noto Sans TC",sans-serif;background:#f6f4f0;color:#26221c;margin:0;display:grid;min-height:100vh;place-items:center}main{max-width:26rem;padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;color:#5c554a}</style>
<main><h1>${title}</h1><p>${body}</p></main></html>`;
}

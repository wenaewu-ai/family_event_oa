import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, uid, textOf, GROUP, ORIGIN } from './helpers.mjs';
import { splitOf, nowStr } from '../src/db.js';
import { validDate } from '../src/bot.js';
import { csvCell } from '../src/web.js';

// 建好一位管理員（1 號，大房）與兩位成員（2 號二房、3 號三房）
async function family() {
  const t = setup();
  await t.say(1, '認領管理員 open-sesame');
  const cookie = await t.login(1);
  for (const n of [2, 3]) await t.hook({ type: 'follow', replyToken: 'r', source: t.source(n) });
  const set = (n, family_unit, role = '成員') =>
    t.web('/api/member', { cookie, body: { id: uid(n), display_name: '成員' + n, family_unit, role } });
  await set(1, '大房', '管理員');
  await set(2, '二房');
  await set(3, '三房');
  return { ...t, cookie, set };
}

test('webhook 拒絕錯誤的簽章', async () => {
  const t = setup();
  const r = await t.hook({ type: 'follow', replyToken: 'r', source: t.source(1) }, { badSignature: true });
  assert.equal(r.status, 400);
  assert.equal(r.out.length, 0);
});

test('加好友會建立待分配成員；沒有家庭單位不能用功能', async () => {
  const t = setup();
  const r = await t.hook({ type: 'follow', replyToken: 'r', source: t.source(5) });
  assert.match(textOf(r), /歡迎/);
  assert.match(textOf(await t.tap(5, 'action=view_fund')), /尚未設定家庭單位/);
  assert.match(textOf(await t.say(5, '報表')), /尚未設定家庭單位/);
  // 群組裡的閒聊不回應
  assert.equal((await t.say(6, '大家好', GROUP)).out.length, 0);
});

test('認領管理員：代碼要對、只能一位、不能在群組', async () => {
  const t = setup();
  assert.match(textOf(await t.say(1, '認領管理員 wrong')), /代碼不正確/);
  assert.match(textOf(await t.say(1, '認領管理員 open-sesame', GROUP)), /一對一/);
  assert.match(textOf(await t.say(1, '認領管理員 open-sesame')), /已成為管理員/);
  assert.match(textOf(await t.say(2, '認領管理員 open-sesame')), /已經有管理員/);
});

test('完整流程：建活動、提交、加入分攤、補貼、關帳、結清', async () => {
  const t = await family();

  // 公積金收入 10000
  await t.tap(1, 'action=add_fund');
  await t.tap(1, 'action=add_fund_type&type=收入');
  assert.match(textOf(await t.say(1, 'abc')), /格式錯誤/);
  assert.match(textOf(await t.say(1, '0 測試')), /必須大於 0/);
  assert.match(textOf(await t.say(1, '１２３ 全形')), /格式錯誤/);
  let r = await t.say(1, '10000 年度公積金');
  assert.match(JSON.stringify(r.out[0].messages), /\$10,000/);

  // 建立活動
  await t.tap(1, 'action=create_event');
  await t.say(1, '清明節');
  assert.match(textOf(await t.say(1, '2026/02/30')), /日期格式錯誤/);
  r = await t.say(1, '2026/04/05');
  const id = /EVT\d{12}/.exec(textOf(r))[0];

  // 大房 3000、二房 1500；三房以 0 元加入
  await t.tap(1, `action=submit_expense&event_id=${id}`);
  await t.say(1, '3000 祭品');
  await t.tap(2, `action=submit_expense&event_id=${id}`);
  await t.say(2, '1500 金紙 香燭');
  assert.match(textOf(await t.tap(3, `action=join_split&event_id=${id}`)), /已加入分攤/);
  assert.match(textOf(await t.tap(3, `action=join_split&event_id=${id}`)), /已在分攤名單中/);

  // 補貼 1500 → (4500 - 1500) / 3 = 1000
  await t.tap(1, `action=fund_event_subsidy&event_id=${id}`);
  await t.say(1, '1500');
  let data = await (await t.web('/api/data', { cookie: t.cookie })).json();
  const ev = data.events[0];
  assert.equal(ev.split.total, 4500);
  assert.equal(ev.split.per_unit, 1000);
  assert.deepEqual(ev.split.families.map((f) => [f.family_unit, f.balance]), [['大房', 2000], ['二房', 500], ['三房', -1000]]);
  assert.equal(data.balance, 8500);

  // 進行中不能結清；關帳後才行
  assert.match(textOf(await t.tap(1, `action=mark_settled&event_id=${id}`)), /請先關閉活動/);
  await t.tap(1, `action=toggle_event_status&event_id=${id}`);
  assert.match(textOf(await t.tap(2, `action=submit_expense&event_id=${id}`)), /活動已結束/);
  r = await t.tap(1, `action=mark_settled&event_id=${id}`);
  const items = r.out[0].messages[0].quickReply.items;
  assert.equal(items.length, 3);
  assert.ok(items.every((i) => [...i.action.label].length <= 20));
  r = await t.tap(1, items[0].action.data);
  assert.match(textOf(r), /標記為結清（共更新 1 筆）/);
  data = await (await t.web('/api/data', { cookie: t.cookie })).json();
  assert.equal(data.events[0].split.settled_count, 1);
});

test('非管理員不能新增收支、結清、建活動、補貼', async () => {
  const t = await family();
  for (const a of ['add_fund', 'add_fund_type&type=收入', 'create_event']) {
    assert.match(textOf(await t.tap(2, 'action=' + a)), /只有管理員/);
  }
  // 沒進入輸入流程，直接打金額不會記帳
  assert.equal((await t.say(2, '5000 偷加')).out.length, 0);
  await t.tap(1, 'action=create_event');
  await t.say(1, '中秋');
  const id = /EVT\d{12}/.exec(textOf(await t.say(1, '2026/09/25')))[0];
  for (const a of ['settle&family=二房', 'mark_settled', 'fund_event_subsidy', 'toggle_event_status']) {
    assert.match(textOf(await t.tap(2, `action=${a}&event_id=${id}`)), /只有管理員/);
  }
  const data = await (await t.web('/api/data', { cookie: t.cookie })).json();
  assert.equal(data.fund.length, 0);
  assert.equal(data.events[0].status, '進行中');
});

test('取消會中止輸入流程', async () => {
  const t = await family();
  await t.tap(1, 'action=add_fund_type&type=支出');
  assert.match(textOf(await t.say(1, '取消')), /已取消/);
  assert.equal((await t.say(1, '500 不該記')).out.length, 0);
});

test('收支會通知到設定的群組；其他群組的操作不理', async () => {
  const t = await family();
  await t.web('/api/settings', { cookie: t.cookie, body: { opening_balance: 2000, group_id: GROUP } });
  await t.tap(1, 'action=add_fund_type&type=支出');
  const r = await t.say(1, '500 掃墓工具');
  const push = r.out.find((x) => x.kind === 'push');
  assert.equal(push.to, GROUP);
  assert.match(JSON.stringify(push.messages), /\$1,500/); // 2000 - 500
  assert.equal((await t.tap(1, 'action=view_fund', 'C' + 'b'.repeat(32))).out.length, 0);
  assert.equal((await t.tap(1, 'action=view_fund', GROUP)).out.length, 1);
  // 群組裡不發個人報表連結
  assert.doesNotMatch(textOf(await t.tap(1, 'action=open_report', GROUP)), /https:/);
});

test('重送的事件不重複處理', async () => {
  const t = await family();
  const r = await t.hook({
    type: 'postback', replyToken: 'r', source: t.source(1), postback: { data: 'action=view_fund' },
    deliveryContext: { isRedelivery: true },
  });
  assert.equal(r.out.length, 0);
});

test('報表頁：要登入、成員唯讀、看不到 LINE ID', async () => {
  const t = await family();
  assert.equal((await t.web('/report')).status, 401);
  assert.equal((await t.web('/api/data')).status, 401);
  assert.equal((await t.web('/r?t=' + uid(1) + '.9999999999.forged')).status, 401);
  assert.equal((await t.web('/api/data', { cookie: 'oa_session=' + uid(1) + '.9999999999.forged' })).status, 401);

  const member = await t.login(2);
  const page = await t.web('/report', { cookie: member });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  const data = await (await t.web('/api/data', { cookie: member })).json();
  assert.equal(data.me.admin, false);
  assert.equal(data.settings, null);
  assert.ok(data.members.length === 3 && data.members.every((m) => !('line_user_id' in m)));
  assert.equal((await t.web('/api/member', { cookie: member, body: { id: uid(2), display_name: 'x', family_unit: 'x', role: '管理員' } })).status, 403);
  assert.equal((await t.web('/api/export/members.csv', { cookie: member })).status, 403);

  // 被移除的成員，舊 cookie 立刻失效
  await t.web('/api/member/delete', { cookie: t.cookie, body: { id: uid(2) } });
  assert.equal((await t.web('/api/data', { cookie: member })).status, 401);
});

test('管理 API：擋跨站、保留最後一位管理員、不能刪自己', async () => {
  const t = await family();
  const body = { id: uid(1), display_name: '成員1', family_unit: '大房', role: '成員' };
  assert.equal((await t.web('/api/member', { cookie: t.cookie, body, origin: 'https://evil.example' })).status, 403);
  assert.equal((await t.web('/api/member', { cookie: t.cookie, body, origin: '' })).status, 403);
  let r = await t.web('/api/member', { cookie: t.cookie, body });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /至少要保留一位管理員/);
  assert.equal((await t.web('/api/member/delete', { cookie: t.cookie, body: { id: uid(1) } })).status, 400);
  assert.equal((await t.web('/api/settings', { cookie: t.cookie, body: { opening_balance: 'abc', group_id: '' } })).status, 400);
  assert.equal((await t.web('/api/settings', { cookie: t.cookie, body: { opening_balance: 0, group_id: 'nope' } })).status, 400);

  // 有第二位管理員後，就能把第一位降為成員
  await t.set(2, '二房', '管理員');
  assert.equal((await t.web('/api/member', { cookie: t.cookie, body })).status, 200);
  assert.equal((await t.web('/api/settings', { cookie: t.cookie, body: { opening_balance: 0, group_id: '' } })).status, 403);
});

test('匯出 CSV 與刪除誤植紀錄', async () => {
  const t = await family();
  await t.tap(1, 'action=add_fund_type&type=收入');
  await t.say(1, '800 =SUM(A1)');
  let res = await t.web('/api/export/fund.csv', { cookie: t.cookie });
  const csv = await res.text();
  assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(csv, /,收入,800,'=SUM\(A1\),成員1,/);
  const data = await (await t.web('/api/data', { cookie: t.cookie })).json();
  res = await t.web('/api/fund/delete', { cookie: t.cookie, body: { id: data.fund[0].id } });
  assert.equal((await res.json()).balance, 0);
  assert.equal((await t.web('/api/export/states.csv', { cookie: t.cookie })).status, 404);
});

test('小工具', () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell(-5), '-5');
  assert.equal(csvCell('-5'), "'-5");
  assert.ok(validDate('2024/02/29') && !validDate('2026/02/29') && !validDate('2026/4/5'));
  assert.equal(nowStr(new Date('2026-12-31T16:05:00Z')), '2027/01/01 00:05');
  assert.deepEqual(splitOf([], 500), {
    total: 0, fund_contribution: 500, net_total: 0, per_unit: 0, families: [], settled_count: 0, total_families: 0,
  });
  assert.equal(splitOf([{ family_unit: 'a', amount: 100, is_settled: 0 }], 500).per_unit, 0);
  assert.ok(ORIGIN);
});

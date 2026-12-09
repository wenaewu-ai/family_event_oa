// LINE 事件處理：選單與卡片按鈕（postback）、多步驟輸入（文字訊息）、加好友與進群組
import * as db from './db.js';
import * as flex from './flex.js';
import { text } from './line.js';
import { makeLinkToken } from './auth.js';

const CANCEL_HINT = '輸入「取消」可中止操作。';
const NO_FAMILY = '⚠️ 尚未設定家庭單位，請聯繫管理員。';
const ASCII_DIGITS = /^[0-9]+$/;

// c = { env, db, line, origin, ev, userId, groupId, replyToken, member, reply() }
export async function handleEvent(env, line, origin, ev) {
  if (ev.deliveryContext && ev.deliveryContext.isRedelivery) return; // 重送的事件不重做，避免重複記帳
  const src = ev.source || {};
  const c = {
    env, line, origin, ev, db: env.DB,
    userId: src.userId, groupId: src.groupId || '', replyToken: ev.replyToken,
    reply: (messages) => line.reply(ev.replyToken, messages),
  };

  if (ev.type === 'join') return onJoin(c);
  if (!c.userId) return;
  if (ev.type === 'follow') return onFollow(c);

  const isText = ev.type === 'message' && ev.message && ev.message.type === 'text';
  if (ev.type !== 'postback' && !isText) return;

  // 設定了家族群組之後，其他群組的訊息一律不理
  const allowed = await db.getSetting(c.db, 'group_id');
  if (allowed && c.groupId && c.groupId !== allowed) return;

  c.member = await db.getMember(c.db, c.userId);
  return ev.type === 'postback' ? onPostback(c) : onMessage(c);
}

// 沒見過的人先建一筆「待分配家庭」，管理員在報表頁就看得到
async function register(c) {
  let name = '新成員';
  try {
    name = (await c.line.profile(c.userId, c.groupId)).displayName || name;
  } catch (e) {
    console.error('profile failed', e.message);
  }
  c.member = await db.registerMember(c.db, c.userId, name);
  return c.member;
}

async function pushGroup(c, message) {
  const groupId = await db.getSetting(c.db, 'group_id');
  if (!groupId) return;
  try {
    await c.line.push(groupId, message);
  } catch (e) {
    console.error('group push failed', e.message);
  }
}

// ── 加好友／進群組 ────────────────────────────────
async function onFollow(c) {
  const m = await register(c);
  await c.reply(text(
    `👋 歡迎 ${m.display_name} 加入家族服務！\n\n` +
    '請告知管理員將你加入成員清單，設定好家庭單位後即可使用所有功能。',
  ));
}

async function onJoin(c) {
  const known = await db.getSetting(c.db, 'group_id');
  console.log('joined group', c.groupId);
  await c.reply(text(
    '🏠 家族記帳 Bot 已就位！\n\n' +
    '請加我為好友，再點選聊天室下方選單開始使用：\n' +
    '💰 公積金　📋 活動費用　👤 我的紀錄' +
    (known || !c.groupId ? '' : `\n\n管理員請到報表頁的「設定」填入本群組 ID，之後收支與結清會通知到這裡：\n${c.groupId}`),
  ));
}

// ── 文字訊息 ──────────────────────────────────────
async function onMessage(c) {
  const input = c.ev.message.text.trim();
  const direct = !c.groupId && c.ev.source.type === 'user';

  const claim = /^認領管理員\s+(\S+)$/.exec(input);
  if (claim) return claimAdmin(c, claim[1], direct);

  if (direct && (input === '報表' || input === '管理')) {
    if (!c.member) await register(c);
    return openReport(c);
  }

  if (!c.member || !c.member.family_unit) {
    // 群組裡的閒聊不打擾；一對一時才提醒
    if (!direct) return;
    if (!c.member) await register(c);
    return c.reply(text(`${NO_FAMILY}\n\n你的 LINE ID：${c.userId}`));
  }

  const st = await db.getState(c.db, c.userId);
  if (!st) return; // 不在輸入流程中的訊息不處理

  if (input === '取消') {
    await db.clearState(c.db, c.userId);
    return c.reply(text('已取消操作。'));
  }

  const fn = STATES[st.state];
  if (fn) return fn(c, st.data, input);
}

// 還沒有任何管理員時，用部署時設定的一次性代碼認領
async function claimAdmin(c, code, direct) {
  if (!direct) return c.reply(text('⚠️ 請在與我的一對一聊天室輸入，不要在群組裡輸入代碼。'));
  if (!c.member) await register(c);
  if (await db.adminCount(c.db)) return c.reply(text('⚠️ 已經有管理員了。請現任管理員到報表頁把你設為管理員。'));
  const expect = c.env.SETUP_CODE || '';
  if (!expect || code !== expect) return c.reply(text('⚠️ 代碼不正確。'));
  await db.setRole(c.db, c.userId, db.ADMIN);
  return c.reply(text('✅ 你已成為管理員。\n\n輸入「報表」可以開啟管理頁面，先替自己和家人設定家庭單位。'));
}

async function openReport(c) {
  if (c.groupId) return c.reply(text('📊 報表連結是個人專屬的。請到與我的一對一聊天室，點選單的「查看報表」。'));
  if (!db.isAdmin(c.member) && !c.member.family_unit) return c.reply(text(NO_FAMILY));
  const token = await makeLinkToken(c.env.LINE_CHANNEL_SECRET, c.userId);
  return c.reply(text(
    `📊 ${db.isAdmin(c.member) ? '報表與管理' : '家族報表'}\n${c.origin}/r?t=${token}\n\n` +
    '這是你個人的連結，10 分鐘內有效，請不要轉傳。',
  ));
}

function parseAmountAndText(input) {
  const m = /^(\S+)\s+([\s\S]+)$/.exec(input);
  if (!m || !ASCII_DIGITS.test(m[1])) return null;
  return { amount: parseInt(m[1], 10), rest: m[2].trim() };
}

const STATES = {
  // 公積金：金額 說明
  async await_fund_input(c, data, input) {
    const p = parseAmountAndText(input);
    if (!p) {
      return c.reply(text(`⚠️ 格式錯誤，請重新輸入：\n金額（數字）空格 說明\n\n範例：5000 清明節採購費\n\n${CANCEL_HINT}`));
    }
    if (p.amount <= 0) {
      return c.reply(text(`⚠️ 金額必須大於 0，請重新輸入：\n\n範例：5000 清明節採購費\n\n${CANCEL_HINT}`));
    }
    const type = data.type === '收入' ? '收入' : '支出';
    const operator = c.member.display_name;
    const r = await db.addFundTransaction(c.db, type, p.amount, p.rest, operator);
    await db.clearState(c.db, c.userId);
    await c.reply(flex.fundBalanceCard(r.balance, {
      type, amount: p.amount, description: p.rest, operator, timestamp: db.nowStr(),
    }));
    await pushGroup(c, flex.fundPushNotification(type, p.amount, p.rest, operator, r.balance));
  },

  // 活動費用：金額 項目
  async await_expense_input(c, data, input) {
    const p = parseAmountAndText(input);
    if (!p) {
      return c.reply(text(`⚠️ 格式錯誤，請重新輸入：\n金額（數字）空格 費用說明\n\n範例：1500 祭品（雞、魚、豬肉）\n\n${CANCEL_HINT}`));
    }
    if (p.amount <= 0) {
      return c.reply(text(`⚠️ 金額必須大於 0，請重新輸入：\n\n範例：1500 祭品（雞、魚、豬肉）\n\n${CANCEL_HINT}`));
    }
    const ev = await db.getEvent(c.db, data.event_id);
    if (!ev || ev.status !== db.OPEN) {
      await db.clearState(c.db, c.userId);
      return c.reply(text('⚠️ 活動已結束，無法再提交費用。'));
    }
    const fu = c.member.family_unit;
    await db.submitExpense(c.db, ev.event_id, fu, c.member.display_name, p.rest, p.amount);
    await db.clearState(c.db, c.userId);
    const expenses = await db.getFamilyExpenses(c.db, ev.event_id, fu);
    return c.reply(flex.myExpensesCard(ev.event_name, ev.event_id, fu, expenses));
  },

  // 公積金補貼活動：金額
  async await_fund_subsidy(c, data, input) {
    if (!ASCII_DIGITS.test(input) || parseInt(input, 10) <= 0) {
      return c.reply(text(`⚠️ 請輸入大於 0 的數字金額\n範例：5000\n\n${CANCEL_HINT}`));
    }
    const ev = await db.getEvent(c.db, data.event_id);
    if (!ev || !db.isAdmin(c.member)) {
      await db.clearState(c.db, c.userId);
      return c.reply(text('⚠️ 發生錯誤，請重新操作。'));
    }
    const amount = parseInt(input, 10);
    const operator = c.member.display_name;
    const desc = `活動補貼：${ev.event_name}`;
    const r = await db.addFundTransaction(c.db, '支出', amount, desc, operator, ev.event_id);
    await db.clearState(c.db, c.userId);
    const split = await db.calculateSplit(c.db, ev.event_id);
    await c.reply(flex.eventDetailCard(ev, split, { admin: true, familyUnit: c.member.family_unit }));
    await pushGroup(c, flex.fundPushNotification('支出', amount, desc, operator, r.balance));
  },

  async await_event_name(c, data, input) {
    await db.setState(c.db, c.userId, 'await_event_date', { event_name: input.slice(0, 40) });
    return c.reply(text(`活動名稱：${input.slice(0, 40)}\n\n請輸入活動日期（格式：YYYY/MM/DD）\n例如：2026/04/05\n\n${CANCEL_HINT}`));
  },

  async await_event_date(c, data, input) {
    if (!validDate(input)) {
      return c.reply(text('⚠️ 日期格式錯誤，請輸入 YYYY/MM/DD\n例如：2026/04/05'));
    }
    const r = await db.createEvent(c.db, data.event_name, input, c.member.display_name);
    await db.clearState(c.db, c.userId);
    return c.reply(text(`✅ 活動已建立！\n\n📌 ${r.event_name}\n📅 ${input}\n🆔 ${r.event_id}\n\n成員現在可以開始提交費用了。`));
  },
};

export function validDate(s) {
  const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

// ── Postback ──────────────────────────────────────
async function onPostback(c) {
  const q = new URLSearchParams(c.ev.postback.data);
  const fn = ACTIONS[q.get('action')];
  if (!fn) return console.warn('unknown action', q.get('action'));

  if (!c.member) await register(c);
  if (fn.open) return fn(c, q); // 不需要家庭單位也能用的動作
  if (!c.member.family_unit) return c.reply(text(`${NO_FAMILY}\n\n你的 LINE ID：${c.userId}`));
  if (fn.admin && !db.isAdmin(c.member)) return c.reply(text(`⚠️ 只有管理員可以${fn.admin}。`));

  if (fn.event) {
    const ev = await db.getEvent(c.db, q.get('event_id') || '');
    if (!ev) return c.reply(text('找不到該活動，請重新選擇。'));
    return fn(c, q, ev);
  }
  return fn(c, q);
}

const detail = async (c, ev) => flex.eventDetailCard(ev, await db.calculateSplit(c.db, ev.event_id), {
  admin: db.isAdmin(c.member), familyUnit: c.member.family_unit,
});

// 旗標：admin = 僅管理員（值是動作名稱）；event = 需要有效的活動；open = 不需家庭單位
const act = (flags, fn) => Object.assign(fn, flags);

const ACTIONS = {
  open_report: act({ open: true }, (c) => openReport(c)),
  view_fund_detail: act({ open: true }, (c) => openReport(c)),

  view_fund: act({}, async (c) => {
    const r = await db.getFundBalance(c.db);
    return c.reply(flex.fundBalanceCard(r.balance, r.last_op));
  }),

  add_fund: act({ admin: '新增公積金收支' }, (c) => c.reply(text('請選擇收支類型：', {
    items: [
      quick('➕ 收入', 'action=add_fund_type&type=收入', '➕ 收入'),
      quick('➖ 支出', 'action=add_fund_type&type=支出', '➖ 支出'),
    ],
  }))),

  add_fund_type: act({ admin: '新增公積金收支' }, async (c, q) => {
    const type = q.get('type') === '收入' ? '收入' : '支出';
    await db.setState(c.db, c.userId, 'await_fund_input', { type });
    return c.reply(text(`${type === '收入' ? '➕ 收入' : '➖ 支出'}\n\n請輸入金額與說明（格式：金額 說明）\n範例：5000 清明節採購費\n\n${CANCEL_HINT}`));
  }),

  list_events: act({}, async (c) => {
    const events = (await db.getEvents(c.db)).slice(0, 9);
    if (!events.length && !db.isAdmin(c.member)) {
      return c.reply(text('目前沒有任何活動紀錄。\n請管理員建立第一個活動！'));
    }
    const splits = await Promise.all(events.map((e) => db.calculateSplit(c.db, e.event_id)));
    return c.reply(flex.eventListCarousel(events.map((e, i) => ({
      ...e, settled_count: splits[i].settled_count, total_families: splits[i].total_families,
      total_amount: splits[i].total, amount_per_unit: splits[i].per_unit,
    }))));
  }),

  view_event: act({ event: true }, async (c, q, ev) => c.reply(await detail(c, ev))),

  view_expenses: act({ event: true }, async (c, q, ev) =>
    c.reply(flex.eventAllExpensesCard(ev, await db.getEventExpenses(c.db, ev.event_id)))),

  submit_expense: act({ event: true }, async (c, q, ev) => {
    if (ev.status !== db.OPEN) return c.reply(text('⚠️ 活動已結束，無法再提交費用。'));
    const fu = c.member.family_unit;
    const expenses = await db.getFamilyExpenses(c.db, ev.event_id, fu);
    let existing = '';
    if (expenses.length) {
      const lines = expenses.map((e) => `  • ${e.submitter}：${e.item_name} ${flex.money(e.amount)}`).join('\n');
      existing = `\n\n${fu} 目前已提交：\n${lines}\n小計：${flex.money(expenses.reduce((s, e) => s + e.amount, 0))}`;
    }
    await db.setState(c.db, c.userId, 'await_expense_input', { event_id: ev.event_id });
    return c.reply(text(`📤 提交費用　─　${ev.event_name}${existing}\n\n請輸入本次費用（格式：金額 說明）\n範例：1500 祭品（雞、魚、豬肉）\n\n${CANCEL_HINT}`));
  }),

  join_split: act({ event: true }, async (c, q, ev) => {
    if (ev.status !== db.OPEN) return c.reply(text('⚠️ 活動已結束，無法加入分攤。'));
    const fu = c.member.family_unit;
    const added = await db.joinSplit(c.db, ev.event_id, fu, c.member.display_name || c.userId);
    return c.reply([
      text(added ? `✅ ${fu} 已加入分攤，每戶分攤金額已更新。` : `ℹ️ ${fu} 已在分攤名單中。`),
      await detail(c, ev),
    ]);
  }),

  my_records: act({}, async (c) => {
    const [ev] = await db.getEvents(c.db, db.OPEN);
    if (!ev) return c.reply(text('目前沒有進行中的活動。'));
    const fu = c.member.family_unit;
    return c.reply(flex.myExpensesCard(ev.event_name, ev.event_id, fu, await db.getFamilyExpenses(c.db, ev.event_id, fu)));
  }),

  create_event: act({ admin: '建立活動' }, async (c) => {
    await db.setState(c.db, c.userId, 'await_event_name', {});
    return c.reply(text(`📌 建立新活動\n\n請輸入活動名稱：\n例如：2026 清明節\n\n${CANCEL_HINT}`));
  }),

  toggle_event_status: act({ admin: '變更活動狀態', event: true }, async (c, q, ev) => {
    const status = ev.status === db.OPEN ? db.CLOSED : db.OPEN;
    await db.updateEventStatus(c.db, ev.event_id, status);
    return c.reply(await detail(c, { ...ev, status }));
  }),

  fund_event_subsidy: act({ admin: '設定公積金補貼', event: true }, async (c, q, ev) => {
    const [split, fund] = await Promise.all([db.calculateSplit(c.db, ev.event_id), db.getFundBalance(c.db)]);
    await db.setState(c.db, c.userId, 'await_fund_subsidy', { event_id: ev.event_id });
    const already = split.fund_contribution > 0 ? `（本活動已補貼 ${flex.money(split.fund_contribution)}）\n` : '';
    return c.reply(text(
      `💰 公積金補貼　─　${ev.event_name}\n\n活動總費用：${flex.money(split.total)}\n公積金餘額：${flex.money(fund.balance)}\n${already}\n` +
      `請輸入本次補貼金額（數字）：\n\n${CANCEL_HINT}`,
    ));
  }),

  mark_settled: act({ admin: '標記結清', event: true }, async (c, q, ev) => {
    if (ev.status !== db.CLOSED) return c.reply(text('⚠️ 請先關閉活動（關帳）後，才能進行結清。'));
    const unsettled = (await db.calculateSplit(c.db, ev.event_id)).families.filter((f) => !f.is_settled);
    if (!unsettled.length) return c.reply(text('✅ 所有家庭都已結清！'));
    // Quick Reply 最多 13 項；postback data 上限 300 字元，放不下的家庭略過
    const items = unsettled
      .map((f) => ({ f, data: `action=settle&event_id=${ev.event_id}&family=${encodeURIComponent(f.family_unit)}` }))
      .filter((x) => x.data.length <= 300)
      .slice(0, 13)
      .map(({ f, data }) => quick(`${f.family_unit} (${flex.money(f.paid)})`, data, `結清 ${f.family_unit}`));
    return c.reply(text('請選擇要標記結清的家庭：', { items }));
  }),

  settle: act({ admin: '標記結清', event: true }, async (c, q, ev) => {
    const fu = q.get('family') || '';
    if (ev.status !== db.CLOSED) return c.reply(text('⚠️ 請先關閉活動（關帳）後，才能進行結清。'));
    const count = await db.markFamilySettled(c.db, ev.event_id, fu, c.member.display_name);
    if (!count) return c.reply(text(`ℹ️ 「${fu}」沒有待結清的費用。`));
    await c.reply(text(`✅ 已將「${fu}」標記為結清（共更新 ${count} 筆）`));
    await pushGroup(c, flex.settledPushNotification(ev.event_name, fu, c.member.display_name));
  }),
};

// Quick Reply 的 label 上限 20 字
function quick(label, data, displayText) {
  const short = [...label].length > 20 ? [...label].slice(0, 19).join('') + '…' : label;
  return { type: 'action', action: { type: 'postback', label: short, data, displayText } };
}

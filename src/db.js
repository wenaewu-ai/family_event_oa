// 資料層：所有 D1 讀寫都在這裡（原本的 utils/sheets.py）

export const ADMIN = '管理員';
export const OPEN = '進行中';
export const CLOSED = '已結束';

// 台北時間的 YYYY/MM/DD HH:MM
export function nowStr(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Taipei', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

const all = async (stmt) => (await stmt.all()).results;

// ── 設定 ──────────────────────────────────────────
export async function getSetting(db, k, fallback = '') {
  const r = await db.prepare('SELECT v FROM settings WHERE k = ?1').bind(k).first();
  return r ? r.v : fallback;
}

export async function setSetting(db, k, v) {
  await db.prepare('INSERT INTO settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2')
    .bind(k, String(v)).run();
}

// ── 成員 ──────────────────────────────────────────
export function getMember(db, userId) {
  return db.prepare('SELECT * FROM members WHERE line_user_id = ?1').bind(userId).first();
}

export function getAllMembers(db) {
  return all(db.prepare('SELECT * FROM members ORDER BY family_unit = \'\' DESC, family_unit, joined_at'));
}

export const isAdmin = (member) => !!member && member.role === ADMIN;

export async function adminCount(db) {
  return (await db.prepare('SELECT COUNT(*) AS n FROM members WHERE role = ?1').bind(ADMIN).first()).n;
}

// 第一次出現的人自動建立一筆「待分配家庭」
export async function registerMember(db, userId, displayName) {
  await db.prepare(
    'INSERT INTO members (line_user_id, display_name, joined_at, note) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(line_user_id) DO NOTHING',
  ).bind(userId, displayName, nowStr(), '待分配家庭').run();
  return getMember(db, userId);
}

export async function updateMember(db, userId, f) {
  await db.prepare(
    'UPDATE members SET display_name = ?2, family_unit = ?3, role = ?4, note = ?5 WHERE line_user_id = ?1',
  ).bind(userId, f.display_name, f.family_unit, f.role, f.note).run();
}

export async function setRole(db, userId, role) {
  await db.prepare('UPDATE members SET role = ?2 WHERE line_user_id = ?1').bind(userId, role).run();
}

export async function deleteMember(db, userId) {
  await db.batch([
    db.prepare('DELETE FROM members WHERE line_user_id = ?1').bind(userId),
    db.prepare('DELETE FROM states WHERE line_user_id = ?1').bind(userId),
  ]);
}

// ── 公積金 ────────────────────────────────────────
export async function getFundBalance(db) {
  const opening = parseInt(await getSetting(db, 'opening_balance', '0'), 10) || 0;
  const s = await db.prepare(
    "SELECT COALESCE(SUM(CASE WHEN type = '收入' THEN amount ELSE -amount END), 0) AS d FROM fund",
  ).first();
  const last = await db.prepare('SELECT * FROM fund ORDER BY id DESC LIMIT 1').first();
  return {
    balance: opening + s.d,
    last_op: last && {
      type: last.type, amount: last.amount, description: last.description,
      operator: last.operator, timestamp: last.ts,
    },
  };
}

export async function addFundTransaction(db, type, amount, description, operator, refEventId = '') {
  await db.prepare(
    'INSERT INTO fund (ts, type, amount, description, operator, ref_event_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
  ).bind(nowStr(), type, amount, description, operator, refEventId).run();
  return { balance: (await getFundBalance(db)).balance, amount, type };
}

export function getFundRows(db) {
  return all(db.prepare('SELECT * FROM fund ORDER BY id DESC'));
}

export async function deleteFundRow(db, id) {
  await db.prepare('DELETE FROM fund WHERE id = ?1').bind(id).run();
}

export async function getEventFundContribution(db, eventId) {
  const r = await db.prepare(
    "SELECT COALESCE(SUM(amount), 0) AS n FROM fund WHERE ref_event_id = ?1 AND type = '支出'",
  ).bind(eventId).first();
  return r.n;
}

// ── 活動 ──────────────────────────────────────────
export function getEvents(db, status = null) {
  return status
    ? all(db.prepare('SELECT * FROM events WHERE status = ?1 ORDER BY created_at DESC, event_id DESC').bind(status))
    : all(db.prepare('SELECT * FROM events ORDER BY created_at DESC, event_id DESC'));
}

export function getEvent(db, eventId) {
  return db.prepare('SELECT * FROM events WHERE event_id = ?1').bind(eventId).first();
}

export async function createEvent(db, name, date, createdBy) {
  const ts = nowStr();
  const base = 'EVT' + ts.replace(/\D/g, '');
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}-${i}`;
    const r = await db.prepare(
      'INSERT INTO events (event_id, event_name, event_date, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(event_id) DO NOTHING',
    ).bind(id, name, date, createdBy, ts).run();
    if (r.meta.changes) return { event_id: id, event_name: name };
  }
}

export async function updateEventStatus(db, eventId, status) {
  await db.prepare('UPDATE events SET status = ?2 WHERE event_id = ?1').bind(eventId, status).run();
}

// ── 活動費用 ──────────────────────────────────────
export function getEventExpenses(db, eventId) {
  return all(db.prepare('SELECT * FROM expenses WHERE event_id = ?1 ORDER BY id').bind(eventId));
}

export function getFamilyExpenses(db, eventId, familyUnit) {
  return all(db.prepare('SELECT * FROM expenses WHERE event_id = ?1 AND family_unit = ?2 ORDER BY id')
    .bind(eventId, familyUnit));
}

export function getAllExpenses(db) {
  return all(db.prepare('SELECT * FROM expenses ORDER BY id DESC'));
}

export async function submitExpense(db, eventId, familyUnit, submitter, itemName, amount) {
  await db.prepare(
    'INSERT INTO expenses (event_id, family_unit, submitter, item_name, amount, submitted_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
  ).bind(eventId, familyUnit, submitter, itemName, amount, nowStr()).run();
}

export async function deleteExpense(db, id) {
  await db.prepare('DELETE FROM expenses WHERE id = ?1').bind(id).run();
}

export async function markFamilySettled(db, eventId, familyUnit, settledBy) {
  const r = await db.prepare(
    'UPDATE expenses SET is_settled = 1, settled_at = ?3, settled_by = ?4 WHERE event_id = ?1 AND family_unit = ?2 AND is_settled = 0',
  ).bind(eventId, familyUnit, nowStr(), settledBy).run();
  return r.meta.changes;
}

// 以 0 元加入分攤；已在名單內回傳 false
export async function joinSplit(db, eventId, familyUnit, addedBy) {
  const r = await db.prepare(
    `INSERT INTO expenses (event_id, family_unit, submitter, item_name, amount, submitted_at)
     SELECT ?1, ?2, ?3, '加入分攤', 0, ?4
     WHERE NOT EXISTS (SELECT 1 FROM expenses WHERE event_id = ?1 AND family_unit = ?2)`,
  ).bind(eventId, familyUnit, addedBy, nowStr()).run();
  return r.meta.changes > 0;
}

// 扣除公積金補貼後，各家均分
export function splitOf(expenses, fundContribution) {
  const fam = new Map();
  for (const e of expenses) {
    if (!fam.has(e.family_unit)) fam.set(e.family_unit, { paid: 0, count: 0, settled: true });
    const f = fam.get(e.family_unit);
    f.paid += e.amount;
    f.count += 1;
    if (!e.is_settled) f.settled = false;
  }
  const count = fam.size;
  const total = [...fam.values()].reduce((s, f) => s + f.paid, 0);
  const netTotal = Math.max(0, total - fundContribution);
  const perUnit = count ? Math.round(netTotal / count) : 0;
  const families = [...fam].map(([name, f]) => ({
    family_unit: name, paid: f.paid, per_unit: perUnit, balance: f.paid - perUnit,
    is_settled: f.settled, item_count: f.count,
  }));
  return {
    total, fund_contribution: fundContribution, net_total: netTotal, per_unit: perUnit,
    families, settled_count: families.filter((f) => f.is_settled).length, total_families: count,
  };
}

export async function calculateSplit(db, eventId) {
  const [expenses, fund] = await Promise.all([
    getEventExpenses(db, eventId), getEventFundContribution(db, eventId),
  ]);
  return splitOf(expenses, fund);
}

// ── 對話狀態 ──────────────────────────────────────
const epoch = () => Math.floor(Date.now() / 1000);

export async function getState(db, userId) {
  const r = await db.prepare('SELECT state, data FROM states WHERE line_user_id = ?1 AND expires_at > ?2')
    .bind(userId, epoch()).first();
  if (!r) return null;
  try { return { state: r.state, data: JSON.parse(r.data) }; } catch { return null; }
}

export async function setState(db, userId, state, data, ttlSeconds = 300) {
  await db.prepare(
    'INSERT INTO states (line_user_id, state, data, expires_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(line_user_id) DO UPDATE SET state = ?2, data = ?3, expires_at = ?4',
  ).bind(userId, state, JSON.stringify(data), epoch() + ttlSeconds).run();
}

export async function clearState(db, userId) {
  await db.prepare('DELETE FROM states WHERE line_user_id = ?1').bind(userId).run();
}

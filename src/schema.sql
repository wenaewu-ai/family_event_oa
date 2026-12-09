-- 家族記帳 LINE OA：D1 資料表
CREATE TABLE IF NOT EXISTS members (
  line_user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  family_unit  TEXT NOT NULL DEFAULT '',
  role         TEXT NOT NULL DEFAULT '成員' CHECK (role IN ('成員', '管理員')),
  joined_at    TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS fund (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ts           TEXT NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('收入', '支出')),
  amount       INTEGER NOT NULL CHECK (amount > 0),
  description  TEXT NOT NULL DEFAULT '',
  operator     TEXT NOT NULL DEFAULT '',
  ref_event_id TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS events (
  event_id   TEXT PRIMARY KEY,
  event_name TEXT NOT NULL,
  event_date TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT '進行中' CHECK (status IN ('進行中', '已結束')),
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id     TEXT NOT NULL,
  family_unit  TEXT NOT NULL,
  submitter    TEXT NOT NULL DEFAULT '',
  item_name    TEXT NOT NULL DEFAULT '',
  amount       INTEGER NOT NULL CHECK (amount >= 0),
  receipt_url  TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL,
  is_settled   INTEGER NOT NULL DEFAULT 0,
  settled_at   TEXT NOT NULL DEFAULT '',
  settled_by   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS expenses_event ON expenses (event_id);

-- 多步驟對話的暫存狀態（expires_at 為 epoch 秒）
CREATE TABLE IF NOT EXISTS states (
  line_user_id TEXT PRIMARY KEY,
  state        TEXT NOT NULL,
  data         TEXT NOT NULL DEFAULT '{}',
  expires_at   INTEGER NOT NULL
);

-- 設定：opening_balance（公積金期初餘額）、group_id（家族群組）
CREATE TABLE IF NOT EXISTS settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

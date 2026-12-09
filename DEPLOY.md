# 部署指南

## 架構

```
LINE App  →  LINE Platform  →  Webhook (HTTPS)
                                    ↓
                     Cloudflare Worker（src/worker.js）
                     https://family.incheng.studio
                                    ↓
                     Cloudflare D1（資料庫 family_event_oa）
```

不再使用 Google Cloud Run 與 Google Sheets。原本在試算表做的事（分配家庭單位、設管理員、看報表）改在報表頁做：在 LINE 的一對一聊天室點選單的「查看報表」，機器人會回一條個人連結。

| 路徑 | 用途 |
|------|------|
| `POST /webhook` | LINE Webhook（驗證 `X-Line-Signature`） |
| `GET /health` | 健康檢查 |
| `GET /r?t=…` | 個人連結，換成登入 cookie 後導向 `/report` |
| `GET /report` | 報表頁；管理員另有成員管理、設定、匯出 |
| `/api/*` | 報表頁使用的 API |

程式在 `src/`：`bot.js`（選單、卡片按鈕、多步驟輸入）、`flex.js`（卡片）、`db.js`（資料層）、`web.js` 與 `page.js`（報表頁）、`auth.js`（個人連結與登入）、`line.js`（LINE API）。資料表結構在 `src/schema.sql`。

---

## 第一次上線

### 1. 在 GitHub 設定密鑰

Repo → Settings → Environments → 建立 `CLOUDFLARE`，加入四個 secret：

| 名稱 | 內容 |
|------|------|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token（「Edit Cloudflare Workers」範本即可） |
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE Developers → Messaging API → Channel access token（長效） |
| `LINE_CHANNEL_SECRET` | LINE Developers → Basic settings → Channel secret |
| `SETUP_CODE` | 自己訂一組不好猜的字串，只用來認領第一位管理員 |

少了任何一個，部署會失敗。

### 2. 部署

PR 合併進 `main` 後，`.github/workflows/deploy.yml` 會跑測試並部署。第一次部署時 Cloudflare 會自動建立 `family.incheng.studio` 的 DNS 紀錄與憑證。

D1 資料庫與資料表已經建好（設定在 `wrangler.jsonc`）。之後若改了 `src/schema.sql`，要自己套用：

```bash
npx wrangler d1 execute family_event_oa --remote --file src/schema.sql
```

### 3. 把 LINE 的 Webhook 指過來

LINE Developers → Messaging API → Webhook settings：

- Webhook URL：`https://family.incheng.studio/webhook`
- 按「Verify」確認成功，並開啟「Use webhook」
- 「自動回覆訊息」與「加入好友的歡迎訊息」保持關閉

改完這一步，舊的 Cloud Run 服務就不再收到訊息。

### 4. 更新圖文選單

舊選單的「查看報表」是直接開 Google Sheets，要換成新的：

```bash
export LINE_CHANNEL_ACCESS_TOKEN=你的Token
node tools/richmenu.mjs --replace
```

沒有準備圖片時會沿用目前選單的圖。要換圖就給路徑：`node tools/richmenu.mjs 新圖.png --replace`（2500x843，PNG 或 JPEG）。

### 5. 認領管理員、設定成員

1. 在與機器人的**一對一**聊天室輸入：`認領管理員 你的SETUP_CODE`（只有還沒有任何管理員時有效）。
2. 輸入「報表」或點選單的「查看報表」，開啟連結。
3. 在「成員」分頁替自己和家人填家庭單位。家人加機器人好友、或在群組裡按過任何按鈕之後，就會出現在清單裡。
4. 在「設定」分頁填公積金期初餘額與家族群組 ID。把機器人加進群組時，它會把群組 ID 說出來。

### 6. 關掉 GCP

確認新系統運作正常後，可以刪除 Cloud Run 服務 `family-line-oa` 與 Service Account，並停止共用試算表。

---

## 本機開發

```bash
node --test                      # 測試（需要 Node 22.5 以上，用 node:sqlite 模擬 D1）

# 本機跑 Worker
printf 'LINE_CHANNEL_SECRET=...\nLINE_CHANNEL_ACCESS_TOKEN=...\nSETUP_CODE=...\n' > .dev.vars
npx wrangler d1 execute family_event_oa --local --file src/schema.sql
npx wrangler dev --local
```

本機是 http，登入 cookie（`Secure`）瀏覽器不會帶，報表頁要在正式網址上看。

---

## 備份

- D1 有 Time Travel，可以還原到過去某個時間點（免費方案保留 7 天，付費方案 30 天）：`npx wrangler d1 time-travel restore family_event_oa --timestamp=...`
- 管理員可在報表頁「設定」分頁匯出四張表的 CSV。

## 費用

| 服務 | 免費額度 | 家族使用量 |
|------|---------|---------|
| Cloudflare Workers | 每天 10 萬次請求 | 遠低於免費額度 |
| Cloudflare D1 | 每天 500 萬列讀取、10 萬列寫入，5 GB | 遠低於免費額度 |
| LINE Messaging API | 每月 200 則推播（免費方案） | 收支與結清通知會用到推播，需注意次數 |

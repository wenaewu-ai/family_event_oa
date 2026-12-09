// 建立圖文選單並設為預設。執行一次即可；改了選單內容再重跑。
//
//   LINE_CHANNEL_ACCESS_TOKEN=... node tools/richmenu.mjs [圖片路徑] [--replace]
//
// 圖片：2500x843 的 PNG 或 JPEG（上三格：公積金／活動費用／我的紀錄，下一整列：查看報表）。
// 沒給圖片、目錄裡也沒有 richmenu_image.png 時，沿用目前預設選單的圖片。
// --replace：設好新選單後，刪掉其他同名的舊選單。
import { readFile } from 'node:fs/promises';

const TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;
if (!TOKEN) {
  console.error('請先設定 LINE_CHANNEL_ACCESS_TOKEN 環境變數');
  process.exit(1);
}
const args = process.argv.slice(2);
const replace = args.includes('--replace');
const imagePath = args.find((a) => !a.startsWith('--'));
const NAME = '家族服務主選單';
const auth = { authorization: 'Bearer ' + TOKEN };

async function call(method, url, body, headers = {}) {
  const r = await fetch(url, { method, headers: { ...auth, ...headers }, body });
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${await r.text()}`);
  return r;
}
const api = (method, path, json) =>
  call(method, 'https://api.line.me' + path, json && JSON.stringify(json), json ? { 'content-type': 'application/json' } : {});

const menu = {
  size: { width: 2500, height: 843 },
  selected: true,
  name: NAME,
  chatBarText: '📋 家族服務選單',
  areas: [
    { bounds: { x: 0, y: 0, width: 833, height: 422 }, action: { type: 'postback', data: 'action=view_fund', displayText: '💰 公積金' } },
    { bounds: { x: 833, y: 0, width: 834, height: 422 }, action: { type: 'postback', data: 'action=list_events', displayText: '📋 活動費用' } },
    { bounds: { x: 1667, y: 0, width: 833, height: 422 }, action: { type: 'postback', data: 'action=my_records', displayText: '👤 我的紀錄' } },
    { bounds: { x: 0, y: 422, width: 2500, height: 421 }, action: { type: 'postback', data: 'action=open_report', displayText: '📊 查看報表' } },
  ],
};

// 1. 圖片：指定的檔案 → richmenu_image.png → 目前預設選單的圖
let image, type;
try {
  const path = imagePath || 'richmenu_image.png';
  image = await readFile(path);
  type = image[0] === 0xff ? 'image/jpeg' : 'image/png';
  console.log(`使用圖片 ${path}`);
} catch (e) {
  if (imagePath) throw e;
  const cur = await fetch('https://api.line.me/v2/bot/user/all/richmenu', { headers: auth });
  if (!cur.ok) {
    console.error('找不到 richmenu_image.png，目前也沒有預設選單可以沿用圖片。請準備 2500x843 的圖片。');
    process.exit(1);
  }
  const { richMenuId } = await cur.json();
  const r = await call('GET', `https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`);
  image = Buffer.from(await r.arrayBuffer());
  type = r.headers.get('content-type') || 'image/png';
  console.log(`沿用目前選單 ${richMenuId} 的圖片`);
}

// 2. 建立、上傳圖片、設為預設
const { richMenuId } = await (await api('POST', '/v2/bot/richmenu', menu)).json();
console.log(`已建立選單 ${richMenuId}`);
await call('POST', `https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, image, { 'content-type': type });
await api('POST', `/v2/bot/user/all/richmenu/${richMenuId}`);
console.log('已上傳圖片並設為預設選單');

// 3. 清掉舊的
if (replace) {
  const { richmenus } = await (await api('GET', '/v2/bot/richmenu/list')).json();
  for (const m of richmenus) {
    if (m.richMenuId !== richMenuId && m.name === NAME) {
      await api('DELETE', `/v2/bot/richmenu/${m.richMenuId}`);
      console.log(`已刪除舊選單 ${m.richMenuId}`);
    }
  }
}

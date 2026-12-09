// 報表／管理頁。整頁是一個字串，裡面的腳本不能用反引號或 dollar-brace。
export default String.raw`<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>家族記帳</title>
<style>
:root{--bg:#f6f4f0;--card:#fffdf9;--ink:#26221c;--mute:#6f675b;--line:#e2dcd1;--navy:#1e3a5f;--green:#1e7a45;--red:#b23a22;--amber:#a85f12}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 system-ui,-apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;-webkit-text-size-adjust:100%}
header{background:var(--navy);color:#fff;padding:14px 16px 0}
header h1{font-size:17px;margin:0;font-weight:600}
header p{margin:2px 0 10px;font-size:13px;opacity:.8}
nav{display:flex;gap:2px;overflow-x:auto}
nav button{flex:none;border:0;background:transparent;color:#fff;opacity:.7;font:inherit;padding:9px 14px;border-radius:8px 8px 0 0;cursor:pointer}
nav button[aria-selected=true]{background:var(--bg);color:var(--navy);opacity:1;font-weight:600}
main{max-width:760px;margin:0 auto;padding:16px 12px 48px}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:12px}
h2{font-size:15px;margin:0 0 10px}
h3{font-size:14px;margin:0}
.big{font-size:32px;font-weight:700;color:var(--navy);font-variant-numeric:tabular-nums;line-height:1.2}
.mute{color:var(--mute);font-size:13px}
.row{display:flex;gap:10px;align-items:baseline;padding:8px 0;border-top:1px solid var(--line)}
.row:first-of-type{border-top:0}
.row .grow{flex:1;min-width:0;overflow-wrap:anywhere}
.num{font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:600}
.pos{color:var(--green)}.neg{color:var(--red)}
.tag{display:inline-block;font-size:12px;padding:1px 8px;border-radius:99px;background:#ece7dd;color:var(--mute);white-space:nowrap}
.tag.ok{background:#dff1e5;color:var(--green)}.tag.wait{background:#fbe9d2;color:var(--amber)}.tag.adm{background:#dde7f3;color:var(--navy)}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0}
.kpis div{background:var(--bg);border-radius:8px;padding:8px 10px}
.kpis b{display:block;font-size:17px;font-variant-numeric:tabular-nums}
details summary{cursor:pointer;color:var(--navy);font-size:13px;padding:6px 0}
button.act,a.act{font:inherit;font-size:13px;border:1px solid var(--line);background:#fff;color:var(--navy);border-radius:7px;padding:6px 12px;cursor:pointer;text-decoration:none;display:inline-block}
button.primary{background:var(--navy);color:#fff;border-color:var(--navy)}
button.danger{color:var(--red)}
button.x{border:0;background:none;color:var(--red);font-size:13px;cursor:pointer;padding:0 0 0 6px}
label{display:block;font-size:13px;color:var(--mute);margin-top:8px}
input,select{font:inherit;width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:7px;background:#fff;color:var(--ink)}
.form2{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}
.btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.id{font:12px ui-monospace,Menlo,Consolas,monospace;color:var(--mute);overflow-wrap:anywhere}
#toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:var(--ink);color:#fff;padding:9px 16px;border-radius:8px;font-size:14px;display:none;max-width:90vw}
.empty{color:var(--mute);text-align:center;padding:18px 0}
</style>
</head>
<body>
<header><h1>家族記帳</h1><p id="who">載入中…</p><nav id="nav"></nav></header>
<main id="main"></main>
<div id="toast" role="status"></div>
<script>
'use strict';
var D = null, tab = 'events';
var $ = function (id) { return document.getElementById(id); };
function h(tag, attrs) {
  var el = document.createElement(tag), i, k;
  for (k in (attrs || {})) {
    if (k === 'on') { for (var ev in attrs.on) el.addEventListener(ev, attrs.on[ev]); }
    else if (k === 'value') el.value = attrs[k];
    else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]);
  }
  for (i = 2; i < arguments.length; i++) {
    var c = arguments[i];
    if (c == null || c === false) continue;
    if (Array.isArray(c)) c.forEach(function (x) { if (x != null && x !== false) el.append(x); });
    else el.append(c);
  }
  return el;
}
function money(n) { return '$' + Number(n || 0).toLocaleString('en-US'); }
function signed(n) { return (n > 0 ? '+' : n < 0 ? '-' : '') + money(Math.abs(n)); }
function toast(t) { var el = $('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { el.style.display = 'none'; }, 2600); }

function api(path, body) {
  return fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined)
    .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || '發生錯誤'); return j; }); });
}
function post(path, body, okText) {
  return api(path, body).then(function (d) { D = d; render(); toast(okText || '已儲存'); }).catch(function (e) { toast(e.message); });
}

var TABS = [['events', '活動'], ['fund', '公積金'], ['members', '成員'], ['settings', '設定', true]];
function render() {
  $('who').textContent = D.me.name + (D.me.family ? '（' + D.me.family + '）' : '') + (D.me.admin ? '・管理員' : '');
  $('nav').replaceChildren.apply($('nav'), TABS.filter(function (t) { return !t[2] || D.me.admin; }).map(function (t) {
    return h('button', { 'aria-selected': String(tab === t[0]), on: { click: function () { tab = t[0]; render(); } } }, t[1]);
  }));
  $('main').replaceChildren.apply($('main'), VIEWS[tab]());
}

var VIEWS = {
  events: function () {
    if (!D.events.length) return [h('section', null, h('p', { class: 'empty' }, '還沒有任何活動。管理員可以在 LINE 的「活動費用」建立。'))];
    return D.events.map(function (e) {
      var s = e.split, open = e.status === '進行中';
      return h('section', null,
        h('div', { class: 'row' },
          h('div', { class: 'grow' }, h('h3', null, e.event_name), h('div', { class: 'mute' }, e.event_date + '・' + e.event_id)),
          h('span', { class: 'tag ' + (open ? 'wait' : 'ok') }, e.status)),
        h('div', { class: 'kpis' },
          h('div', null, h('span', { class: 'mute' }, '總費用'), h('b', null, money(s.total))),
          h('div', null, h('span', { class: 'mute' }, '公積金補貼'), h('b', null, money(s.fund_contribution))),
          h('div', null, h('span', { class: 'mute' }, '每戶分攤'), h('b', null, money(s.per_unit)))),
        s.families.length ? s.families.map(function (f) {
          return h('div', { class: 'row' },
            h('div', { class: 'grow' }, f.family_unit + ' ', h('span', { class: 'tag ' + (f.is_settled ? 'ok' : 'wait') }, f.is_settled ? '已結清' : '未結清')),
            h('span', { class: 'num' }, '已付 ' + money(f.paid)),
            h('span', { class: 'num ' + (f.balance > 0 ? 'pos' : f.balance < 0 ? 'neg' : '') }, signed(f.balance)));
        }) : h('p', { class: 'empty' }, '尚未有家庭提交費用'),
        s.families.length ? h('p', { class: 'mute' }, '差額：正數可退回、負數應補繳。') : null,
        e.expenses.length ? h('details', null, h('summary', null, '提交明細（' + e.expenses.length + ' 筆）'),
          e.expenses.map(function (x) {
            return h('div', { class: 'row' },
              h('div', { class: 'grow' }, x.item_name, h('div', { class: 'mute' }, x.family_unit + '・' + x.submitter + '・' + x.submitted_at)),
              h('span', { class: 'num' }, money(x.amount)),
              D.me.admin ? h('button', { class: 'x', title: '刪除這筆', on: { click: function () {
                if (confirm('刪除「' + x.item_name + ' ' + money(x.amount) + '」？此動作無法復原。')) post('/api/expense/delete', { id: x.id }, '已刪除');
              } } }, '刪除') : null);
          })) : null);
    });
  },

  fund: function () {
    return [
      h('section', null, h('div', { class: 'mute' }, '目前餘額'), h('div', { class: 'big' }, money(D.balance))),
      h('section', null, h('h2', null, '收支明細'),
        D.fund.length ? D.fund.map(function (r) {
          var out = r.type === '支出';
          return h('div', { class: 'row' },
            h('div', { class: 'grow' }, r.description, h('div', { class: 'mute' }, r.ts + '・' + r.operator + (r.ref_event_id ? '・' + r.ref_event_id : ''))),
            h('span', { class: 'num ' + (out ? 'neg' : 'pos') }, (out ? '-' : '+') + money(r.amount)),
            D.me.admin ? h('button', { class: 'x', on: { click: function () {
              if (confirm('刪除「' + r.description + ' ' + money(r.amount) + '」？餘額會跟著改變，此動作無法復原。')) post('/api/fund/delete', { id: r.id }, '已刪除');
            } } }, '刪除') : null);
        }) : h('p', { class: 'empty' }, '還沒有收支紀錄。')),
    ];
  },

  members: function () {
    var fams = {};
    D.members.forEach(function (m) { if (m.family_unit) fams[m.family_unit] = 1; });
    if (!D.me.admin) {
      return [h('section', null, h('h2', null, '成員'), D.members.map(function (m) {
        return h('div', { class: 'row' }, h('div', { class: 'grow' }, m.display_name), h('span', { class: 'mute' }, m.family_unit),
          m.role === '管理員' ? h('span', { class: 'tag adm' }, '管理員') : null);
      }))];
    }
    var pending = D.members.filter(function (m) { return !m.family_unit; }).length;
    return [
      h('datalist', { id: 'fams' }, Object.keys(fams).map(function (f) { return h('option', { value: f }); })),
      pending ? h('section', null, h('b', null, pending + ' 位成員還沒分配家庭'), h('div', { class: 'mute' }, '設定家庭單位後，對方才能在 LINE 使用功能。')) : null,
    ].concat(D.members.map(function (m) {
      var name = h('input', { value: m.display_name, maxlength: 40 });
      var fam = h('input', { value: m.family_unit, maxlength: 20, list: 'fams', placeholder: '例如：大伯家' });
      var role = h('select', null, h('option', null, '成員'), h('option', null, '管理員'));
      role.value = m.role;
      var note = h('input', { value: m.note === '待分配家庭' ? '' : m.note, maxlength: 100 });
      return h('section', null,
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', null, m.display_name), h('div', { class: 'id' }, m.line_user_id)),
          m.family_unit ? h('span', { class: 'tag' }, m.family_unit) : h('span', { class: 'tag wait' }, '待分配'),
          m.role === '管理員' ? h('span', { class: 'tag adm' }, '管理員') : null),
        h('details', { open: m.family_unit ? null : '' }, h('summary', null, '編輯'),
          h('div', { class: 'form2' },
            h('label', null, '名稱', name), h('label', null, '家庭單位', fam),
            h('label', null, '身分', role), h('label', null, '備註', note)),
          h('div', { class: 'btns' },
            h('button', { class: 'act primary', on: { click: function () {
              post('/api/member', { id: m.line_user_id, display_name: name.value, family_unit: fam.value, role: role.value, note: note.value });
            } } }, '儲存'),
            m.line_user_id === D.me.id ? null : h('button', { class: 'act danger', on: { click: function () {
              if (confirm('把「' + m.display_name + '」從成員清單移除？已提交的費用紀錄會保留。')) post('/api/member/delete', { id: m.line_user_id }, '已移除');
            } } }, '移除'))));
    }));
  },

  settings: function () {
    var opening = h('input', { value: D.settings.opening_balance, inputmode: 'numeric' });
    var group = h('input', { value: D.settings.group_id, placeholder: 'C 開頭的群組 ID', autocapitalize: 'off', spellcheck: 'false' });
    return [
      h('section', null, h('h2', null, '設定'),
        h('label', null, '公積金期初餘額（開始用這套系統之前就有的金額）', opening),
        h('label', null, '家族群組 ID（收支與結清會通知到這個群組；把機器人加進群組時它會說出 ID）', group),
        h('div', { class: 'btns' }, h('button', { class: 'act primary', on: { click: function () {
          post('/api/settings', { opening_balance: Number(opening.value), group_id: group.value.trim() });
        } } }, '儲存'))),
      h('section', null, h('h2', null, '匯出 CSV'), h('p', { class: 'mute' }, '可用 Excel 或 Google 試算表開啟，也當作備份。'),
        h('div', { class: 'btns' }, [['members', '成員'], ['fund', '公積金'], ['events', '活動'], ['expenses', '費用明細']].map(function (t) {
          return h('a', { class: 'act', href: '/api/export/' + t[0] + '.csv' }, t[1]);
        }))),
    ];
  },
};

api('/api/data').then(function (d) { D = d; render(); }).catch(function (e) {
  $('who').textContent = '';
  $('main').replaceChildren(h('section', null, h('p', { class: 'empty' }, e.message)));
});
</script>
</body>
</html>`;

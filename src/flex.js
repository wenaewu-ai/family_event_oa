// Flex Message 卡片（原本的 utils/flex_builder.py）

export const money = (n) => '$' + Number(n || 0).toLocaleString('en-US');
const pb = (label, data) => ({ type: 'postback', label, data });
const msg = (altText, contents) => ({ type: 'flex', altText, contents });

const row = (label, value) => ({
  type: 'box', layout: 'horizontal',
  contents: [
    { type: 'text', text: label, color: '#888888', size: 'sm', flex: 2 },
    { type: 'text', text: String(value) || '—', color: '#333333', size: 'sm', weight: 'bold', flex: 3, align: 'end', wrap: true },
  ],
});

const summaryBox = (label, value, bg, color) => ({
  type: 'box', layout: 'vertical', backgroundColor: bg, cornerRadius: '8px', paddingAll: '10px', flex: 1,
  contents: [
    { type: 'text', text: label, color: '#888888', size: 'xs' },
    { type: 'text', text: value, color, size: 'xl', weight: 'bold' },
  ],
});

// ── 公積金餘額 ────────────────────────────────────
export function fundBalanceCard(balance, lastOp) {
  let lastOpBoxes = [];
  if (lastOp) {
    const out = lastOp.type === '支出';
    const color = out ? '#CC4400' : '#1E8449';
    lastOpBoxes = [
      { type: 'separator' },
      { type: 'text', text: '最近異動', color: '#888888', size: 'xs', weight: 'bold' },
      {
        type: 'box', layout: 'horizontal',
        contents: [
          { type: 'text', flex: 4, size: 'sm', color, text: `${out ? '➖' : '➕'} ${lastOp.description}` },
          { type: 'text', flex: 2, size: 'sm', color, weight: 'bold', align: 'end', text: (out ? '-' : '+') + money(lastOp.amount) },
        ],
      },
      {
        type: 'box', layout: 'horizontal',
        contents: [
          { type: 'text', flex: 4, size: 'xs', color: '#AAAAAA', text: `  操作人：${lastOp.operator}` },
          { type: 'text', flex: 2, size: 'xs', color: '#AAAAAA', align: 'end', text: String(lastOp.timestamp || '').slice(0, 10) || ' ' },
        ],
      },
    ];
  }
  return msg('💰 家族公積金餘額', {
    type: 'bubble', size: 'kilo',
    header: {
      type: 'box', layout: 'vertical', backgroundColor: '#1E3A5F', paddingAll: '16px',
      contents: [{ type: 'text', text: '💰 家族公積金', color: '#FFFFFF', size: 'xl', weight: 'bold' }],
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'md', paddingAll: '16px',
      contents: [
        {
          type: 'box', layout: 'vertical', backgroundColor: '#F0F7FF', cornerRadius: '8px', paddingAll: '12px',
          contents: [
            { type: 'text', text: '目前餘額', color: '#666666', size: 'sm' },
            { type: 'text', text: money(balance), color: '#1E3A5F', size: '3xl', weight: 'bold', margin: 'xs' },
          ],
        },
        ...lastOpBoxes,
      ],
    },
    footer: {
      type: 'box', layout: 'horizontal', spacing: 'sm', paddingAll: '12px',
      contents: [
        { type: 'button', style: 'secondary', height: 'sm', flex: 1, action: pb('📋 查看明細', 'action=view_fund_detail') },
        { type: 'button', style: 'primary', height: 'sm', flex: 1, color: '#1E3A5F', action: pb('➕ 新增收支', 'action=add_fund') },
      ],
    },
  });
}

// ── 活動列表 ──────────────────────────────────────
export function eventListCarousel(events) {
  const COLORS = ['#7B3F00', '#1A5276', '#196F3D', '#6C3483', '#1A374D'];
  const bubbles = events.slice(0, 9).map((ev, i) => {
    const color = COLORS[i % COLORS.length];
    return {
      type: 'bubble', size: 'kilo',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: color, paddingAll: '14px',
        contents: [
          { type: 'text', text: ev.event_name, color: '#FFFFFF', size: 'lg', weight: 'bold' },
          { type: 'text', size: 'xs', margin: 'xs', color: '#DDDDDD', text: `${ev.event_date}　${ev.status}` },
        ],
      },
      body: {
        type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '12px',
        contents: [
          row('總費用', money(ev.total_amount)),
          row('每戶分攤', money(ev.amount_per_unit)),
          row('結清進度', ev.total_families ? `${ev.settled_count}/${ev.total_families} 戶 ✅` : '—'),
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', paddingAll: '10px',
        contents: [{
          type: 'button', style: 'primary', height: 'sm', color,
          action: pb('查看詳情 ▶', `action=view_event&event_id=${ev.event_id}`),
        }],
      },
    };
  });
  bubbles.push(newEventBubble());
  return msg('📋 活動費用清單', { type: 'carousel', contents: bubbles });
}

function newEventBubble() {
  return {
    type: 'bubble', size: 'kilo',
    body: {
      type: 'box', layout: 'vertical', justifyContent: 'center', alignItems: 'center', paddingAll: '32px',
      contents: [
        { type: 'text', text: '＋', size: '5xl', color: '#CCCCCC', align: 'center' },
        { type: 'text', text: '新增活動', size: 'md', color: '#888888', align: 'center', margin: 'sm' },
      ],
    },
    footer: {
      type: 'box', layout: 'vertical', paddingAll: '10px',
      contents: [{ type: 'button', style: 'secondary', height: 'sm', action: pb('＋ 建立新活動', 'action=create_event') }],
    },
  };
}

// ── 活動詳情 ──────────────────────────────────────
export function eventDetailCard(event, split, { admin = false, familyUnit = '' } = {}) {
  const active = event.status === '進行中';
  const inSplit = new Set(split.families.map((f) => f.family_unit));
  const id = event.event_id;

  const familyRows = split.families.map((f) => {
    const [bg, icon, textColor] = f.is_settled ? ['#D5F5E3', '✅', '#1E8449'] : ['#FDEBD0', '⏳', '#CA6F1E'];
    const b = f.balance;
    const [balanceText, balanceColor] =
      b > 0 ? ['+' + money(b), '#1E8449'] : b < 0 ? ['-' + money(-b), '#C0392B'] : ['$0', '#888888'];
    return {
      type: 'box', layout: 'horizontal', backgroundColor: bg, cornerRadius: '6px', paddingAll: '8px',
      contents: [
        { type: 'text', flex: 3, size: 'sm', color: textColor, weight: 'bold', text: `${icon} ${f.family_unit}` },
        { type: 'text', flex: 2, size: 'sm', color: '#444444', align: 'end', text: money(f.paid) },
        { type: 'text', flex: 2, size: 'sm', color: balanceColor, align: 'end', weight: 'bold', text: balanceText },
      ],
    };
  });
  if (!familyRows.length) {
    familyRows.push({ type: 'text', text: '尚未有家庭提交費用', color: '#AAAAAA', size: 'sm', align: 'center' });
  }

  const pct = split.total_families ? Math.floor((split.settled_count / split.total_families) * 100) : 0;
  const btn = (label, action, extra = {}) =>
    ({ type: 'button', style: 'secondary', height: 'sm', action: pb(label, `action=${action}&event_id=${id}`), ...extra });

  return msg(`🏮 ${event.event_name} 費用明細`, {
    type: 'bubble', size: 'mega',
    header: {
      type: 'box', layout: 'vertical', backgroundColor: '#7B3F00', paddingAll: '16px',
      contents: [
        { type: 'text', text: `🏮 ${event.event_name}`, color: '#FFFFFF', size: 'xl', weight: 'bold' },
        { type: 'text', size: 'xs', margin: 'sm', color: '#F5CBA7', text: `日期：${event.event_date}　狀態：${event.status}` },
      ],
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'md', paddingAll: '14px',
      contents: [
        {
          type: 'box', layout: 'horizontal', spacing: 'md',
          contents: [
            summaryBox('總費用', money(split.total), '#FFF3CD', '#7B3F00'),
            summaryBox('每戶分攤', money(split.per_unit), '#EAF4FB', '#1A5276'),
          ],
        },
        ...(split.fund_contribution > 0 ? [{
          type: 'box', layout: 'horizontal', backgroundColor: '#D5F5E3', cornerRadius: '6px', paddingAll: '8px',
          contents: [
            { type: 'text', text: '💰 公積金補貼', size: 'sm', color: '#1E8449', flex: 3 },
            { type: 'text', text: '-' + money(split.fund_contribution), size: 'sm', color: '#1E8449', flex: 2, align: 'end', weight: 'bold' },
          ],
        }] : []),
        { type: 'separator' },
        { type: 'text', text: '各家結清狀況', weight: 'bold', size: 'sm', color: '#444444' },
        { type: 'box', layout: 'vertical', spacing: 'sm', contents: familyRows },
        {
          type: 'box', layout: 'horizontal', backgroundColor: '#F4F6F7', cornerRadius: '6px', paddingAll: '8px', margin: 'sm',
          contents: [
            { type: 'text', text: `已結清 ${split.settled_count} 戶 / 共 ${split.total_families} 戶`, size: 'xs', color: '#666666', flex: 3 },
            { type: 'text', text: `進度 ${pct}%`, size: 'xs', color: '#1A5276', flex: 2, align: 'end', weight: 'bold' },
          ],
        },
      ],
    },
    footer: {
      type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '12px',
      contents: [
        ...(active ? [btn('📤 提交費用', 'submit_expense', { style: 'primary', color: '#7B3F00' })] : []),
        ...(active && familyUnit && !inSplit.has(familyUnit) ? [btn('🙋 加入分攤', 'join_split')] : []),
        btn('📋 查看提交明細', 'view_expenses'),
        ...(admin ? [
          {
            type: 'box', layout: 'horizontal', spacing: 'sm',
            contents: [btn('✅ 標記結清', 'mark_settled', { flex: 1 }), btn('💰 公積金補貼', 'fund_event_subsidy', { flex: 1 })],
          },
          btn(active ? '🔒 關閉活動' : '🔓 重新開啟', 'toggle_event_status'),
        ] : []),
      ],
    },
  });
}

// ── 我家的費用紀錄 ────────────────────────────────
export function myExpensesCard(eventName, eventId, familyUnit, expenses) {
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const allSettled = expenses.length > 0 && expenses.every((e) => e.is_settled);
  const itemRows = expenses.map((e) => ({
    type: 'box', layout: 'horizontal', backgroundColor: '#F8F9FA', cornerRadius: '6px', paddingAll: '8px',
    contents: [
      { type: 'text', text: e.submitter || '—', size: 'xs', color: '#888888', flex: 2 },
      { type: 'text', text: e.item_name || '—', size: 'sm', color: '#333333', flex: 3, wrap: true },
      { type: 'text', text: money(e.amount), size: 'sm', color: '#333333', flex: 2, align: 'end', weight: 'bold' },
    ],
  }));
  return msg(`👤 ${familyUnit} 費用紀錄`, {
    type: 'bubble', size: 'kilo',
    header: {
      type: 'box', layout: 'vertical', backgroundColor: '#2E4057', paddingAll: '14px',
      contents: [
        { type: 'text', text: `👤 ${familyUnit}　費用紀錄`, color: '#FFFFFF', size: 'lg', weight: 'bold' },
        { type: 'text', size: 'xs', margin: 'xs', color: '#B0BEC5', text: `活動：${eventName}` },
      ],
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px',
      contents: [
        { type: 'text', text: `${familyUnit}　本次已提交`, weight: 'bold', size: 'sm', color: '#444444' },
        itemRows.length
          ? { type: 'box', layout: 'vertical', spacing: 'xs', contents: itemRows }
          : { type: 'text', text: '尚未提交任何費用', color: '#AAAAAA', size: 'sm', align: 'center' },
        { type: 'separator' },
        {
          type: 'box', layout: 'horizontal',
          contents: [
            { type: 'text', text: '合計', size: 'sm', color: '#555555', flex: 3, weight: 'bold' },
            { type: 'text', text: money(total), size: 'md', color: '#1E3A5F', flex: 2, align: 'end', weight: 'bold' },
          ],
        },
        {
          type: 'box', layout: 'horizontal', backgroundColor: allSettled ? '#D5F5E3' : '#FDEBD0',
          cornerRadius: '6px', paddingAll: '8px', margin: 'sm',
          contents: [
            { type: 'text', text: '結清狀態', size: 'sm', color: '#555555', flex: 2 },
            {
              type: 'text', text: allSettled ? '✅ 已結清' : '⏳ 未結清', size: 'sm',
              color: allSettled ? '#1E8449' : '#CA6F1E', flex: 3, align: 'end', weight: 'bold',
            },
          ],
        },
      ],
    },
    footer: {
      type: 'box', layout: 'vertical', paddingAll: '10px',
      contents: [{
        type: 'button', style: 'secondary', height: 'sm',
        action: pb('➕ 再新增一筆費用', `action=submit_expense&event_id=${eventId}`),
      }],
    },
  });
}

// ── 活動的全部提交明細 ────────────────────────────
export function eventAllExpensesCard(event, expenses) {
  const real = expenses.filter((e) => e.amount > 0);
  const total = real.reduce((s, e) => s + e.amount, 0);
  const itemRows = real.map((e) => ({
    type: 'box', layout: 'horizontal', backgroundColor: '#F8F9FA', cornerRadius: '6px', paddingAll: '8px',
    contents: [
      { type: 'text', text: e.family_unit, size: 'xs', color: '#888888', flex: 2 },
      { type: 'text', text: e.item_name || '—', size: 'sm', color: '#333333', flex: 4, wrap: true },
      { type: 'text', text: money(e.amount), size: 'sm', color: '#333333', flex: 2, align: 'end', weight: 'bold' },
    ],
  }));
  return msg(`📋 ${event.event_name} 提交明細`, {
    type: 'bubble', size: 'mega',
    header: {
      type: 'box', layout: 'vertical', backgroundColor: '#2E4057', paddingAll: '14px',
      contents: [
        { type: 'text', text: `📋 ${event.event_name}　提交明細`, color: '#FFFFFF', size: 'lg', weight: 'bold' },
        { type: 'text', size: 'xs', margin: 'xs', color: '#B0BEC5', text: `共 ${real.length} 筆　日期：${event.event_date}` },
      ],
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'xs', paddingAll: '14px',
      contents: [
        ...(itemRows.length ? itemRows : [{ type: 'text', text: '尚未提交任何費用', color: '#AAAAAA', size: 'sm', align: 'center' }]),
        { type: 'separator', margin: 'md' },
        {
          type: 'box', layout: 'horizontal', margin: 'md',
          contents: [
            { type: 'text', text: '合計', size: 'sm', color: '#555555', flex: 3, weight: 'bold' },
            { type: 'text', text: money(total), size: 'md', color: '#1E3A5F', flex: 2, align: 'end', weight: 'bold' },
          ],
        },
      ],
    },
  });
}

// ── 群組推播 ──────────────────────────────────────
export function fundPushNotification(type, amount, description, operator, newBalance) {
  const out = type === '支出';
  return msg('📢 家族公積金異動通知', {
    type: 'bubble', size: 'kilo',
    header: {
      type: 'box', layout: 'horizontal', backgroundColor: out ? '#CC4400' : '#1E8449', paddingAll: '12px',
      contents: [{ type: 'text', text: '📢 公積金異動通知', color: '#FFFFFF', size: 'md', weight: 'bold' }],
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px',
      contents: [
        row('類型', out ? '➖ 支出' : '➕ 收入'),
        row('金額', money(amount)),
        row('說明', description),
        row('操作人', operator),
        { type: 'separator' },
        {
          type: 'box', layout: 'horizontal', backgroundColor: '#EAF4FB', cornerRadius: '6px', paddingAll: '10px',
          contents: [
            { type: 'text', text: '目前餘額', color: '#1A5276', size: 'sm', flex: 2, weight: 'bold' },
            { type: 'text', text: money(newBalance), color: '#1A5276', size: 'lg', flex: 3, align: 'end', weight: 'bold' },
          ],
        },
      ],
    },
  });
}

export function settledPushNotification(eventName, familyUnit, settledBy) {
  return msg(`✅ ${familyUnit} 費用結清通知`, {
    type: 'bubble', size: 'kilo',
    header: {
      type: 'box', layout: 'horizontal', backgroundColor: '#1E8449', paddingAll: '12px',
      contents: [{ type: 'text', text: '✅ 費用結清通知', color: '#FFFFFF', size: 'md', weight: 'bold' }],
    },
    body: {
      type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: '14px',
      contents: [
        row('活動', eventName),
        row('家庭', familyUnit),
        row('確認人', settledBy),
        { type: 'separator' },
        {
          type: 'box', layout: 'horizontal', backgroundColor: '#D5F5E3', cornerRadius: '6px', paddingAll: '10px',
          contents: [{ type: 'text', text: `✅ ${familyUnit} 已完成結清`, color: '#1E8449', size: 'sm', weight: 'bold', align: 'center' }],
        },
      ],
    },
  });
}

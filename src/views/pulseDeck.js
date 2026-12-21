import { icon } from '../icons.js';
import {
  buildIndex,
  escapeHtml,
  filterLedgerByScope,
  MOVEMENT_META,
  parseNum,
  splitProjectTokens
} from '../model.js';

const DAY_MS = 86400000;

function parseDay(str) {
  const s = String(str || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s) : NaN;
}

export function renderPulseDeck(data, state) {
  const scope = state.scope || 'ALL';
  const groupFilter = state.filters.pulseGroup || 'all';
  const winFilter = state.filters.pulseWindow || '30d';
  const collapsed = Boolean(state.filters.pulseCollapsed);
  const { itemsById, shipmentsById } = buildIndex(data);

  const allScopedRows = filterLedgerByScope(data, scope);
  const allTimestamps = allScopedRows.map(r => parseDay(r.Txn_Date)).filter(Number.isFinite);
  const anchorMaxMs = allTimestamps.length ? Math.max(...allTimestamps) : Date.now();
  const cutoffMs = winFilter === '14d'
    ? anchorMaxMs - 14 * DAY_MS
    : (winFilter === '30d' ? anchorMaxMs - 30 * DAY_MS : -Infinity);

  const rawRows = allScopedRows.filter(r => {
    const ms = parseDay(r.Txn_Date);
    if (!Number.isFinite(ms) || ms < cutoffMs) return false;
    const meta = MOVEMENT_META[r.Movement_Type];
    if (groupFilter === 'all') return true;
    return meta?.group === groupFilter;
  });

  const events = [];
  const seenBatch = new Set();
  for (const r of rawRows) {
    const ms = parseDay(r.Txn_Date);
    if (r.Assembly_Batch_ID) {
      if (seenBatch.has(r.Assembly_Batch_ID)) continue;
      seenBatch.add(r.Assembly_Batch_ID);
      const batchRows = (data.Inventory_Ledger || []).filter(x => x.Assembly_Batch_ID === r.Assembly_Batch_ID);
      const prod = batchRows.find(x => parseNum(x.Qty_Delta) > 0) || r;
      const it = itemsById[prod.Item_ID];
      const lane = splitProjectTokens(it?.Project_Code)[0] || 'Common';
      events.push({
        ms,
        date: r.Txn_Date,
        lane,
        group: 'assy',
        inspectKind: 'assembly',
        inspectId: r.Assembly_Batch_ID,
        title: `[组装完工] ${r.Txn_Date} · ${it?.Item_Name || prod.Item_ID} (+${parseNum(prod.Qty_Delta)}) · 批次 ${r.Assembly_Batch_ID}`
      });
      continue;
    }
    const it = itemsById[r.Item_ID];
    const meta = MOVEMENT_META[r.Movement_Type] || { short: r.Movement_Type, group: 'in' };
    const lane = splitProjectTokens(it?.Project_Code)[0] || 'Common';
    const delta = parseNum(r.Qty_Delta);
    const shp = r.Shipment_ID ? shipmentsById[r.Shipment_ID] : null;
    events.push({
      ms,
      date: r.Txn_Date,
      lane,
      group: meta.group,
      inspectKind: r.Shipment_ID ? 'shipment' : (r.Ref_Order_ID ? 'order' : 'item'),
      inspectId: r.Shipment_ID || r.Ref_Order_ID || r.Item_ID,
      title: `[${meta.short}] ${r.Txn_Date} · ${it?.Item_Name || r.Item_ID} (${delta > 0 ? '+' + delta : delta})${shp?.Tracking_No ? ' · ' + shp.Tracking_No : ''}`
    });
  }

  events.sort((a, b) => a.ms - b.ms);

  const winButtons = [
    ['14d', '近14天'],
    ['30d', '近30天'],
    ['all', '全部']
  ].map(([k, label]) =>
    `<button type="button" data-pulse-win="${k}" aria-pressed="${winFilter === k}">${label}</button>`
  ).join('');

  const filterButtons = [
    ['all', '全部'],
    ['in', '来料/退回'],
    ['assy', '组装'],
    ['out', '发货'],
    ['move', '调拨']
  ].map(([k, label]) =>
    `<button type="button" data-pulse-group="${k}" aria-pressed="${groupFilter === k}">${label}</button>`
  ).join('');

  if (collapsed) {
    return `
      <section class="panel pulse-deck is-collapsed">
        <header class="panel-head">
          <div class="panel-title-wrap">
            <span class="section-chip">PULSE-DECK</span>
            <h2>物料流转趋势</h2>
            <span class="mono muted" style="font-size:11.5px;">(${winFilter === '14d' ? '近14天' : winFilter === '30d' ? '近30天' : '全周期'} · ${events.length} 条记录)</span>
          </div>
          <div class="panel-controls">
            <button type="button" class="sm" id="btn-toggle-pulse" aria-expanded="false">展开脉搏图 ${icon('chevronDown')}</button>
          </div>
        </header>
      </section>
    `;
  }

  if (!events.length) {
    return `
      <section class="panel pulse-deck">
        <header class="panel-head">
          <div class="panel-title-wrap">
            <span class="section-chip">PULSE-DECK</span>
            <h2>物料流转趋势</h2>
            <div class="filter-group" role="group" aria-label="时间范围">
              <span class="filter-group-label">时间</span>
              <div class="pill-bar">${winButtons}</div>
            </div>
          </div>
          <div class="panel-controls">
            <div class="filter-group" data-accent="secondary" role="group" aria-label="脉搏类型筛选">
              <span class="filter-group-label">事件</span>
              <div class="pill-bar">${filterButtons}</div>
            </div>
            <button type="button" class="ghost-btn sm" id="btn-toggle-pulse" aria-expanded="true">收起 ${icon('chevronUp')}</button>
          </div>
        </header>
        <div class="panel-body"><p class="muted">当前时间窗与筛选条件下暂无流转脉搏（可切换至「全部」查看早期历史）。</p></div>
      </section>
    `;
  }

  const lanes = Array.from(new Set(events.map(e => e.lane)));
  const minMs = Math.min(...events.map(e => e.ms)) - 1.5 * DAY_MS;
  const maxMs = Math.max(...events.map(e => e.ms)) + 1.5 * DAY_MS;
  const span = Math.max(DAY_MS * 4, maxMs - minMs);

  const width = 1080;
  const leftPad = 136;
  const rightPad = 34;
  const topPad = 26;
  const rowH = 38;
  const height = topPad + lanes.length * rowH + 24;
  const xOf = ms => Math.round(leftPad + ((ms - minMs) / span) * (width - leftPad - rightPad));

  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => {
    const ms = minMs + span * t;
    const x = xOf(ms);
    const label = new Date(ms).toISOString().slice(5, 10);
    return `
      <line x1="${x}" y1="${topPad - 8}" x2="${x}" y2="${height - 18}" stroke="#E1E6EF" stroke-dasharray="3 3"/>
      <text x="${x}" y="${height - 4}" text-anchor="middle" fill="#5F6368" font-size="10.5" font-family="JetBrains Mono, monospace">${label}</text>
    `;
  }).join('');

  const laneRows = lanes.map((lane, idx) => {
    const y = topPad + idx * rowH + 13;
    const laneEvents = events.filter(e => e.lane === lane);
    const slotCounts = {};
    const nodes = laneEvents.map(ev => {
      const baseX = xOf(ev.ms);
      const key = `${baseX}`;
      const offsetIdx = slotCounts[key] || 0;
      slotCounts[key] = offsetIdx + 1;
      const cx = baseX + (offsetIdx ? (offsetIdx % 2 === 1 ? 1 : -1) * Math.ceil(offsetIdx / 2) * 11 : 0);

      let shape = '';
      if (ev.group === 'assy') {
        shape = `<polygon points="${cx},${y - 6.5} ${cx + 6.5},${y} ${cx},${y + 6.5} ${cx - 6.5},${y}" fill="#7627BB" stroke="#FFFFFF" stroke-width="1.25"/>`;
      } else if (ev.group === 'move' || ev.group === 'adjust') {
        shape = `<rect x="${cx - 4.8}" y="${y - 4.8}" width="9.6" height="9.6" rx="2" fill="#E37400" stroke="#FFFFFF" stroke-width="1.2"/>`;
      } else if (ev.group === 'out') {
        shape = `<circle cx="${cx}" cy="${y}" r="5.5" fill="#0B57D0" stroke="#FFFFFF" stroke-width="1.25"/>`;
      } else {
        shape = `<circle cx="${cx}" cy="${y}" r="5.5" fill="#188038" stroke="#FFFFFF" stroke-width="1.25"/>`;
      }

      return `
        <g class="pulse-node" role="button" tabindex="0"
           data-inspect-kind="${escapeHtml(ev.inspectKind)}"
           data-inspect-id="${escapeHtml(ev.inspectId)}"
           aria-label="${escapeHtml(ev.title)}">
          <title>${escapeHtml(ev.title)}</title>
          ${shape}
        </g>
      `;
    }).join('');

    return `
      <g>
        <line x1="${leftPad}" y1="${y}" x2="${width - rightPad}" y2="${y}" stroke="#DCE3EE" stroke-width="1"/>
        <text x="14" y="${y + 4}" fill="#1F1F1F" font-size="12" font-weight="600" font-family="JetBrains Mono, Noto Sans SC, sans-serif">${escapeHtml(lane)}</text>
        ${nodes}
      </g>
    `;
  }).join('');

  return `
    <section class="panel pulse-deck">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">PULSE-DECK</span>
          <h2>物料流转趋势</h2>
          <div class="filter-group" role="group" aria-label="时间窗筛选">
            <span class="filter-group-label">时间</span>
            <div class="pill-bar">${winButtons}</div>
          </div>
        </div>
        <div class="panel-controls">
          <div class="filter-group" data-accent="secondary" role="group" aria-label="脉搏类型筛选">
            <span class="filter-group-label">事件</span>
            <div class="pill-bar">${filterButtons}</div>
          </div>
          <button type="button" class="ghost-btn sm" id="btn-toggle-pulse" aria-expanded="true" title="折叠脉搏图以扩大库存视野">收起 ${icon('chevronUp')}</button>
        </div>
      </header>
      <div class="pulse-canvas">
        <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="项目物料收发与组装时间轴">
          ${ticks}
          ${laneRows}
        </svg>
      </div>
      <footer class="pulse-foot">
        <div class="legend-list">
          <span class="legend-item"><span class="legend-swatch" style="background:#188038;border-radius:50%"></span>来料 / 退回</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#7627BB;transform:rotate(45deg)"></span>组装完工</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#0B57D0;border-radius:50%"></span>发货出库</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#E37400"></span>内部调拨</span>
        </div>
        <span class="mono">当前窗口 ${events.length} 个脉冲（点击圆点可溯源）</span>
      </footer>
    </section>
  `;
}

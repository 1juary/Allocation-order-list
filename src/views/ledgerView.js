import {stockDescription} from '../stockDimensions.js?v=reserve56';
import {loanList} from '../components/loanView.js?v=reserve56';
import {ledgerStamp} from '../model.js?v=reserve56';
import {businessDate} from '../dispatch.js?v=reserve56';
import {thumb,photoButton,ledgerAlbum} from '../photos.js';
import {matchesPlace,placePicker,scrapRemaining} from '../warehouse.js?v=scrap52';
import {matches} from '../search.js?v=reserve56';
import {filterPopover} from '../components/filterPopover.js?v=drawer61';
import {
  buildIndex,
  cleanLotTag,
  escapeHtml,
  filterLedgerByScope,
  MOVEMENT_META,
  parseNum
} from '../model.js?v=reserve56';

function movementStateKey(group) {
  if (group === 'in') return 'done';
  if (group === 'out') return 'open';
  if (group === 'assy' || group === 'move') return 'partial';
  return 'cancelled';
}

export function renderLedgerView(data, state) {
  if(state.filters.loanView)return loanList(data,state);
  const allocations=new Map();
  for(const a of data.Inventory_Allocation||[]){
    if(!allocations.has(a.Target_Ledger_ID))allocations.set(a.Target_Ledger_ID,[]);
    allocations.get(a.Target_Ledger_ID).push(a);
  }
  const scope = state.scope || 'ALL';
  const place=state.filters.ledgerPlace||'主仓库';
  const grp = state.filters.ledgerGroup || 'all';
  const q = (state.filters.ledgerQuery || '').trim().toLowerCase();
  const { itemsById, shipmentsById } = buildIndex(data);

  const scopedRows = filterLedgerByScope(data, scope).reverse();
  const visibleRows = scopedRows.filter(r => {
    if(!matchesPlace(r.Location_Holder,place))return false;
    const meta = MOVEMENT_META[r.Movement_Type];
    if (grp !== 'all' && (/^60[1-5]_/.test(r.Movement_Type) ? grp !== 'prod' : /^50[1-5]_/.test(r.Movement_Type) ? grp !== 'sub' : meta?.group !== grp)) return false;
    if (q) {
      const it = itemsById[r.Item_ID];
      const shp = shipmentsById[r.Shipment_ID];
      const hay = `${r.Item_ID} ${it?.Project_Code || ''} ${r.Ledger_ID} ${r.Movement_Group_ID||''} ${r.Related_Ledger_ID || ''} ${(allocations.get(r.Ledger_ID)||[]).map(a=>a.Source_Ledger_ID).join(' ')} ${ledgerStamp(r)} ${r.Movement_Type} ${it?.Item_Name || ''} ${it?.Drawing_Number || ''} ${it?.Alias_Names || ''} ${r.Stock_Label||''} ${r.Receipt_Note||''} ${r.Lot_Spec_Tag || ''} ${r.Location_Holder || ''} ${r.Operator_Person||''} ${r.Holder_Person || ''} ${r.Ref_Order_ID || ''} ${r.Shipment_ID || ''} ${shp?.Tracking_No || ''} ${r.Assembly_Batch_ID || ''} ${r.Source_Channel || ''} ${r.Notes || ''}`.toLowerCase();
      if (!matches(hay,q)) return false;
    }
    return true;
  });

  let sumIn = 0;
  let sumOut = 0;
  for (const r of visibleRows) {
    const d = parseNum(r.Qty_Delta);
    if (d > 0) sumIn += d;
    else sumOut += d;
  }

  const groupPills = [
    ['all', '全部流水'], ['sub','委外加工'],['prod','生产领用'],
    ['in', '入库 / 退回'],
    ['out', '发货出库'],
    ['assy', '组装耗产'],
    ['move', '调拨'],
    ['adjust', '盘点与损耗']
  ].map(([k, label]) =>
    `<button type="button" data-ledger-group="${k}" aria-pressed="${grp === k}">${label}</button>`
  ).join('');

  const expandedGroups = new Set(Array.isArray(state.filters.expandedLedgerGroups) ? state.filters.expandedLedgerGroups : []);
  const todayStr = businessDate();
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`) || Date.now();
  const weekAgoStr = new Date(todayMs - 6 * 86400000).toISOString().slice(0, 10);
  const timeBucketOf = (stampStr) => {
    const day = String(stampStr || '').slice(0, 10);
    if (!day) return '更早';
    if (day >= todayStr) return '今天';
    if (day >= weekAgoStr) return '本周';
    return '更早';
  };

  // Group rows sharing Assembly_Batch_ID or Movement_Group_ID (when 2+ rows) into collapsible events
  const eventItems = [];
  const groupIndexByKey = new Map();
  for (const r of visibleRows) {
    const gKey = r.Assembly_Batch_ID
      ? `ASSY:${r.Assembly_Batch_ID}`
      : (r.Movement_Group_ID ? `GRP:${r.Movement_Group_ID}` : '');
    if (gKey && groupIndexByKey.has(gKey)) {
      eventItems[groupIndexByKey.get(gKey)].rows.push(r);
    } else {
      const idx = eventItems.length;
      eventItems.push({ key: gKey, rows: [r] });
      if (gKey) groupIndexByKey.set(gKey, idx);
    }
  }

  const locationName = loc => String(loc || '').startsWith('委外仓·')
    ? '委外仓·' + ((data.Partner_Master || []).find(p => p.Partner_ID === String(loc).slice(4))?.Partner_Name || String(loc).slice(4))
    : (loc || '主仓库');

  const renderSingleRow = (r, isChild = false) => {
    const it = itemsById[r.Item_ID];
    const shp = r.Shipment_ID ? shipmentsById[r.Shipment_ID] : null;
    const mv = MOVEMENT_META[r.Movement_Type] || { label: r.Movement_Type, group: 'adjust' };
    const delta = parseNum(r.Qty_Delta);
    const isReversed = String(r.Notes || '').includes('[已冲销]') || String(r.Source_Channel || '').includes('红字冲销');
    const scrap=r.Business_Type==='SCRAP_MOVE';
    const scrapReversal=r.Business_Type==='REVERSAL'&&data.Inventory_Ledger.some(x=>x.Ledger_ID===r.Related_Ledger_ID&&x.Business_Type==='SCRAP_MOVE');
    const receipt=scrap&&data.Inventory_Ledger.find(x=>x.Movement_Group_ID===r.Movement_Group_ID&&x.Location_Holder==='报废仓');
    const left=receipt?scrapRemaining(data.Inventory_Ledger,receipt):0;
    const isSelected =
      (state.inspected?.kind === 'item' && state.inspected?.id === r.Item_ID) ||
      (r.Shipment_ID && state.inspected?.kind === 'shipment' && state.inspected?.id === r.Shipment_ID) ||
      (r.Assembly_Batch_ID && state.inspected?.kind === 'assembly' && state.inspected?.id === r.Assembly_Batch_ID);

    return `
      <tr class="${isReversed ? 'is-closed' : ''} ${isChild ? 'ledger-child-row' : ''}" data-selected="${Boolean(isSelected)}">
        <td class="mono muted">
          <div style="color:var(--ink-primary)">${escapeHtml(ledgerStamp(r))}</div>
          <div style="font-size:11px;">${escapeHtml(r.Ledger_ID)}</div>
          ${r.Related_Ledger_ID ? `<small>关联原流水 ${escapeHtml(r.Related_Ledger_ID)}</small>` : ''}
        </td>
        <td>
          <span class="status-inline" data-state="${movementStateKey(mv.group)}">
            <span class="status-dot" aria-hidden="true"></span>
            <span>${escapeHtml(mv.short || mv.label)}</span><small class="muted mono">${escapeHtml(String(r.Movement_Type).split("_")[0])}</small>
          </span>
        </td>
        <td>
          <div class="item-cell">
            <span class="item-thumb-slot" aria-hidden="true">${thumb(r.Item_ID)}</span>
            <div class="item-cell-text">
              <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(r.Item_ID)}">
                ${escapeHtml(it?.Item_Name || r.Item_ID)}
              </button>
              <div class="item-meta-codes mono muted">
                <span class="item-code-slot">料号：${escapeHtml(r.Item_ID)}</span>
                <span class="item-draw-slot">图号：${escapeHtml(it?.Drawing_Number || '—')}</span>
                ${stockDescription(r) ? `<span class="spec-inline mono">${escapeHtml(stockDescription(r))}</span>` : ''}
              </div>
              ${it?.Alias_Names ? `<div class="item-meta-alias muted" title="别名：${escapeHtml(it.Alias_Names)}">别名：${escapeHtml(it.Alias_Names)}</div>` : ''}
            </div>
          </div>
        </td>
        <td class="mono num-col" style="font-size:13.2px;font-weight:600;color:${delta >= 0 ? 'var(--sage)' : 'var(--terracotta)'}">
          ${delta > 0 ? '+' + delta : delta}
        </td>
        <td class="muted">
          <div style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--ink-primary);">
            <i class="${String(r.Location_Holder || '主仓库').includes('主仓库') ? 'loc-dot-main' : 'loc-dot-person'}" aria-hidden="true"></i>
            <span>${escapeHtml(locationName(r.Location_Holder))}</span>
          </div>
          ${(allocations.get(r.Ledger_ID)||[]).map(a=>`<div><small>${a.Allocated_Qty<0?'恢复':'核销'} ${escapeHtml(a.Source_Ledger_ID)} × ${Math.abs(a.Allocated_Qty)}</small></div>`).join('')}
          ${r.Operator_Person?`<div>经办人：${escapeHtml(r.Operator_Person)}</div>`:''}
          ${r.Holder_Person ? `<div style="font-size:11.8px;margin-top:0.12rem;color:var(--ink-secondary);">领用人：<strong style="font-weight:600;">${escapeHtml(r.Holder_Person)}</strong></div>` : ''}
        </td>
        <td>
          <div style="display:flex;flex-wrap:wrap;gap:0.25rem;">
            ${r.Ref_Order_ID ? `<button type="button" class="row-action-btn mono" data-inspect-kind="order" data-inspect-id="${escapeHtml(r.Ref_Order_ID)}">${escapeHtml(r.Ref_Order_ID)}</button>` : ''}
            ${r.Shipment_ID ? `<button type="button" class="row-action-btn mono" data-inspect-kind="shipment" data-inspect-id="${escapeHtml(r.Shipment_ID)}">${escapeHtml(shp?.Tracking_No || r.Shipment_ID)}</button>` : ''}
            ${r.Assembly_Batch_ID && !/^50[1-5]_/.test(r.Movement_Type) ? `<button type="button" class="row-action-btn mono" data-inspect-kind="assembly" data-inspect-id="${escapeHtml(r.Assembly_Batch_ID)}">${escapeHtml(r.Assembly_Batch_ID)}</button>` : ''}
            ${!r.Ref_Order_ID && !r.Shipment_ID && !r.Assembly_Batch_ID ? '<span class="muted">—</span>' : ''}
          </div>
        </td>
        <td style="max-width:15rem;">
          ${r.Source_Channel ? `<span style="color:var(--ink-primary)">${escapeHtml(r.Source_Channel)}</span> · ` : ''}
          <span class="muted" style="font-size:12px;">${escapeHtml(r.Notes || '—')}</span>
        </td>
        <td>
          <div style="display:flex;gap:0.25rem;flex-wrap:wrap;">
            ${photoButton(...ledgerAlbum(r))}
            ${/^60[1-5]_/.test(r.Movement_Type) ? `<button type="button" class="row-action-btn" data-production="${escapeHtml(r.Ref_Order_ID)}">生产管理</button>` : /^50[1-5]_/.test(r.Movement_Type) ? `<button type="button" class="row-action-btn" data-sub-order="${escapeHtml(r.Ref_Order_ID)}">委外管理</button>` : `
            ${r.Business_Type==='SCRAP_DISPOSAL'?'已处置':scrap||r.Location_Holder==='报废仓'||scrapReversal?
              `${receipt===r&&left>0&&!isReversed?`<button type="button" class="sm" data-dispose-scrap="${escapeHtml(r.Ledger_ID)}">处置（余 ${left}）</button>`:''}
               ${!isReversed&&receipt&&left===Number(receipt.Qty_Delta)?`<button type="button" class="sm" data-reverse-ledger="${escapeHtml(r.Ledger_ID)}">整组冲销</button>`:isReversed?'已冲销':left===0?'已处置':'已部分处置'}`:`
            <button type="button" class="row-action-btn" data-edit-ledger="${escapeHtml(r.Ledger_ID)}" title="只修正来源渠道或说明文字">改备注</button>
            ${!isReversed
              ? `<button type="button" class="row-action-btn" data-reverse-ledger="${escapeHtml(r.Ledger_ID)}" title="生成反向红字冲销凭证并回退单据进度">冲销</button>`
              : `<span class="mono muted" style="font-size:11px;align-self:center;">已冲销</span>`}`}`}
          </div>
        </td>
      </tr>
    `;
  };

  let lastBucket = '';
  const bodyRowsHtml = eventItems.length ? eventItems.map(ev => {
    const head = ev.rows[0];
    const bucket = timeBucketOf(ledgerStamp(head));
    let prefix = '';
    if (bucket !== lastBucket) {
      lastBucket = bucket;
      prefix = `<tr class="ledger-time-group"><td colspan="8">${bucket}</td></tr>`;
    }
    if (ev.rows.length === 1) {
      return prefix + renderSingleRow(head, false);
    }
    const isExpanded = expandedGroups.has(ev.key);
    const isAssy = ev.key.startsWith('ASSY:');
    const posRow = ev.rows.find(x => parseNum(x.Qty_Delta) > 0) || head;
    const negRows = ev.rows.filter(x => parseNum(x.Qty_Delta) < 0);
    const posItem = itemsById[posRow.Item_ID];
    const posDelta = parseNum(posRow.Qty_Delta);
    const summaryTitle = isAssy
      ? `一键组装 · 产出 ${posItem?.Item_Name || posRow.Item_ID} ${posDelta > 0 ? '+' + posDelta : posDelta}（消耗 ${negRows.length} 项子料）`
      : `关联流转 · ${posItem?.Item_Name || posRow.Item_ID}（共 ${ev.rows.length} 笔凭证）`;
    const fromLoc = negRows[0]?.Location_Holder || '';
    const toLoc = posRow.Location_Holder || '';
    const locSummary = !isAssy && fromLoc && toLoc && fromLoc !== toLoc ? `${fromLoc} → ${toLoc}` : (toLoc || '主仓库');

    const masterRow = `
      <tr class="ledger-event-row ${isExpanded ? 'is-expanded' : ''}" data-ledger-ids="${escapeHtml(ev.rows.map(x => x.Ledger_ID).join(','))}">
        <td class="mono muted">
          <div style="display:flex;align-items:flex-start;gap:0.35rem;">
            <button type="button" class="order-expand-btn" data-toggle-ledger-group="${escapeHtml(ev.key)}" aria-expanded="${isExpanded}" title="${isExpanded ? '收起关联明细' : '展开关联明细'}">${isExpanded ? '▾' : '▸'}</button>
            <div>
              <div style="color:var(--ink-primary)">${escapeHtml(ledgerStamp(head))}</div>
              <div style="font-size:11px;">${escapeHtml(head.Ledger_ID)} 等 ${ev.rows.length} 笔</div>
            </div>
          </div>
        </td>
        <td>
          <span class="status-inline" data-state="partial">
            <span class="status-dot" aria-hidden="true"></span>
            <span>${isAssy ? '组装事件' : '关联调拨'}</span>
          </span>
        </td>
        <td colspan="2">
          <button type="button" class="title-link" data-toggle-ledger-group="${escapeHtml(ev.key)}">${escapeHtml(summaryTitle)}</button>
        </td>
        <td class="muted">${escapeHtml(locSummary)}</td>
        <td>
          ${head.Assembly_Batch_ID ? `<button type="button" class="row-action-btn mono" data-inspect-kind="assembly" data-inspect-id="${escapeHtml(head.Assembly_Batch_ID)}">${escapeHtml(head.Assembly_Batch_ID)}</button>` : (head.Ref_Order_ID ? `<button type="button" class="row-action-btn mono" data-inspect-kind="order" data-inspect-id="${escapeHtml(head.Ref_Order_ID)}">${escapeHtml(head.Ref_Order_ID)}</button>` : '<span class="muted">—</span>')}
        </td>
        <td class="muted" style="font-size:12px;">${escapeHtml(head.Notes || head.Source_Channel || '点击展开查看底层凭证')}</td>
        <td>
          <button type="button" class="row-action-btn" data-toggle-ledger-group="${escapeHtml(ev.key)}">${isExpanded ? '收起明细' : `展开 (${ev.rows.length})`}</button>
        </td>
      </tr>
    `;
    return prefix + masterRow + (isExpanded ? ev.rows.map(r => renderSingleRow(r, true)).join('') : '');
  }).join('') : `<tr><td colspan="8" class="muted">无匹配的库存流水记录。</td></tr>`;

  return `
    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">IMMUTABLE-LEDGER</span><button class="sm" data-loans="active">借用管理</button>
        </div>
        <div class="panel-controls">
          <input data-suggest="" autocomplete="off" id="ledger-q" type="search" style="width:19rem;" placeholder="快递单号、料号、图号或批次" value="${escapeHtml(state.filters.ledgerQuery || '')}">
          ${q||place!=='主仓库'||grp!=='all' ? '<button type="button" data-reset-page="ledger">重置筛选</button>' : ''}
          ${filterPopover({id:'ledger-extra-filters',label:'更多筛选',active:Number(place!=='主仓库')+Number(grp!=='all'),body:`<div class="ledger-extra-filters"><div class="filter-field"><span>流水类型</span><div class="pill-bar" role="group" aria-label="移动类型筛选">${groupPills}</div></div>${placePicker(data,'ledgerPlace',place)}</div>`})}
        </div>
      </header>

      <div class="summary-strip mono">
        <span>共 <strong>${visibleRows.length}</strong> 笔凭证（${eventItems.length} 项事件）</span>
        <span style="color:var(--sage)">增加 <strong>+${sumIn}</strong></span>
        <span style="color:var(--terracotta)">减少 <strong>${sumOut}</strong></span>
        <span>净变动 <strong>${sumIn + sumOut > 0 ? '+' + (sumIn + sumOut) : (sumIn + sumOut)}</strong></span>
      </div>

      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>业务日期 · 录入时间 / 凭证号</th>
              <th>移动类型</th>
              <th>物料与批次</th>
              <th class="num-col">数量变动</th>
              <th>库位 / 保管人</th>
              <th>关联记录</th>
              <th>来源与备注</th>
              <th>纠错 / 冲销</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRowsHtml}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

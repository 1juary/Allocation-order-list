import {requirementLabel} from '../reservations.js?v=reserve56';
import {stockLabel,stockDescription} from '../stockDimensions.js?v=reserve56';
import {helpDot} from './helpDot.js?v=drawer61';
import {senderText} from './employees.js?v=drawer61';
import {grip,sortedRows} from '../rowMove.js?v=sort36';
import {sortBomChildren} from '../bomOrder.js?v=sort36';
import {canCancelDelivery} from '../cancellation.js';
import {orderProgress} from '../orderProgress.js';
import {cleanLotTag,ledgerStamp,orderStampInfo,parseRecordStamp} from '../model.js?v=reserve56';
import {thumb} from '../photos.js';
import {nextStep} from '../assist.js?v=reserve56';
import {matchesPlace,placePicker,placeName,placeQty} from '../warehouse.js?v=scrap52';
import { icon } from '../icons.js';
import { warehouseBalance } from '../dispatch.js?v=reserve56';
import {
  classifyStockSeverity,
  buildProvenance,
  computeInventoryModel,
  escapeHtml,
  ITEM_TYPE_META,
  MOVEMENT_META,
  ORDER_CATEGORY_META,
  parseNum
} from '../model.js?v=reserve56';

export function renderInspectorContent(data, kind, id,place='主仓库',cfg=null) {
  const prov = buildProvenance(data, kind, id);
  if (!prov) {
    return { kicker: 'INSPECTOR', title: '未找到记录', html: `<p class="muted">目标记录不存在或已被归档 (${escapeHtml(kind)}: ${escapeHtml(id)})。</p>` };
  }

  const { idx } = prov;

  if (kind === 'item') {
    const { item, itemLedger:allLedger, bomChildren, usedInParents } = prov;
    const inv = computeInventoryModel(data, 'ALL').byItemMap.get(item.Item_ID);
    const tm = ITEM_TYPE_META[item.Item_Type] || { label: item.Item_Type, tone: 'carbon' };
    const unit = item.Unit || 'pcs';
    const itemLedger=allLedger.filter(r=>matchesPlace(r.Location_Holder,place));
    const lots=(inv?.lots||[]).filter(l=>matchesPlace(l.loc,place));
    const totalQty=placeQty(inv,place);
    const localQty = inv?.localQty ?? totalQty;
    const safetyStock = parseNum(item.Safety_Stock ?? 0);
    const atpQty = inv ? inv.atpQty : totalQty;
    const reservedQty = inv ? inv.reservedQty : 0;
    const inboundQty = inv ? inv.inboundQty : 0;
    const sev = place==='主仓库' ? inv?.severity || {level:'normal',label:''} :
      classifyStockSeverity({totalQty,lots,isKey:false,safetyStock:0});
    const deficits=lots.filter(l=>l.qty<0);

    const qtyColor = (sev.level === 'negative' || sev.level === 'stockout')
      ? 'var(--terracotta)'
      : (sev.level === 'low'
          ? 'var(--amber)'
          : (sev.level === 'uninitialized' || sev.level === 'inbound_pending' ? 'var(--ink-muted)' : 'var(--ink-primary)'));

    const atpColor = atpQty < 0
      ? 'var(--terracotta)'
      : (atpQty === 0 && reservedQty > 0 ? 'var(--amber)' : 'var(--ink-primary)');

    const sevTagHtml = (sev.level === 'negative' || sev.level === 'stockout')
      ? `<span class="alert-pill">${escapeHtml(sev.label)}</span>`
      : (sev.level === 'low'
          ? `<span class="tag" data-tone="amber">${escapeHtml(sev.label)}</span>`
          : (sev.level === 'normal'
              ? `<span class="tag" data-tone="sage">水位正常</span>`
              : `<span class="tag">${escapeHtml(sev.label || '未建仓')}</span>`));

    const allocSubText = (reservedQty > 0 || inboundQty > 0)
      ? `${reservedQty > 0 ? `待发 -${reservedQty}` : ''}${reservedQty > 0 && inboundQty > 0 ? ' · ' : ''}${inboundQty > 0 ? `在途 +${inboundQty}` : ''}`
      : '当前无待发占用';

    const hasBom = Boolean(inv?.hasBom || bomChildren.length);

    // 关联订单：聚合所有包含该物料的未完结采购/发货/委外/生产/内部单据
    const relatedOrderMap = new Map();
    for (const l of (data.Order_Line || [])) {
      if (l.Item_ID !== item.Item_ID || l.Line_Status === 'Cancelled') continue;
      const o = idx.ordersById[l.Order_ID];
      if (!o || o.Status === 'Done' || o.Status === 'Cancelled') continue;
      if (!relatedOrderMap.has(o.Order_ID)) relatedOrderMap.set(o.Order_ID, { order: o, lines: [] });
      relatedOrderMap.get(o.Order_ID).lines.push(l);
    }
    const openRelatedOrders = Array.from(relatedOrderMap.values());

    const stockTabHtml = `
      <div class="insp-section">
        ${[...(inv?.allocation?.pools||[])].filter(([,p])=>p.demand).map(([v,p])=>
          `<div class="callout"><strong>${escapeHtml(requirementLabel(data,{Config_Mode:v?'VARIANT':'STANDARD',Required_Variant_ID:v}))}</strong> · 主仓 ${p.physical} · 预留 ${p.reserved} · 可用 ${Math.max(0,p.physical-p.reserved)} · 缺 ${p.demand-p.reserved}</div>`).join('')}
        <span class="micro-label muted">库位与库存明细</span>
        ${lots.length ? (() => {
          const holderMap = new Map();
          for (const r of allLedger) {
            if (r.Location_Holder !== '个人借用仓') continue;
            const hp = String(r.Holder_Person || '').trim();
            if (!hp) continue;
            const locKey = `${String(r.Location_Holder || '主仓库').trim() || '主仓库'}\0${cleanLotTag(r.Stock_Key??r.Lot_Spec_Tag)}`;
            const sub = holderMap.get(locKey) || new Map();
            sub.set(hp, (sub.get(hp) || 0) + parseNum(r.Qty_Delta));
            holderMap.set(locKey, sub);
          }
          const sortedLots = sortedRows(lots, 'item-lots:' + item.Item_ID, l => JSON.stringify([l.loc,cleanLotTag(l.tag)]), cfg);
          return drawerTable('库位与库存明细',['库位','配置 / 来源 / 批次','现存数量'],sortedLots.map(l=>{
            const sub = holderMap.get(`${l.loc}\0${cleanLotTag(l.tag)}`);
            const activeHolders = sub ? [...sub.entries()].filter(([, q]) => q > 0) : [];
            const holderNote = activeHolders.length
              ? `<div class="muted" style="font-size:12px;font-weight:400;margin-top:2px;">领用人：${activeHolders.map(([p, q]) => `${escapeHtml(p)}${activeHolders.length > 1 ? '×' + q : ''}`).join('、')}</div>`
              : '';
            return [
              `<div>${escapeHtml(l.loc)}</div>${holderNote}`,
              escapeHtml(stockLabel(data,l.tag)),
              `<strong class="${l.qty<0?'late':''}">${l.qty} ${escapeHtml(unit)}</strong>`
            ];
          }), {
            moveKey: 'item-lots:' + item.Item_ID,
            moveIds: sortedLots.map(l => JSON.stringify([l.loc,cleanLotTag(l.tag)])),
            gripLabel: '移动库存记录展示顺序'
          });
        })() : `<p class="insp-empty-note muted">当前各库位均无结余</p>`}
      </div>
      <div class="insp-meta-box">
        <dl class="kv-grid">
          <dt>别名搜索词</dt>
          <dd>${escapeHtml(item.Alias_Names || '—')}</dd>
          <dt>备注说明</dt>
          <dd>${escapeHtml(item.Notes || '—')}</dd>
        </dl>
      </div>
    `;

    const ordersTabHtml = `
      <details class="insp-section insp-fold" open>
        <summary class="insp-fold-head">
          <span class="micro-label muted">未完结关联单据 (${openRelatedOrders.length})</span>
          <span class="insp-fold-chevron" aria-hidden="true">▾</span>
        </summary>
        ${openRelatedOrders.length ? `
          <ul class="trace-list">
            ${sortedRows(openRelatedOrders, 'item-orders:' + item.Item_ID, x => x.order.Order_ID, cfg).map(({ order: o, lines: oLines }) => {
              const catMeta = ORDER_CATEGORY_META[o.Order_Category] || { label: o.Order_Category };
              const ptn = idx.partnersById[o.Partner_ID];
              const req = oLines.reduce((s, l) => s + parseNum(l.Requested_Qty), 0);
              const ful = oLines.reduce((s, l) => s + parseNum(l.Fulfilled_Qty), 0);
              const planned = oLines.map(l => String(l.Planned_Date || '').trim()).filter(Boolean).sort()[0] || '';
              return `
                <li class="trace-node" data-movable="item-orders:${escapeHtml(item.Item_ID)}" data-move-id="${escapeHtml(o.Order_ID)}">
                  ${grip('移动关联单据')}
                  <div>
                    <div class="mono"><strong>${escapeHtml(o.Order_ID)}</strong> · ${escapeHtml(catMeta.label)}</div>
                    <div class="muted" style="font-size:11.5px;margin-top:0.12rem;">
                      ${escapeHtml(o.Production_Location || ptn?.Partner_Name || o.Project_ID || '内部单据')}
                      ${planned ? ` · 计划 ${escapeHtml(planned)}` : ''}
                    </div>
                  </div>
                  <div style="text-align:right;display:flex;align-items:center;gap:0.45rem;">
                    <span class="mono" style="font-size:12px;font-weight:600;">${ful}/${req} ${escapeHtml(unit)}</span>
                    <button type="button" class="sm" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">查看</button>
                  </div>
                </li>
              `;
            }).join('')}
          </ul>
        ` : `<p class="insp-empty-note muted">当前没有未完结的关联采购、发货或内部单据。</p>`}
      </details>
    `;

    const bomTabHtml = `
      <details class="insp-section insp-fold" open>
        <summary class="insp-fold-head">
          <span class="micro-label muted">组成子料与父件用途 (${bomChildren.length + usedInParents.length})</span>
          <span style="display:inline-flex;align-items:center;gap:0.4rem;">
            <button type="button" class="ghost-btn sm" data-edit-item="${escapeHtml(item.Item_ID)}">${bomChildren.length ? `${icon('edit')} 修改 BOM 子料` : `${icon('plus')} 配置组装子料 (BOM)`}</button>
            <span class="insp-fold-chevron" aria-hidden="true">▾</span>
          </span>
        </summary>
        ${(bomChildren.length || usedInParents.length) ? `
          <ul class="trace-list">
            ${sortBomChildren(item.Item_ID, bomChildren).map(b => {
              const child = idx.itemsById[b.Child_Item_ID];
              return `<li class="trace-node" data-dir="assy" data-movable="bom-children:${escapeHtml(item.Item_ID)}" data-move-id="${escapeHtml(b.Child_Item_ID)}">
                ${grip('移动 BOM 子料')}
                <span>子件: ${thumb(b.Child_Item_ID)}<strong>${escapeHtml(child?.Item_Name || b.Child_Item_ID)}</strong> <span class="muted">×${escapeHtml(b.Qty_Per_Unit)}</span></span>
                <button type="button" class="sm" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Child_Item_ID)}">查看</button>
              </li>`;
            }).join('')}
            ${sortedRows(usedInParents, 'item-parents:' + item.Item_ID, b => b.Parent_Item_ID, cfg).map(b => {
              const parent = idx.itemsById[b.Parent_Item_ID];
              return `<li class="trace-node" data-movable="item-parents:${escapeHtml(item.Item_ID)}" data-move-id="${escapeHtml(b.Parent_Item_ID)}">
                ${grip('移动父项用途')}
                <span>用于组装父项: ${thumb(b.Parent_Item_ID)}<strong>${escapeHtml(parent?.Item_Name || b.Parent_Item_ID)}</strong></span>
                <button type="button" class="sm" data-inspect-kind="item" data-inspect-id="${escapeHtml(b.Parent_Item_ID)}">查看</button>
              </li>`;
            }).join('')}
          </ul>
        ` : `<p class="insp-empty-note muted">尚未关联组成子料或父件（点击右上角可配置 BOM）。</p>`}
      </details>
    `;

    const ledgerTabHtml = `
      <details class="insp-section insp-fold" open>
        <summary class="insp-fold-head">
          <span class="micro-label muted">库存流水 (${itemLedger.length})</span>
          <span class="insp-fold-chevron" aria-hidden="true">▾</span>
        </summary>
        <ul class="trace-list trace-recent">
          ${itemLedger.length ? itemLedger.map(r => {
            const mv = MOVEMENT_META[r.Movement_Type] || { short: r.Movement_Type };
            const d = parseNum(r.Qty_Delta);
            const isRev = String(r.Notes || '').includes('[已冲销]') || String(r.Source_Channel || '').includes('红字冲销');
            return `
              <li class="trace-node" data-dir="${d >= 0 ? 'in' : 'out'}" style="${isRev ? 'opacity:0.65;' : ''}">
                <div>
                  <div class="mono"><strong>${escapeHtml(ledgerStamp(r))}</strong> · ${escapeHtml(mv.short)}${stockDescription(r) ? ` <span class="spec-inline mono">${escapeHtml(stockDescription(r))}</span>` : ''}</div>
                  <div class="muted" style="font-size:11.5px;display:flex;align-items:center;gap:0.32rem;flex-wrap:wrap;margin-top:0.12rem;">
                    <i class="${String(r.Location_Holder || '主仓库').includes('主仓库') ? 'loc-dot-main' : 'loc-dot-person'}" aria-hidden="true"></i>
                    <span>${escapeHtml(r.Location_Holder || '主仓库')}</span>
                    ${r.Holder_Person ? `<span style="color:var(--ink-secondary);font-weight:500;">· 领用人：${escapeHtml(r.Holder_Person)}</span>` : ''}
                    ${(r.Notes || r.Source_Channel) ? `<span>· ${escapeHtml(r.Notes || r.Source_Channel)}</span>` : ''}
                  </div>
                </div>
                <div style="text-align:right;">
                  <strong class="mono" style="color:${d >= 0 ? 'var(--sage)' : 'var(--terracotta)'}">${d > 0 ? '+' + d : d}</strong>
                  ${r.Assembly_Batch_ID && !/^[56]0[1-5]_/.test(r.Movement_Type) ? `<div><button type="button" class="ghost-btn sm mono" data-inspect-kind="assembly" data-inspect-id="${escapeHtml(r.Assembly_Batch_ID)}">${escapeHtml(r.Assembly_Batch_ID)}</button></div>` : ''}
                  ${r.Shipment_ID ? `<div><button type="button" class="ghost-btn sm mono" data-inspect-kind="shipment" data-inspect-id="${escapeHtml(r.Shipment_ID)}">${escapeHtml(r.Shipment_ID)}</button></div>` : ''}
                  <div style="display:flex;gap:0.2rem;justify-content:flex-end;margin-top:0.15rem;">
                    <button type="button" class="ghost-btn sm" ${/^[56]0[1-5]_/.test(r.Movement_Type) ? 'hidden' : ''} data-edit-ledger="${escapeHtml(r.Ledger_ID)}">改备注</button>
                    ${!isRev && !/^[56]0[1-5]_/.test(r.Movement_Type) ? `<button type="button" class="ghost-btn sm" style="padding:0.06rem 0.3rem;font-size:11px;" data-reverse-ledger="${escapeHtml(r.Ledger_ID)}">冲销</button>` : ''}
                  </div>
                </div>
              </li>
            `;
          }).join('') : `<li class="muted">当前仓位暂无流水记录</li>`}
        </ul>
        ${itemLedger.length>1 ? `<button type="button" class="history-toggle" aria-expanded="false">历史记录 · ${itemLedger.length-1} 条</button>` : ''}
      </details>
    `;

    return {
      kicker: `物料 · ${item.Item_ID}`,
      title: item.Item_Name,
      html: `
        <div class="insp-section">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;flex-wrap:wrap;">
            <div style="display:flex;gap:0.38rem;flex-wrap:wrap;align-items:center;">
              <span class="tag" data-tone="${tm.tone}">${escapeHtml(tm.label)}</span>
              <span class="mono tag">料号 ${escapeHtml(item.Item_ID)}</span>
              <span class="mono tag" style="white-space:pre-line;height:auto;overflow-wrap:anywhere;max-width:100%">${escapeHtml('图号 '+(item.Drawing_Number || '—'))}</span>
              <span class="tag">项目 · ${escapeHtml(item.Project_Code || '通用')}</span>
            </div>
            ${place==='主仓库'||deficits.length?sevTagHtml:''}
          </div>

          <div class="insp-place-bar">${placePicker(data,'drawer',place)}</div>
          ${deficits.length?`<div class="callout">请核对以下库存记录的入库和扣料流水${deficits.map(l=>`<div><strong>${escapeHtml(l.loc)} · ${escapeHtml(stockLabel(data,l.tag))}　${l.qty} ${escapeHtml(unit)}</strong></div>`).join('')}</div>`:''}
          <div class="insp-stock-hero">
            <div class="insp-stock-primary">
              <span class="insp-stock-kicker">${escapeHtml(placeName(place))}库存</span>
              <div class="insp-stock-big mono" style="color:${(place==='主仓库'&&!deficits.length)||totalQty<0?qtyColor:'var(--ink-primary)'}">
                <span>${totalQty}</span>
                <small>${escapeHtml(unit)}</small>
              </div>
            </div>
            <div class="insp-stock-metrics">
              <div class="insp-stat-cell">
                <span>主仓安全库存</span>
                <strong class="mono">${safetyStock > 0 ? `${safetyStock} ${escapeHtml(unit)}` : '未设置'}</strong>
                <small>${safetyStock <= 0 ? '未设置安全库存标准' : (localQty < 0 ? `库存异常 · 负库存 ${Math.abs(localQty)} ${escapeHtml(unit)}` : (localQty < safetyStock ? `低于安全库存 ${safetyStock-localQty} ${escapeHtml(unit)}` : (localQty === safetyStock ? '达到安全库存' : `高于安全库存 +${localQty-safetyStock} ${escapeHtml(unit)}`)))}</small>
              </div>
              <div class="insp-stat-cell">
                <span>主仓扣除待发后结余</span>
                <strong class="mono" style="color:${atpColor}">${atpQty} ${escapeHtml(unit)}</strong>
                <small title="${escapeHtml(allocSubText)}">${escapeHtml(allocSubText)}</small>
              </div>
              <div class="insp-stat-cell">
                ${hasBom ? `
                  <span>主仓齐套可组装 ${helpDot('按在库子件测算')}</span>
                  <strong class="mono" style="color:${(inv?.assemblableQty || 0) > 0 ? 'var(--sage)' : 'var(--ink-muted)'}">${inv?.assemblableQty ?? 0} ${escapeHtml(unit)}</strong>
                ` : `
                  <span>库存记录 / 最近异动</span>
                  <strong class="mono">${lots.length || 0} 条</strong>
                  <small>${escapeHtml(itemLedger[0]?.Txn_Date || '尚无流水')}</small>
                `}
              </div>
            </div>
          </div>

          <div class="insp-action-groups">
            ${place==='报废仓'?'<p class="insp-action-help">报废仓实物不可领用，请在库存流水中登记实物处置。</p>':item.Item_Type !== 'KIT' ? `
              <div class="insp-action-group">
                <span class="insp-action-label">库存操作</span>
                <div class="insp-quick-actions">
                  <button type="button" class="sage sm" data-quick-in-item="${escapeHtml(item.Item_ID)}">${icon('plus')} 收料入库</button>
                  <button type="button" class="cobalt sm" data-quick-out-item="${escapeHtml(item.Item_ID)}">${icon('outbound')} 发货出库</button>
                  <button type="button" class="sm" data-quick-assy-item="${escapeHtml(item.Item_ID)}">${icon('assy')} 一键组装</button>
                  <button type="button" class="sm" data-quick-move-item="${escapeHtml(item.Item_ID)}">${icon('ledger')} 调拨 / 盘点</button>
                </div>
              </div>
            ` : ''}
            <div class="insp-action-group insp-action-maintenance">
              <span class="insp-action-label">主数据</span>
              <div class="insp-quick-actions">
                <button type="button" class="sm" data-edit-item="${escapeHtml(item.Item_ID)}">${icon('edit')} 编辑物料 / BOM</button>
              </div>
            </div>
          </div>
          ${place==='报废仓'||item.Item_Type==='KIT'?'':`<p class="insp-action-help">来料字段开关、可选配置和批准来源在「编辑物料 / BOM」中预设；实际配置、来源、供应商批次和备注在收料入库时选择或登记。</p>`}
        </div>

        <div class="dossier-tabs" role="tablist" aria-label="物料数字档案页签">
          <button type="button" role="tab" data-dossier-tab="stock" aria-selected="true">库位 <span class="mono">(${lots.length})</span></button>
          <button type="button" role="tab" data-dossier-tab="orders" aria-selected="false">订单 <span class="mono">(${openRelatedOrders.length})</span></button>
          <button type="button" role="tab" data-dossier-tab="ledger" aria-selected="false">流水 <span class="mono">(${itemLedger.length})</span></button>
          <button type="button" role="tab" data-dossier-tab="bom" aria-selected="false">BOM <span class="mono">(${bomChildren.length + usedInParents.length})</span></button>
        </div>

        <div class="dossier-pane" data-dossier-pane="stock">${stockTabHtml}</div>
        <div class="dossier-pane" data-dossier-pane="orders" hidden>${ordersTabHtml}</div>
        <div class="dossier-pane" data-dossier-pane="bom" hidden>${bomTabHtml}</div>
        <div class="dossier-pane" data-dossier-pane="ledger" hidden>${ledgerTabHtml}</div>
      `
    };
  }

  if (kind === 'order') {
    const { order, lines } = prov;
    const progress=orderProgress(data,order,lines,idx.itemsById);
    const orderLedger=prov.orderLedger.filter(r=>matchesPlace(r.Location_Holder,place));
    const title=({PRODUCTION:'生产领料记录',INTERNAL:'调拨记录',SUBCONTRACT:'委外加工记录',SO_FORMAL:'发货与包裹',PO_SUPPLIER:'到货记录',PO_ADHOC:'到货记录',RD_SAMPLE:'寄送记录'})[order.Order_Category]||'交付与包裹';
    const cm = ORDER_CATEGORY_META[order.Order_Category] || { label: order.Order_Category, tone: 'carbon', dir: 'OUTBOUND' };
    const ptn = idx.partnersById[order.Partner_ID];
    const cnt = idx.contactsById[order.Contact_ID];
    const isInbound = cm.dir === 'INBOUND';
    const isOutbound = cm.dir === 'OUTBOUND';
    const invMap = computeInventoryModel(data, 'ALL').byItemMap;
    const openLines = lines.filter(l => l.Line_Status !== 'Done' && l.Line_Status !== 'Cancelled');
    const showCommercial = order.Order_Category === 'SO_FORMAL' || order.Order_Category === 'PO_SUPPLIER';

    const oStamp = orderStampInfo(order, prov.orderLedger || [], lines);
    return {
      kicker: `单据 · ${order.Order_ID}`,
      title: `${cm.label} · ${ptn?.Partner_Name || order.Project_ID || order.Order_ID}`,
      html: `<div class="next-step order-guide"><b>下一步</b> · ${nextStep(data,order,openLines)}</div>
        <div class="insp-section">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <div style="display:flex;gap:0.35rem;flex-wrap:wrap;align-items:center;">
              <span class="tag" data-tone="${cm.tone}">${escapeHtml(cm.label)}</span>
              <span class="tag">${escapeHtml(progress.status||({Open:'待执行',Partial:'部分交付',Done:'已完成',Cancelled:'已取消'})[order.Status] || order.Status || '待执行')}</span>
              ${order.Project_ID ? `<span class="mono tag">${escapeHtml(order.Project_ID)}</span>` : ''}
            </div>
            <div style="display:flex;gap:0.32rem;flex-wrap:wrap;">
              ${order.Order_Category==='PO_ADHOC'?'':`<button type="button" class="sm" data-duplicate="${escapeHtml(order.Order_ID)}">复制为新单</button>`}
              ${order.Status !== 'Cancelled' ? `<button type="button" class="sm" data-edit-order="${escapeHtml(order.Order_ID)}">编辑单据</button>` : ''}
              ${order.Order_Category==='PRODUCTION'?`<button type="button" class="primary sm" data-production="${escapeHtml(order.Order_ID)}">生产管理</button><button type="button" class="sm" data-issue-note="${escapeHtml(order.Order_ID)}">领料单 PDF</button>`:''}
              ${order.Order_Category === 'SUBCONTRACT' ? `<button type="button" class="sm primary" data-sub-order="${escapeHtml(order.Order_ID)}">委外管理</button>` : ''}
              ${order.Order_Category === 'RD_SAMPLE' && order.Status !== 'Cancelled'
                ? `<button type="button" class="sm primary" data-convert-order="${escapeHtml(order.Order_ID)}">${icon('outbound')} 转为正式订单</button>`
                : ''}
              ${order.Order_Category === 'INTERNAL' && openLines.length > 0
                ? `<button type="button" class="primary sm" data-exec-order-move="${escapeHtml(order.Order_ID)}">${openLines.length > 1 ? `整单批量调拨 (${openLines.length})` : '登记调拨'}</button>`
                : ''}
              ${cm.dir!=='INTERNAL' && openLines.length > 1
                ? (isInbound
                    ? `<button type="button" class="sage sm" data-exec-order-in="${escapeHtml(order.Order_ID)}">${icon('plus')} 整单批量收货 (${openLines.length})</button>`
                    : `<button type="button" class="cobalt sm" data-exec-order-out="${escapeHtml(order.Order_ID)}">${icon('outbound')} 整单批量发货 (${openLines.length})</button>`)
                : ''}
              ${lines.some(l=>canCancelDelivery(order,l))
                ? `<button type="button" class="ghost-btn sm" data-cancel-order="${escapeHtml(order.Order_ID)}">取消剩余明细</button>`
                : ''}
              ${order.Status === 'Cancelled'
                ? `<button type="button" class="ghost-btn sm" style="color:var(--terracotta)" data-archive-order="${escapeHtml(order.Order_ID)}">归档隐藏</button>`
                : ''}
            </div>
          </div>
          <dl class="kv-grid" style="margin-top:0.45rem;">
            <dt>${escapeHtml(oStamp.label)}</dt><dd class="mono">${escapeHtml(oStamp.primary)}${oStamp.latest ? ` <span class="muted" style="font-size:11.5px;">· 最近变动 ${escapeHtml(oStamp.latest)}</span>` : ''}</dd>
            <dt>往来对象</dt><dd>${escapeHtml(order.Production_Location || ptn?.Partner_Name || '—')} ${cnt ? `(${escapeHtml(cnt.Contact_Name)} ${escapeHtml(cnt.Phone || '')})` : ''}</dd>
            <dt>我司 DRI</dt><dd>${escapeHtml(order.Our_DRI || '—')} ${order.Stage ? `· 阶段 ${escapeHtml(order.Stage)}` : ''}</dd>
            <dt>外部单号</dt><dd class="mono">${escapeHtml(order.External_Order_No || '—')}</dd>
            <dt>背景与用途</dt><dd>${escapeHtml(order.Purpose_Background || '—')}</dd>
          </dl>
        </div>

        <div class="dossier-tabs ${showCommercial ? 'cols-3' : 'cols-2'}" role="tablist" aria-label="单据详情页签">
          <button type="button" role="tab" data-dossier-tab="order-lines" aria-selected="true">单据明细 <span class="mono">(${lines.length})</span></button>
          <button type="button" role="tab" data-dossier-tab="order-ledger" aria-selected="false">${escapeHtml(title)} <span class="mono">(${orderLedger.length})</span></button>
          ${showCommercial ? `<button type="button" role="tab" data-dossier-tab="order-comm" aria-selected="false">开票与结算</button>` : ''}
        </div>

        <div class="dossier-pane" data-dossier-pane="order-lines">
          <div class="insp-section">
            <div class="insp-section-head">
              <span class="micro-label muted">单据明细 (${lines.length}) ${progress.move ? helpDot('累计调拨记录本单执行量，仓位现存包含其他单据的出入库。') : ''}</span>
              <span class="mono muted" style="font-size:11.5px;">${escapeHtml(progress.summary)}</span>
            </div>
            ${(() => {
              const sample = lines.find(line => line.Line_Status !== 'Cancelled');
              const sampleMetrics = sample ? progress.metrics(sample, invMap.get(sample.Item_ID)) : [];
              return `
                <div class="order-lines-table-wrap">
                  <table class="order-lines-table">
                    <thead>
                      <tr>
                        <th>物料 / 规格 · 交期</th>
                        ${sampleMetrics.map(([label,,key]) => `<th class="num-col ${key ? 'focus-qty' : ''}">${escapeHtml(label)}</th>`).join('')}
                        <th style="text-align:right;">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${lines.map(l => {
                        const it = idx.itemsById[l.Item_ID];
                        const done = l.Line_Status === 'Done' || l.Line_Status === 'Cancelled';
                        const rem = Math.max(0, parseNum(l.Requested_Qty) - parseNum(l.Fulfilled_Qty));
                        const metrics = progress.metrics(l, invMap.get(l.Item_ID));
                        const invEntry = invMap.get(l.Item_ID);
                        const allocation=invEntry?.allocation?.lines.get(l.Order_Line_ID);
                        const onHand=allocation?.available??invEntry?.allocation?.free??invEntry?.localQty??0;
                        const readiness = place !== '主仓库' || !isOutbound
                          ? `<span>${escapeHtml(placeName(place))} ${placeQty(invEntry, place)}</span>`
                          : allocation?.mode==='PENDING'?'待确认 · 暂停发货'
                          : allocation?.variant!==undefined?`预留 ${allocation.reserved} · 缺 ${allocation.need-allocation.reserved}`
                          : (!done && isOutbound)
                            ? (onHand >= rem
                                ? `<span style="color:var(--sage)">现货 ${onHand}</span>`
                                : (invEntry?.hasBom && onHand + invEntry.assemblableQty >= rem
                                    ? `<button type="button" class="title-link" style="font-size:11px;color:var(--amber);" data-quick-assy-item="${escapeHtml(l.Item_ID)}">现存${onHand}·可组${invEntry.assemblableQty}</button>`
                                    : `<span style="color:var(--terracotta)">缺 ${Math.max(0, rem - onHand)}</span>`))
                            : '';
                        const actionBtn = allocation?.mode==='PENDING'?'待确认':!done && cm.dir === 'INTERNAL'
                          ? (order.Order_Category === 'PRODUCTION' ? '' : `<button type="button" class="sm" data-exec-move="${escapeHtml(l.Order_Line_ID)}">调拨</button>`)
                          : !done
                            ? (isInbound
                                ? `<button type="button" class="sage sm" data-exec-in="${escapeHtml(l.Order_Line_ID)}">到货</button>`
                                : `<button type="button" class="cobalt sm" data-exec-out="${escapeHtml(l.Order_Line_ID)}">发货</button>`)
                            : `<span class="tag" data-tone="sage">${l.Line_Status === 'Cancelled' ? '已取消' : progress.prod ? '已领齐' : progress.move ? '已调拨' : '已完结'}</span>`;

                        return `
                          <tr class="${done ? 'is-closed' : ''}" data-movable="lines:${escapeHtml(order.Order_ID)}" data-move-id="${escapeHtml(l.Order_Line_ID)}"><td>${grip("移动单据明细")}
                              <div class="item-cell is-dense">
                                <span class="item-thumb-slot is-sm" aria-hidden="true">${thumb(l.Item_ID)}</span>
                                <div class="item-cell-text">
                                  <div class="ol-name">
                                    <button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(l.Item_ID)}">${escapeHtml(it?.Item_Name || l.Item_ID)}</button>
                                    ${l.Config_Mode?`<span class="spec-inline">${escapeHtml(requirementLabel(data,l))}</span>`:''}
                                    ${cleanLotTag(l.Spec_Variant) ? `<span class="spec-inline mono">${escapeHtml(cleanLotTag(l.Spec_Variant))}</span>` : ''}
                                  </div>
                                  <div class="ol-meta mono muted">
                                    <span>${escapeHtml(l.Planned_Date || '—')}</span>
                                    ${readiness ? `<span>·</span>${readiness}` : ''}
                                    <span>· ${escapeHtml(it?.Unit || 'pcs')}</span>
                                  </div>
                                  ${l.Notes ? `<div class="muted" style="font-size:11px;margin-top:2px;white-space:pre-line;overflow-wrap:anywhere;">${escapeHtml(l.Notes)}</div>` : ''}
                                </div>
                              </div>
                            </td>
                            ${metrics.map(([label, n, key]) => `<td data-metric="${escapeHtml(label)}" class="mono num-col ${key ? 'focus-qty' : (!Number(n) ? 'empty-qty' : '')}">${escapeHtml(String(n ?? '—'))}</td>`).join('')}
                            ${!metrics.length && sampleMetrics.length ? `<td class="cancelled-metrics muted" colspan="${sampleMetrics.length}">已取消</td>` : ''}
                            <td class="ol-act">
                              <div class="ol-act-stack">
                                ${actionBtn}
                                ${canCancelDelivery(order, l) ? `<button type="button" class="ghost-btn ol-cancel-btn" data-cancel-delivery="${escapeHtml(l.Order_Line_ID)}">取消未交</button>` : ''}
                              </div>
                            </td>
                          </tr>
                        `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>
              `;
            })()}
          </div>
        </div>

        <div class="dossier-pane" data-dossier-pane="order-ledger" hidden>
          <div class="insp-section">
            <span class="micro-label muted">${title} (${orderLedger.length})</span> ${placePicker(data,'drawer',place)}
            <ul class="trace-list trace-recent">
              ${orderLedger.length ? orderLedger.map(r => {
                const it = idx.itemsById[r.Item_ID];
                const shp = r.Shipment_ID ? idx.shipmentsById[r.Shipment_ID] : null;
                const d = parseNum(r.Qty_Delta);
                return `
                  <li class="trace-node" data-dir="${d >= 0 ? 'in' : 'out'}">
                    <div>
                      <div class="mono"><strong>${escapeHtml(ledgerStamp(r))}</strong> · ${escapeHtml(it?.Item_Name || r.Item_ID)} (${d > 0 ? '+' + d : d})</div>
                      <div class="mono muted" style="font-size:11.5px;">${escapeHtml(r.Location_Holder||'主仓库')}${r.Holder_Person ? ' · 领用人：' + escapeHtml(r.Holder_Person) : ''} · ${escapeHtml(MOVEMENT_META[r.Movement_Type]?.short||r.Movement_Type)} · ${shp ? `${escapeHtml(shp.Carrier)}: ${escapeHtml(shp.Tracking_No || shp.Shipment_ID)}` : escapeHtml(r.Notes || '')}</div>
                    </div>
                    ${r.Shipment_ID ? `<button type="button" class="sm mono" data-inspect-kind="shipment" data-inspect-id="${escapeHtml(r.Shipment_ID)}">查看包裹</button>` : ''}
                  </li>
                `;
              }).join('') : `<li class="muted">尚无关联出入库流水（点击上方明细按钮发起首次执行）</li>`}
            </ul>
            ${orderLedger.length>1 ? `<button type="button" class="history-toggle" aria-expanded="false">历史记录 · ${orderLedger.length-1} 条</button>` : ''}
          </div>
        </div>

        ${showCommercial ? `
          <div class="dossier-pane" data-dossier-pane="order-comm" hidden>
            <div class="insp-section">
              <div class="insp-section-head">
                <span class="micro-label muted">开票与结算</span>
                ${!order.Actual_Payment_Date && order.Status !== 'Cancelled'
                  ? `<button type="button" class="sm" data-settle-today="${escapeHtml(order.Order_ID)}" title="只填入结清状态和今日日期，确认金额、发票号后点击底部保存">${icon('check')} 填入今日结清</button>`
                  : `<span class="mono muted" style="font-size:11px;">已结清 ${escapeHtml(order.Actual_Payment_Date || '')}</span>`}
              </div>
              <p class="muted">预计${order.Order_Category==='SO_FORMAL'?'回款':'付款'}日期：${escapeHtml(order.Expected_Payment_Date||'未登记')}</p>
              <form class="form-grid" data-quick-comm-form="${escapeHtml(order.Order_ID)}" style="margin-top:0.25rem;">
                <label class="field">
                  <span>开票/收票状态</span>
                  <select name="Invoice_Status">
                    ${[['Pending', '待开票'], ['Invoiced', '已开票'], ['Paid', '已回款/已结清'], ['Not_Required', '无需开票']].map(([st, lbl]) =>
                      `<option value="${st}" ${(order.Invoice_Status || 'Pending') === st ? 'selected' : ''}>${lbl}</option>`
                    ).join('')}
                  </select>
                </label>
                <label class="field">
                  <span>发票号</span>
                  <input name="Invoice_No" value="${escapeHtml(order.Invoice_No || '')}" placeholder="INV-...">
                </label>
                <label class="field">
                  <span>单据金额 (元)</span>
                  <input type="number" name="Payment_Amount" min="0" step="0.01" value="${escapeHtml(order.Payment_Amount ?? 0)}">
                </label>
                <label class="field">
                  <span>实际回款/付款日</span>
                  <input type="date" name="Actual_Payment_Date" value="${escapeHtml(order.Actual_Payment_Date || '')}">
                </label>
                <div style="grid-column:1 / -1;display:flex;justify-content:flex-end;">
                  <button type="submit" class="sm">保存商务与回款信息</button>
                </div>
              </form>
            </div>
          </div>
        ` : ''}
      `
    };
  }

  if (kind === 'shipment') {
    const { shipment, packingRows } = prov;
    const ptn = idx.partnersById[shipment.Partner_ID];
    const isDelivered = shipment.Logistics_Status === 'Delivered';
    return {
      kicker: `包裹 · ${shipment.Shipment_ID}`,
      title: `${shipment.Carrier || '物流'} · ${shipment.Tracking_No || shipment.Shipment_ID}`,
      html: `
        <div class="insp-section">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;flex-wrap:wrap;">
            <div style="display:flex;gap:0.35rem;align-items:center;">
              <span class="tag" data-tone="${shipment.Direction === 'INBOUND' ? 'sage' : 'cobalt'}">${escapeHtml({ INBOUND: '收货', OUTBOUND: '发出' }[shipment.Direction] || shipment.Direction)}</span>
              <span class="tag" data-tone="${isDelivered ? 'sage' : 'amber'}">${escapeHtml({ Pending: '待揽收', In_Transit: '运输中', Delivered: '已签收' }[shipment.Logistics_Status || 'Pending'] || shipment.Logistics_Status || '待揽收')}</span>
            </div>
            <div class="shipment-actions">
              ${shipment.Direction==='OUTBOUND' && packingRows.some(r=>r.Movement_Type==='201_DIRECT_OUT') ? `<button type="button" class="sm" data-reprint-shipment="${escapeHtml(shipment.Shipment_ID)}">补打实际出库单</button>${packingRows.some(r=>r.Movement_Type==='201_DIRECT_OUT'&&r.Ref_Order_ID)?`<button type="button" class="sm" data-formal-reprint data-reprint-shipment="${escapeHtml(shipment.Shipment_ID)}">补打正式送货单</button>`:''}`:''}
              ${!isDelivered
                ? `<button type="button" class="primary sm" data-deliver-shipment="${escapeHtml(shipment.Shipment_ID)}">${icon('check')} 标记已签收</button>`
                : ''}
              ${!packingRows.length
                ? `<button type="button" class="ghost-btn sm" style="color:var(--terracotta)" data-archive-shipment="${escapeHtml(shipment.Shipment_ID)}">归档空包裹</button>`
                : ''}
            </div>
          </div>
          ${shipment.Ship_To_Company?`<div class="drawer-group">实际收货：${escapeHtml([shipment.Ship_To_Company,shipment.Ship_To_Name,shipment.Ship_To_Phone].filter(Boolean).join(' · '))}</div>`:''}
          ${senderText(shipment)?`<div class="drawer-group">${escapeHtml(senderText(shipment))}</div>`:''}
          <details class="insp-edit-fold">
          <summary><span>修改物流 / 收货信息</span>${helpDot('仅在需要补录或更正时展开')}</summary>
          <form class="form-grid" data-quick-ship-form="${escapeHtml(shipment.Shipment_ID)}">
            <label class="field">
              <span>承运方式</span>
              <select name="Carrier">
                ${['顺丰', '闪送', '自提/面交', '其他'].map(c =>
                  `<option value="${c}" ${(shipment.Carrier || '顺丰') === c ? 'selected' : ''}>${c}</option>`
                ).join('')}
              </select>
            </label>
            <label class="field">
              <span>快递运单号（可后补填）</span>
              <input name="Tracking_No" value="${escapeHtml(shipment.Tracking_No || '')}" placeholder="如 SF157...">
            </label>
            <label class="field">
              <span>物流状态</span>
              <select name="Logistics_Status">
                ${[
                  ['Pending', 'Pending · 待揽收/待填单号'],
                  ['In_Transit', 'In_Transit · 运输在途'],
                  ['Delivered', 'Delivered · 已签收完结']
                ].map(([v, lbl]) =>
                  `<option value="${v}" ${(shipment.Logistics_Status || 'Pending') === v ? 'selected' : ''}>${lbl}</option>`
                ).join('')}
              </select>
            </label>
            <label class="field">
              <span>寄件 / 签收日期</span>
              <input type="date" name="Ship_Date" value="${escapeHtml(shipment.Ship_Date || '')}">
            </label>
            <label class="field" style="grid-column:1 / -1;">
              <span>收件地址快照</span>
              <input data-suggest="address" data-partner="${escapeHtml(shipment.Ship_To_Partner_ID || shipment.Partner_ID || '')}" name="Shipping_Address_Snapshot" value="${escapeHtml(shipment.Shipping_Address_Snapshot || '')}" placeholder="收件人及地址快照">
            </label>
            <label class="field" style="grid-column:1 / -1;">
              <span>包裹备注</span>
              <input name="Notes" value="${escapeHtml(shipment.Notes || '')}" placeholder="包装说明或签收记录">
            </label>
            <div style="grid-column:1 / -1;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.4rem;">
              <span class="muted" style="font-size:11.5px;">关联伙伴: ${escapeHtml(ptn?.Partner_Name || shipment.Partner_ID || '—')}${parseRecordStamp(shipment.Created_At).text ? ` · <span class="mono">录入 ${escapeHtml(parseRecordStamp(shipment.Created_At).text)}</span>` : ''}</span>
              <button type="submit" class="sm">保存包裹与运单修改</button>
            </div>
          </form>
          </details>
        </div>
        <div class="insp-section">
          <span class="micro-label muted">一票多料装箱明细 (${packingRows.length} 项流水)</span>
          ${movementTable(sortedRows(packingRows,'shipment-pack:'+shipment.Shipment_ID,r=>r.Ledger_ID,cfg),idx.itemsById,'装箱明细','pcs',{moveKey:'shipment-pack:'+shipment.Shipment_ID,gripLabel:'移动装箱明细'})}
        </div>
      `
    };
  }

  if (kind === 'assembly') {
    const { batchId, txnDate, consumed, produced } = prov;
    return {
      kicker: `组装批次 · ${txnDate}`,
      title: `组装批次 ${batchId}`,
      html: `
        <div class="insp-section">
          <span class="micro-label muted">302 完工产出成品 (${produced.length})</span>
          ${movementTable(sortedRows(produced,'assy-out:'+batchId,r=>r.Ledger_ID,cfg),idx.itemsById,'组装产出','套',{moveKey:'assy-out:'+batchId,gripLabel:'移动产出明细'})}
        </div>
        <div class="insp-section">
          <span class="micro-label muted">301 对应消耗子料 (${consumed.length})</span>
          ${movementTable(sortedRows(consumed,'assy-in:'+batchId,r=>r.Ledger_ID,cfg),idx.itemsById,'组装消耗','pcs',{moveKey:'assy-in:'+batchId,gripLabel:'移动消耗明细'})}
        </div>
      `
    };
  }

  // partner
  const { partner, contacts, orders, shipments } = prov;
  const balances=sortedRows(warehouseBalance(data,partner.Partner_ID),'partner-custody:'+partner.Partner_ID,v=>JSON.stringify([v.item,v.tag]),cfg);
  const sortedContacts=sortedRows(contacts,'contacts:'+partner.Partner_ID,c=>c.Contact_ID,cfg);
  const sortedPartnerOrders=sortedRows(orders,'partner-orders:'+partner.Partner_ID,o=>o.Order_ID,cfg);
  const sortedPartnerShipments=sortedRows(shipments,'partner-shipments:'+partner.Partner_ID,s=>s.Shipment_ID,cfg);
  return {
    kicker: `合作伙伴 · ${partner.Partner_ID}`,
    title: partner.Partner_Name,
    html: `
      <div class="insp-section">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;flex-wrap:wrap;">
          <span class="tag">${escapeHtml({ Customer: '客户', Supplier: '供应商', Both: '客户 / 供应商', Internal_Loc: '内部仓位' }[partner.Partner_Type] || partner.Partner_Type)} · ${escapeHtml(partner.Category || '未分类')}</span>
          <div style="display:flex;gap:0.35rem;">
            <button type="button" class="sm" data-edit-partner="${escapeHtml(partner.Partner_ID)}">${icon('edit')} 编辑伙伴档案</button>
            <button type="button" class="sm" data-add-contact-for="${escapeHtml(partner.Partner_ID)}">${icon('plus')} 新增联系人</button>
          </div>
        </div>
        <dl class="kv-grid">
          <dt>我司对接人</dt><dd>${escapeHtml(partner.Our_Account_DRI || '—')}</dd>
          <dt>备注</dt><dd>${escapeHtml(partner.Notes || '—')}</dd>
        </dl>
      </div>
      ${balances.length?`<section class="insp-section"><h3>委外代管库存 · 全部项目</h3>
      ${balances.map(v=>`<div class="callout" data-movable="partner-custody:${escapeHtml(partner.Partner_ID)}" data-move-id="${escapeHtml(JSON.stringify([v.item,v.tag]))}">${grip('移动代管库存')}<strong>${escapeHtml(idx.itemsById[v.item]?.Item_Name||v.item)} · ${escapeHtml(stockLabel(data,v.tag))}</strong>
        <p>代管 ${v.balance} ${escapeHtml(idx.itemsById[v.item]?.Unit)} · 发料 ${v.sent} · 消耗 ${v.used} · 损耗 ${v.lost} · 退料 ${v.returned}</p>
        ${[...v.orders].map(oid=>`<button type="button" class="sm" data-inspect-kind="order" data-inspect-id="${escapeHtml(oid)}">${escapeHtml(oid)}</button>`).join(' ')}
      </div>`).join('')}</section>`:''}
      <div class="insp-section">
        <span class="micro-label muted">联系人 (${sortedContacts.length})</span>
        <ul class="trace-list">
          ${sortedContacts.map(c => {
            const isDef = c.Is_Default === true || String(c.Is_Default).toUpperCase() === 'TRUE';
            return `
              <li class="trace-node" data-movable="contacts:${escapeHtml(partner.Partner_ID)}" data-move-id="${escapeHtml(c.Contact_ID)}">
                ${grip('移动联系人')}
                <div>
                  <strong>${escapeHtml(c.Contact_Name)}</strong>
                  ${isDef ? `<span class="tag" data-tone="sage" style="font-size:10px;padding:0.04rem 0.3rem;">默认</span>` : ''}
                  <span class="muted">${escapeHtml(c.Role_Title || '')}</span>
                  ${c.Phone?`<div class="contact-number">${escapeHtml(c.Phone)}</div>`:''}
                  <div class="muted" style="font-size:11.5px;">${escapeHtml(c.Shipping_Address || '')}</div>
                </div>
                <div class="contact-actions">
                  <button type="button" class="sm" data-edit-contact="${escapeHtml(c.Contact_ID)}">编辑</button>
                  <button type="button" class="sm" data-copy-text="${escapeHtml(`${c.Contact_Name} ${c.Phone || ''} ${c.Shipping_Address || ''}`)}">复制</button>
                </div>
              </li>
            `;
          }).join('') || `<li class="muted">暂无联系人</li>`}
        </ul>
      </div>
      <div class="insp-section">
        <span class="micro-label muted">关联单据 (${sortedPartnerOrders.length}) 及包裹 (${sortedPartnerShipments.length})</span>
        <ul class="trace-list">
          ${sortedPartnerOrders.map(o => `
            <li class="trace-node" data-movable="partner-orders:${escapeHtml(partner.Partner_ID)}" data-move-id="${escapeHtml(o.Order_ID)}">
              ${grip('移动关联单据')}
              <div>
                <strong class="mono">${escapeHtml(o.Order_ID)}</strong> · <span class="muted">${escapeHtml(ORDER_CATEGORY_META[o.Order_Category]?.label || o.Order_Category)}</span>
                <div class="muted" style="font-size:11.5px;">${escapeHtml(o.Purpose_Background || '')}</div>
              </div>
              <button type="button" class="sm" data-inspect-kind="order" data-inspect-id="${escapeHtml(o.Order_ID)}">单据</button>
            </li>
          `).join('')}
          ${sortedPartnerShipments.map(s => `
            <li class="trace-node" data-dir="${s.Direction === 'INBOUND' ? 'in' : 'out'}" data-movable="partner-shipments:${escapeHtml(partner.Partner_ID)}" data-move-id="${escapeHtml(s.Shipment_ID)}">
              ${grip('移动关联包裹')}
              <div class="mono"><strong>${escapeHtml(s.Ship_Date)}</strong> · ${escapeHtml(s.Tracking_No || s.Shipment_ID)}</div>
              <button type="button" class="sm" data-inspect-kind="shipment" data-inspect-id="${escapeHtml(s.Shipment_ID)}">包裹</button>
            </li>
          `).join('')}
        </ul>
      </div>
    `
  };
}

// Shared by stock locations, packing lists and both sides of an assembly.
function drawerTable(label,columns,rows,moveOpts=null){
  if(!rows.length)return '<p class="muted">暂无记录</p>';
  return `<div class="drawer-matrix" tabindex="0"><table aria-label="${escapeHtml(label)}">
    <thead><tr>${columns.map(c=>`<th scope="col">${escapeHtml(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((row,idx)=>{
      const mvAttr=moveOpts?` data-movable="${escapeHtml(moveOpts.moveKey)}" data-move-id="${escapeHtml(moveOpts.moveIds[idx])}"`:'';
      return `<tr${mvAttr}>${row.map((cell,ci)=>`<td>${ci===0&&moveOpts?grip(moveOpts.gripLabel):''}${cell}</td>`).join('')}</tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

function movementTable(rows,items,label,unit,moveOpts=null){
  return drawerTable(label,['物料','批次','库位','数量变动'],rows.map(r=>{
    const it=items[r.Item_ID],qty=parseNum(r.Qty_Delta);
    return [
      `<button type="button" class="title-link" data-inspect-kind="item" data-inspect-id="${escapeHtml(r.Item_ID)}">${escapeHtml(it?.Item_Name||r.Item_ID)}</button>`,
      escapeHtml(stockDescription(r)||'—'),escapeHtml(r.Location_Holder||'主仓库'),
      `<strong style="color:var(--${qty<0?'terracotta':'sage'})">${qty>0?'+':''}${qty} ${escapeHtml(it?.Unit||unit)}</strong>`
    ];
  }),moveOpts?{...moveOpts,moveIds:rows.map(r=>r.Ledger_ID)}:null);
}

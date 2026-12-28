import {sharedOrder,queueOrder,sortCaption} from '../sharedSort.js';
import {grip,sortedRows} from '../rowMove.js?v=sort36';
import {matches} from '../search.js';
import { icon } from '../icons.js';
import { escapeHtml } from '../model.js';

export const PARTNER_ORDER_KEY = 'allocation_partner_order_v1';

function orderKey(cfg){
  return PARTNER_ORDER_KEY+':'+(cfg?JSON.stringify([cfg.gasUrl,cfg.spreadsheetId]):'demo');
}
export function loadPartnerOrder(cfg) {
  const cloud=sharedOrder('partners');if(cloud)return cloud;
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(orderKey(cfg)) ?? localStorage.getItem(PARTNER_ORDER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch (_) {
    return [];
  }
}

export function savePartnerOrder(ids,cfg) {
  queueOrder('partners',ids);
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(orderKey(cfg), JSON.stringify(ids||[]));
  } catch (_) {}
}

const TYPE_META = {
  Customer: { label: '客户 Customer', tone: 'cobalt' },
  Supplier: { label: '供应商 Supplier', tone: 'amber' },
  Both: { label: '双向伙伴 Both', tone: 'signal' },
  Internal_Loc: { label: '内部库位 Loc', tone: 'carbon' }
};

export function renderPartnersView(data, state) {
  const typeFilter = state.filters.partnerType || 'ALL';
  const q = (state.filters.partnerQuery || '').trim().toLowerCase();

  const contactsByPartner = {};
  for (const c of (data.Contact_Master || [])) {
    (contactsByPartner[c.Partner_ID] ||= []).push(c);
  }
  const ordersByPartner = {};
  for (const o of (data.Order_Master || [])) {
    (ordersByPartner[o.Partner_ID] ||= []).push(o);
  }
  const shipmentsByPartner = {};
  for (const s of (data.Shipment_Header || [])) {
    (shipmentsByPartner[s.Partner_ID] ||= []).push(s);
  }

  const customOrder = loadPartnerOrder(state.config);
  const orderRank = new Map(customOrder.map((id, idx) => [id, idx]));

  const partners = (data.Partner_Master || []).filter(p => {
    if (p.Partner_Type === 'Internal_Loc') return false;
    if (typeFilter !== 'ALL' && p.Partner_Type !== typeFilter) return false;
    if (q) {
      const cText = (contactsByPartner[p.Partner_ID] || []).map(c => `${c.Contact_Name} ${c.Role_Title || ''} ${c.Phone} ${c.Shipping_Address}`).join(' ');
      const hay = `${p.Partner_ID} ${p.Partner_Name} ${p.Category || ''} ${p.Our_Account_DRI || ''} ${p.Notes || ''} ${cText}`.toLowerCase();
      if (!matches(hay,q)) return false;
    }
    return true;
  }).sort((a, b) => {
    const ra = orderRank.has(a.Partner_ID) ? orderRank.get(a.Partner_ID) : 999999;
    const rb = orderRank.has(b.Partner_ID) ? orderRank.get(b.Partner_ID) : 999999;
    return ra - rb;
  });

  const typePills = [
    ['ALL', '全部伙伴'],
    ['Customer', '客户'],
    ['Supplier', '供应商'],
    ['Both', '双向伙伴']
  ].map(([k, label]) =>
    `<button type="button" data-partner-type="${k}" aria-pressed="${typeFilter === k}">${label}</button>`
  ).join('');

  const selectedId = (state.filters.partnerSelectedId && partners.some(p => p.Partner_ID === state.filters.partnerSelectedId))
    ? state.filters.partnerSelectedId
    : (partners[0]?.Partner_ID || '');
  const activePartner = partners.find(p => p.Partner_ID === selectedId) || null;

  const renderDetailPane = () => {
    if (!activePartner) {
      return `<div class="panel-body"><p class="muted">暂无匹配的伙伴档案。</p></div>`;
    }
    const p = activePartner;
    const tm = TYPE_META[p.Partner_Type] || { label: p.Partner_Type, tone: 'carbon' };
    const contacts = sortedRows(contactsByPartner[p.Partner_ID] || [],'contacts:'+p.Partner_ID,c=>c.Contact_ID,state.config);
    const orders = ordersByPartner[p.Partner_ID] || [];
    const openOrders = orders.filter(o => o.Status !== 'Done' && o.Status !== 'Cancelled').length;
    const shipments = shipmentsByPartner[p.Partner_ID] || [];

    return `
      <div class="bom-split-detail">
        <div class="bom-split-head">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
              <h3 style="margin:0;font-size:16px;">${escapeHtml(p.Partner_Name)}</h3>
              <span class="tag" data-tone="${tm.tone}">${escapeHtml(tm.label)}</span>
            </div>
            <div class="mono muted" style="font-size:12px;margin-top:0.2rem;">
              ${escapeHtml(p.Partner_ID)} · ${escapeHtml(p.Category || '未分类')} · 我司负责人 <strong>${escapeHtml(p.Our_Account_DRI || '—')}</strong>
            </div>
            ${p.Notes ? `<div class="muted" style="font-size:12px;margin-top:0.25rem;">${escapeHtml(p.Notes)}</div>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
            <button type="button" class="row-action-btn" data-add-contact-for="${escapeHtml(p.Partner_ID)}">${icon('plus')} 添加联系人</button>
            <button type="button" class="row-action-btn" data-edit-partner="${escapeHtml(p.Partner_ID)}">${icon('edit')} 编辑伙伴</button>
            <button type="button" class="row-action-btn" data-inspect-kind="partner" data-inspect-id="${escapeHtml(p.Partner_ID)}">检视档案 ${icon('arrowRight')}</button>
          </div>
        </div>

        <div class="summary-strip mono" style="border-bottom:1px solid var(--border-hairline);">
          <span>单据 <strong>${orders.length}</strong>${openOrders ? `（待办 <strong style="color:var(--cobalt);">${openOrders}</strong>）` : ''}</span>
          <span>包裹 <strong>${shipments.length}</strong></span>
          <span>联系人 <strong>${contacts.length}</strong></span>
        </div>

        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th>联系人 / 职位</th>
                <th>联系电话</th>
                <th>收件地址</th>
                <th style="text-align:right;">操作</th>
              </tr>
            </thead>
            <tbody>
              ${contacts.length ? contacts.map(c => {
                const copyStr = `${c.Contact_Name} ${c.Phone || ''} ${c.Shipping_Address || ''}`.trim();
                const isDef = c.Is_Default === true || String(c.Is_Default).toUpperCase() === 'TRUE';
                return `
                  <tr data-movable="contacts:${escapeHtml(p.Partner_ID)}" data-move-id="${escapeHtml(c.Contact_ID)}"><td>${grip("移动联系人")}<div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
                        <strong>${escapeHtml(c.Contact_Name)}</strong>
                        ${isDef ? `<span class="tag" data-tone="sage" style="font-size:10px;padding:0.04rem 0.32rem;">默认</span>` : ''}
                      </div>
                      ${c.Role_Title ? `<div class="muted" style="font-size:11.5px;">${escapeHtml(c.Role_Title)}</div>` : ''}
                    </td>
                    <td class="mono muted" style="white-space:nowrap;">${escapeHtml(c.Phone || '—')}</td>
                    <td class="muted" style="font-size:12px;">${escapeHtml(c.Shipping_Address || '未登记地址')}</td>
                    <td style="text-align:right;white-space:nowrap;">
                      <div style="display:inline-flex;gap:0.25rem;">
                        <button type="button" class="row-action-btn" data-copy-text="${escapeHtml(copyStr)}" title="复制收件信息">复制</button>
                        <button type="button" class="row-action-btn" data-edit-contact="${escapeHtml(c.Contact_ID)}" title="编辑或设为默认收件人">编辑</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('') : `<tr><td colspan="4" class="muted">暂无联系人档案，点击右上角「添加联系人」录入。</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  };

  return `
    <section class="panel">
      <header class="panel-head">
        <div class="panel-title-wrap">
          <span class="section-chip">CRM &amp; DIRECTORY</span>
          <div class="pill-bar" role="group" aria-label="伙伴角色筛选">${typePills}</div>
        </div>
        <div class="panel-controls">
          <input data-suggest="" autocomplete="off" id="partners-q" type="search" placeholder="公司、联系人、电话或地址" value="${escapeHtml(state.filters.partnerQuery || '')}">
          ${q||typeFilter!=='ALL' ? '<button type="button" data-reset-page="partners">重置筛选</button>' : ''}
          ${customOrder.length ? `<span class="sequence-inline">手动排序 · ${sortCaption('partners')} <button type="button" class="ghost-btn sm" id="btn-reset-partner-order" title="恢复默认创建顺序">恢复默认排序</button></span>` : ''}
          <button type="button" id="btn-add-contact">${icon('plus')} 添加联系人</button>
          <button type="button" id="btn-employees">我司员工</button> <button type="button" id="btn-add-partner" class="primary">${icon('plus')} 新建伙伴</button>
        </div>
      </header>
      ${partners.length ? `
        <div class="bom-split">
          <aside class="bom-split-nav crm-grid" aria-label="客户与伙伴目录">
            ${partners.map(p => {
              const tm = TYPE_META[p.Partner_Type] || { label: p.Partner_Type, tone: 'carbon' };
              const contacts = contactsByPartner[p.Partner_ID] || [];
              const active = p.Partner_ID === selectedId;
              return `
                <article class="partner-card bom-split-item ${active ? 'is-active' : ''}" data-partner-card="${escapeHtml(p.Partner_ID)}" data-partner-select="${escapeHtml(p.Partner_ID)}" aria-current="${active ? 'true' : 'false'}">
                  <div style="display:flex;align-items:center;gap:0.45rem;min-width:0;flex:1;">
                    <button type="button" draggable="true" class="partner-drag-handle" title="拖动或按方向键移动" aria-label="调整伙伴顺序，按方向键移动">${icon('grip')}</button>
                    <div class="bom-split-item-main">
                      <div class="bom-split-item-title">
                        <span>${escapeHtml(p.Partner_Name)}</span>
                      </div>
                      <div class="mono muted" style="font-size:11px;display:flex;align-items:center;gap:0.3rem;margin-top:2px;">
                        <span>${escapeHtml(p.Partner_ID)}</span>
                        <span>·</span>
                        <span>${escapeHtml(tm.label.split(' ')[0])}</span>
                      </div>
                    </div>
                  </div>
                  <span class="bom-split-count mono" title="${contacts.length} 位联系人">${contacts.length}</span>
                </article>
              `;
            }).join('')}
          </aside>
          ${renderDetailPane()}
        </div>
      ` : `<div class="panel-body"><p class="muted">暂无匹配的伙伴档案。</p></div>`}
    </section>
  `;
}

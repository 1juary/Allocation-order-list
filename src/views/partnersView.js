import {matches} from '../search.js';
import { icon } from '../icons.js';
import { escapeHtml } from '../model.js';

export const PARTNER_ORDER_KEY = 'allocation_partner_order_v1';

function orderKey(cfg){
  return PARTNER_ORDER_KEY+':'+(cfg?JSON.stringify([cfg.gasUrl,cfg.spreadsheetId]):'demo');
}
export function loadPartnerOrder(cfg) {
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
          ${customOrder.length ? `<button type="button" class="ghost-btn sm" id="btn-reset-partner-order" title="恢复默认创建顺序">重置本机排序</button>` : ''}
          <button type="button" id="btn-add-contact">${icon('plus')} 添加联系人</button>
          <button type="button" id="btn-add-partner" class="primary">${icon('plus')} 新建伙伴</button>
        </div>
      </header>
      <div class="panel-body">
        <div class="crm-grid">
          ${partners.length ? partners.map(p => {
            const tm = TYPE_META[p.Partner_Type] || { label: p.Partner_Type, tone: 'carbon' };
            const contacts = contactsByPartner[p.Partner_ID] || [];
            const orders = ordersByPartner[p.Partner_ID] || [];
            const openOrders = orders.filter(o => o.Status !== 'Done' && o.Status !== 'Cancelled').length;
            const shipments = shipmentsByPartner[p.Partner_ID] || [];

            return `
              <article class="partner-card" data-partner-card="${escapeHtml(p.Partner_ID)}">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.6rem;">
                  <div>
                    <div class="mono muted" style="font-size:11px;display:flex;align-items:center;gap:0.35rem;">
                      <button type="button" draggable="true" class="partner-drag-handle" title="本浏览器排序 · 拖动或按方向键移动" aria-label="调整伙伴顺序，按方向键移动">${icon('grip')}</button>
                      <span>${escapeHtml(p.Partner_ID)} · ${escapeHtml(p.Category || '未分类')}</span>
                    </div>
                    <h3 style="font-size:1.02rem;margin-top:0.1rem;">${escapeHtml(p.Partner_Name)}</h3>
                    <div class="muted" style="font-size:12px;">我司负责人 · <strong>${escapeHtml(p.Our_Account_DRI || '—')}</strong></div>
                  </div>
                  <span class="tag" data-tone="${tm.tone}">${escapeHtml(tm.label)}</span>
                </div>

                ${p.Notes ? `<p class="muted" style="font-size:12px;">${escapeHtml(p.Notes)}</p>` : ''}

                <div class="contact-box">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span class="micro-label muted">联系人 (${contacts.length})</span>
                    <button type="button" class="ghost-btn sm" data-add-contact-for="${escapeHtml(p.Partner_ID)}">${icon('plus')} 联系人</button>
                  </div>
                  ${contacts.length ? contacts.map(c => {
                    const copyStr = `${c.Contact_Name} ${c.Phone || ''} ${c.Shipping_Address || ''}`.trim();
                    const isDef = c.Is_Default === true || String(c.Is_Default).toUpperCase() === 'TRUE';
                    return `
                      <div class="contact-entry">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;">
                          <span>
                            <strong>${escapeHtml(c.Contact_Name)}</strong>
                            ${isDef ? `<span class="tag" data-tone="sage" style="font-size:10px;padding:0.04rem 0.32rem;">默认</span>` : ''}
                            <span class="muted">${escapeHtml(c.Role_Title || '')}</span>
                            <span class="mono muted">${escapeHtml(c.Phone || '')}</span>
                          </span>
                          <div style="display:flex;gap:0.2rem;">
                            <button type="button" class="ghost-btn sm" data-edit-contact="${escapeHtml(c.Contact_ID)}" title="编辑或设为默认收件人">编辑</button>
                            <button type="button" class="ghost-btn sm" data-copy-text="${escapeHtml(copyStr)}" title="复制收件信息">复制</button>
                          </div>
                        </div>
                        <div class="muted" style="font-size:11.8px;">${escapeHtml(c.Shipping_Address || '未登记地址')}</div>
                      </div>
                    `;
                  }).join('') : `<span class="muted" style="font-size:12px;">暂无联系人档案</span>`}
                </div>

                <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:0.45rem;border-top:1px solid var(--border-hairline);font-size:12px;">
                  <span class="mono muted">单据 <strong>${orders.length}</strong>${openOrders ? ` (待办 ${openOrders})` : ''} · 包裹 <strong>${shipments.length}</strong></span>
                  <div style="display:flex;gap:0.32rem;">
                    <button type="button" class="sm" data-edit-partner="${escapeHtml(p.Partner_ID)}">${icon('edit')} 编辑</button>
                    <button type="button" class="sm" data-inspect-kind="partner" data-inspect-id="${escapeHtml(p.Partner_ID)}">检视档案 ${icon('arrowRight')}</button>
                  </div>
                </div>
              </article>
            `;
          }).join('') : `<p class="muted">暂无匹配的伙伴档案。</p>`}
        </div>
      </div>
    </section>
  `;
}

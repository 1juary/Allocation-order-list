import {ORDER_CATEGORY_META,escapeHtml} from '../model.js?v=r7cpo1';
import {ORDER_POLICIES,PORTAL_GROUPS} from '../orderPolicies.js?v=r7cpo1';

export function renderOrderPortalHtml(){
  return `<div class="order-portal">
    <p class="order-portal-intro">按物料流向选择业务类型，系统会自动匹配所需字段与校验。</p>
    ${PORTAL_GROUPS.map(group=>`<section class="order-portal-group" aria-labelledby="portal-${group.key}">
      <header><h3 id="portal-${group.key}">${escapeHtml(group.title)}</h3><p>${escapeHtml(group.subtitle)}</p></header>
      <div class="order-portal-grid">${group.codes.map(code=>{
        const meta=ORDER_CATEGORY_META[code],policy=ORDER_POLICIES[code];
        return `<button type="button" class="order-portal-card" data-create-portal-cat="${escapeHtml(code)}"><span class="order-portal-arrow">${escapeHtml(meta.label)}</span><strong>${escapeHtml(policy.summary)}</strong><small><b>创建影响</b>${escapeHtml(policy.effect)}</small><small><b>下一步</b>${escapeHtml(policy.next)}</small></button>`;
      }).join('')}</div>
    </section>`).join('')}
    <p class="order-portal-foot">已到货的零采或送样可直接走「收料入库 (102)」，尚未到货才需要预登记。</p>
  </div>`;
}

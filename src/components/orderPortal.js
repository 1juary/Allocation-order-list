import {ORDER_CATEGORY_META,escapeHtml} from '../model.js?v=r6scroll1';
import {ORDER_POLICIES,PORTAL_GROUPS} from '../orderPolicies.js?v=r6scroll1';

export function renderOrderPortalHtml(){
  return `<div class="order-portal">
    <p class="order-portal-intro">先选择这笔业务要把物料送到哪里、还是从哪里收进来。系统会只展示该类单据需要的字段与校验。</p>
    ${PORTAL_GROUPS.map(group=>`<section class="order-portal-group" aria-labelledby="portal-${group.key}">
      <header><h3 id="portal-${group.key}">${escapeHtml(group.title)}</h3><p>${escapeHtml(group.subtitle)}</p></header>
      <div class="order-portal-grid">${group.codes.map(code=>{
        const meta=ORDER_CATEGORY_META[code],policy=ORDER_POLICIES[code];
        return `<button type="button" class="order-portal-card" data-create-portal-cat="${escapeHtml(code)}"><span class="order-portal-arrow">${escapeHtml(meta.label)}</span><strong>${escapeHtml(policy.summary)}</strong><small><b>创建影响</b>${escapeHtml(policy.effect)}</small><small><b>下一步</b>${escapeHtml(policy.next)}</small></button>`;
      }).join('')}</div>
    </section>`).join('')}
    <p class="order-portal-foot">已经到货的临时采购、免费送样不需要先建单，可直接在「收料入库」登记 102；尚未到货才需要预登记。</p>
  </div>`;
}

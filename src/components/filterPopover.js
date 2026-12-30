import {helpDot} from './helpDot.js?v=drawer61';
import {escapeHtml as h} from '../model.js';

export function activeFilterCount(filters = {}, keys = []) {
  return keys.filter(key => String(filters?.[key] ?? '').trim() !== '').length;
}

/** Secondary filters stay out of the document flow until invoked. */
export function filterPopover({id, body, active = 0, label = '更多筛选'}) {
  const safeId = h(id);
  return `<div class="filter-overlay">
    <button type="button" class="filter-trigger" popovertarget="${safeId}" data-filter-trigger="${safeId}" aria-haspopup="dialog" aria-expanded="false">${h(label)}${active > 0 ? `<span class="filter-count" aria-label="${active} 项已生效">${active}</span>` : ''}</button>
    <div id="${safeId}" class="filter-popover" popover="auto" aria-label="${h(label)}">
      <div class="filter-popover-head"><div><strong>${h(label)}</strong>${helpDot('按需组合，结果即时更新')}</div><button type="button" class="ghost-btn sm" data-filter-close>完成</button></div>
      ${body}
    </div>
  </div>`;
}

export function popoverPosition(triggerRect, viewport = {}, preferredWidth = 820) {
  const vw = Math.max(320, Number(viewport.width) || 1024);
  const vh = Math.max(320, Number(viewport.height) || 768);
  const margin = 12;
  const width = Math.max(240, Math.min(preferredWidth, vw - margin * 2));
  const anchorRight = Number(triggerRect?.right) || margin;
  const anchorLeft = Number(triggerRect?.left) || margin;
  const left = Math.max(margin, Math.min(anchorRight - width, vw - width - margin));
  const below = (Number(triggerRect?.bottom) || 56) + 8;
  const top = Math.max(margin, Math.min(below, vh - 220));
  return {left: Math.round(left), top: Math.round(top), width: Math.round(width), maxHeight: Math.round(Math.max(180, vh - top - margin))};
}

import {grip} from '../rowMove.js';

export function stepper(input){
  return `<div class="qty-stepper">
    <button type="button" data-qty-step="-1" aria-label="减少数量">−</button>
    ${input}
    <button type="button" data-qty-step="1" aria-label="增加数量">+</button>
  </div>`;
}

// Slots accept rendered controls so each workflow keeps its field bindings.
export function materialLine({item,lot,quantity,remove,limits=''}) {
  return `${grip('移动物料')}
    ${item}
    ${remove}
    ${lot}
    ${stepper(quantity)}
    <div class="line-feedback">
      <span class="line-stock-pill" data-line-stock>选定仓位后校验库存</span>
      ${limits}
    </div>`;
}

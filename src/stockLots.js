import {escapeHtml as h} from './model.js';
import {inStockLots,resolveDeductLotTag} from './search.js?v=prep1';

// Dedicated stock-deduction control: only existing positive stock records in the chosen location are selectable.
export function stockLotOptions(data,itemId,location='主仓库',preferred='',{allowBlank=false}={}){
 const loc=String(location||'').trim()||'主仓库';
 if(!itemId)return '<option value="__NO_ITEM__">请先选择物料</option>';
 const lots=inStockLots(data,itemId,loc);
 if(!lots.length)return allowBlank?'<option value="">未填写备注 · 无库存记录</option>':`<option value="">${h(loc)}当前无可扣库存记录</option>`;
 const resolved=resolveDeductLotTag(data,itemId,loc,preferred);
 let html=lots.some(l=>l.tag===resolved)||allowBlank&&resolved===''?'':'<option value="__CHOOSE__">请选择已有库存记录</option>';
 if(allowBlank&&!lots.some(l=>l.tag===''))html+='<option value="">未填写备注 · 调整/新增</option>';
 return html+lots.map(l=>`<option value="${h(l.tag)}" ${l.tag===resolved?'selected':''}>${h(l.tag||'未填写备注')} · 可用 ${h(l.qty)} ${h(l.unit)}</option>`).join('');
}

export function syncStockLotSelect(select,data,itemId,location='主仓库',preferred='',options={}){
 if(!select)return;
 select.innerHTML=stockLotOptions(data,itemId,location,preferred,options);
}

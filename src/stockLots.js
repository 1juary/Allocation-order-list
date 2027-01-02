import {stockLabel} from './stockDimensions.js?v=reserve56';
import {escapeHtml as h} from './model.js?v=reserve56';
import {inStockLots,availableLots} from './search.js?v=reserve56';

// Dedicated stock-deduction control: only existing positive stock records in the chosen location are selectable.
export function stockLotOptions(data,itemId,location='主仓库',preferred='',{allowBlank=false,lineId=''}={}){
 const loc=String(location||'').trim()||'主仓库';
 if(!itemId)return '<option value="__NO_ITEM__">请先选择物料</option>';
 if(lineId&&data.Order_Line?.some(l=>l.Order_Line_ID===lineId&&l.Config_Mode==='PENDING'))
   return '<option value="__PENDING__">配置待确认，暂不能发货</option>';
 const lots=allowBlank?inStockLots(data,itemId,loc):availableLots(data,itemId,loc,lineId);
 if(!lots.length)return allowBlank?'<option value="">无配置 · 无库存记录</option>':`<option value="">${h(loc)}无符合要求的可用库存</option>`;
 const resolved=(preferred||allowBlank)&&lots.some(l=>l.tag===preferred)?preferred:lots.length===1?lots[0].tag:'__CHOOSE__';
 let html=lots.some(l=>l.tag===resolved)||allowBlank&&resolved===''?'':'<option value="__CHOOSE__">请选择已有库存记录</option>';
 if(allowBlank&&!lots.some(l=>l.tag===''))html+='<option value="">无配置 · 调整/新增</option>';
 return html+lots.map(l=>`<option value="${h(l.tag)}" ${l.tag===resolved?'selected':''}>${h(stockLabel(data,l.tag))} · 可用 ${h(l.qty)} ${h(l.unit)}</option>`).join('');
}

export function syncStockLotSelect(select,data,itemId,location='主仓库',preferred='',options={}){
 if(!select)return;
 select.innerHTML=stockLotOptions(data,itemId,location,preferred,options);
}

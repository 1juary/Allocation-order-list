import {productionLines} from './production.js';
import {placeQty} from './warehouse.js?v=scrap52';

export function orderProgress(data,order,lines,items){
  const prod=order.Order_Category==='PRODUCTION',move=order.Order_Category==='INTERNAL';
  const active=lines.filter(l=>l.Line_Status!=='Cancelled');
  const flow=new Map(prod?productionLines(data,order).map(x=>[x.line.Order_Line_ID,x]):[]);
  const rows=[...flow.values()];
  const completed=active.filter(l=>Number(l.Requested_Qty)>0&&+l.Fulfilled_Qty>=+l.Requested_Qty).length;
  const verb=prod?'领齐':move?'调拨完成':({PO_SUPPLIER:'到齐',PO_ADHOC:'到齐',SUBCONTRACT:'收回',RD_SAMPLE:'寄出',SO_FORMAL:'发齐'}[order.Order_Category]||'完成');
  const outputs=prod?data.Inventory_Ledger.filter(r=>r.Ref_Order_ID===order.Order_ID&&r.Movement_Type==='604_PROD_IN'&&r.Location_Holder==='主仓库'):[];
  function total(list,value,item){
    const totals=new Map();
    for(const row of list){
      const unit=items[item(row)]?.Unit||'';
      totals.set(unit,(totals.get(unit)||0)+Number(value(row)||0));
    }
    return [...totals].filter(([,n])=>n).map(([u,n])=>n+u).join('、')||'0';
  }
  const left=total(rows,x=>x.left,x=>x.line.Item_ID);
  const produced=total(outputs,r=>r.Qty_Delta,r=>r.Item_ID);
  const mismatch=rows.some(x=>x.issued!==Number(x.line.Fulfilled_Qty||0)||x.left<0);
  const status=order.Status==='Cancelled'?'已取消':prod?(order.Status==='Done'?'已结案':
    mismatch?'待核对':outputs.length?(rows.some(x=>x.left>0)?'已产出 · 有余料':'已产出 · 待核对'):
    rows.some(x=>x.used||x.returned||x.lost)?'已处理领料':order.Production_Status||'待领料'):
    move?({Open:'待调拨',Partial:'部分调拨',Done:'已调拨'})[order.Status]:'';
  const summary=order.Status==='Cancelled'?'已取消':mismatch?'领料记录待核对':
    verb+' '+completed+' / '+active.length+' 项'+(prod?' · 产线余料 '+left+' · 完工入库 '+produced:'');
  function metrics(l,entry){
    const x=flow.get(l.Order_Line_ID);
    if(l.Line_Status==='Cancelled')return [];
    if(x)return [['计划',l.Requested_Qty],['累计已领',x.issued],['组装',x.used],['已退',x.returned],['损耗',x.lost],['产线剩余',x.left,true]];
    const remaining=Math.max(0,Number(l.Requested_Qty)-Number(l.Fulfilled_Qty||0));
    if(move){
      const targets=new Set(data.Inventory_Ledger.filter(r=>r.Ref_Order_Line_ID===l.Order_Line_ID&&r.Movement_Type==='202_INTERNAL_MOVE'&&Number(r.Qty_Delta)>0&&r.Location_Holder&&r.Location_Holder!=='主仓库').map(r=>r.Location_Holder));
      return [['计划',l.Requested_Qty],['累计调拨',Number(l.Fulfilled_Qty||0)],['待调拨',remaining,true],...[...targets].map(t=>[t+'现存（全部单据）',placeQty(entry,'exact:'+t)])];
    }
    const inbound=['PO_SUPPLIER','PO_ADHOC','SUBCONTRACT'].includes(order.Order_Category);
    return [['需求',l.Requested_Qty],[inbound?'已收货':'已发货',Number(l.Fulfilled_Qty||0)],[inbound?'待收货':'待发货',remaining,true]];
  }
  return {status,summary,metrics,prod,move};
}

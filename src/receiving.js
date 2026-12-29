// Shared with GAS. Validate the complete receipt before writing any rows.
export function checkReceipt(data,p){
  const items=Array.isArray(p.Items)?p.Items:[p];
  if(!items.length)throw Error('请添加收料物料');
  const totals=new Map();
  for(const item of items){
    const qty=Number(item.Qty);
    if(!item.Item_ID||!Number.isSafeInteger(qty)||qty<=0)throw Error('请核对入库物料和数量，数量须为正整数');
    const id=item.Ref_Order_Line_ID, orderId=item.Ref_Order_ID;
    if(items.length>1&&((p.Ref_Order_Line_ID&&!id)||(p.Ref_Order_ID&&!orderId)))
      throw Error('多行入库请逐行核对采购关联，未关联行请勿继承首行单号');
    const lineId=id||p.Ref_Order_Line_ID, oid=orderId||p.Ref_Order_ID;
    if(!lineId&&!oid)continue;
    if(!['101_PO_IN','102_FREE_IN'].includes(p.Movement_Type||'101_PO_IN'))throw Error('退回入库不能计入采购到货，请先解除关联');
    const order=data.Order_Master.find(o=>o.Order_ID===oid);
    const line=data.Order_Line.find(l=>l.Order_Line_ID===lineId);
    if(!order||!['PO_SUPPLIER','PO_ADHOC'].includes(order.Order_Category)||!line||
      line.Order_ID!==oid||line.Item_ID!==item.Item_ID||
      [order.Status,line.Line_Status].some(s=>['Done','Cancelled'].includes(s))||
      [order,line].some(r=>String(r.Is_Archived).toLowerCase()==='true'))
      throw Error('采购单、明细或物料不匹配，或该行已收齐、已取消，请刷新核对');
    if(order.Partner_ID&&order.Partner_ID!==p.Partner_ID)throw Error('来料方与采购单不一致，请核对供应商');
    const total=(totals.get(lineId)||0)+qty;
    const pending=Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0);
    if(!(total<=pending))throw Error(oid+' · '+lineId+' 待收 '+pending+'，本次合计 '+total+'，请核对是否重复入库');
    totals.set(lineId,total);
  }
}

export function pendingReceipts(data){
  const orders=new Map(data.Order_Master.filter(o=>['PO_SUPPLIER','PO_ADHOC'].includes(o.Order_Category)
    && !['Done','Cancelled'].includes(o.Status)&&String(o.Is_Archived).toLowerCase()!=='true').map(o=>[o.Order_ID,o]));
  const partners=new Map(data.Partner_Master.map(p=>[p.Partner_ID,p.Partner_Name]));
  return data.Order_Line.flatMap(line=>{
    const order=orders.get(line.Order_ID), received=Number(line.Fulfilled_Qty||0);
    const remaining=Number(line.Requested_Qty)-received;
    if(!order||!(remaining>0)||['Done','Cancelled'].includes(line.Line_Status)||String(line.Is_Archived).toLowerCase()==='true')return [];
    return [{order,line,received,remaining,supplier:partners.get(order.Partner_ID)||order.Partner_ID||'未指定来料方'}];
  }).sort((a,b)=>String(a.line.Planned_Date||'9999').localeCompare(String(b.line.Planned_Date||'9999')));
}

// A fresh request can legitimately be another equal-sized delivery. Ask rather than silently suppressing it.
export function possibleRepeat(data,p){
  const tracking=String(p.Tracking_No||'').trim();
  const matching=new Set(tracking?data.Shipment_Header.filter(s=>s.Direction==='INBOUND'&&String(s.Tracking_No).trim()===tracking).map(s=>s.Shipment_ID):[]);
  const reversed=new Set(data.Inventory_Ledger.filter(r=>r.Business_Type==='REVERSAL'&&r.Related_Ledger_ID).map(r=>r.Related_Ledger_ID));
  const rows=data.Inventory_Ledger.filter(r=>Number(r.Qty_Delta)>0&&!reversed.has(r.Ledger_ID)&&
    !String(r.Notes||'').includes('[已冲销]')&&['101_PO_IN','102_FREE_IN'].includes(r.Movement_Type));
  return p.Items.find(i=>rows.some(r=>r.Item_ID===i.Item_ID&&(
    matching.has(r.Shipment_ID) ||
    ((!i.Ref_Order_Line_ID||!r.Ref_Order_Line_ID||r.Ref_Order_Line_ID===i.Ref_Order_Line_ID)&&Number(r.Qty_Delta)===i.Qty&&
     String(r.Txn_Date).slice(0,10)===p.Txn_Date)
  )));
}

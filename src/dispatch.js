import {requirementLabel} from './reservations.js?v=reserve56';
// Pure validation is also embedded in Code.gs. Keep both paths covered by the parity test.
export function dispatchRows(data, ids, quantities = {}) {
  const orders = new Map(data.Order_Master.map(o=>[o.Order_ID,o]));
  const lines = new Map(data.Order_Line.map(l=>[l.Order_Line_ID,l]));
  const items = new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
  const contacts = new Map(data.Contact_Master.map(c=>[c.Contact_ID,c]));
  const partners = new Map(data.Partner_Master.map(p=>[p.Partner_ID,p]));
  if (!ids.length || new Set(ids).size !== ids.length) throw Error('请选择有效且不重复的出货明细');
  return ids.map(id=>{
    const l = lines.get(id);
    const o = l && orders.get(l.Order_ID);
    const item = l && items.get(l.Item_ID);
    const contact = o && contacts.get(o.Contact_ID);
    const partner = o && partners.get(o.Partner_ID);
    if (!o || !item || !partner || !['SO_FORMAL','RD_SAMPLE'].includes(o.Order_Category) ||
        [o.Status,l.Line_Status].some(s=>['Cancelled','Done'].includes(s)) ||
        (o.Contact_ID && (!contact || contact.Partner_ID !== o.Partner_ID)))
      throw Error('明细 '+id+' 已关闭、非出货类型或收货资料异常，请刷新核对');
    if(l.Config_Mode==='PENDING')throw Error('配置待确认，不能生成出货单');
    const remaining = Number(l.Requested_Qty)-Number(l.Fulfilled_Qty||0);
    const qty = Number(quantities[id] ?? remaining);
    if (!Number.isSafeInteger(remaining) || !Number.isSafeInteger(qty) || qty<1 || qty>remaining)
      throw Error((item.Item_Name||id)+' 本次数量应为 1 至 '+remaining+' 的整数');
    return {id,order:o.Order_ID,partner:o.Partner_ID,contact:o.Contact_ID||'',company:partner.Partner_Name,
      recipient:[contact?.Contact_Name,contact?.Phone].filter(Boolean).join(' '),address:contact?.Shipping_Address||'',
      po:o.External_Order_No||'',project:o.Project_ID||'',dri:o.Our_DRI||'',date:l.Planned_Date||'',
      item:l.Item_ID,name:item.Item_Name,part:[l.Item_ID,item.Drawing_Number].filter(Boolean).join(' · '),spec:l.Config_Mode==='ANY'?'':requirementLabel(data,l)||l.Spec_Variant||'',unit:item.Unit||'pcs',remaining,qty};
  }).sort((a,b)=>String(a.date||'9999').localeCompare(String(b.date||'9999')) || a.id.localeCompare(b.id));
}

export function dispatchPO(value){
  return String(value||'').trim().replace(/^(?:PO\s*[·:：]\s*)+/i,'').trim();
}

export function groupDispatch(rows,byPO=false) {
  const groups=new Map();
  for(const r of rows){
    const po=dispatchPO(r.po);
    const valid=po&& !/^(?:TBD|TBA|N\/A|NA|NONE|NULL|待定|待补|暂无|无|[-—/]+)$/i.test(po);
    const key=JSON.stringify(byPO&&valid?['po',po]:[r.partner,r.contact,r.address,r.contact?'':r.order,byPO?po:'']);
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(r);
  }
  return [...groups.values()];
}

export function dispatchTotals(rows) {
  const totals=new Map();
  for(const r of rows) totals.set(r.unit,(totals.get(r.unit)||0)+r.qty);
  return [...totals].map(([unit,n])=>n+' '+unit).join('、');
}

export function eligibleLine(order,line) {
  return line.Config_Mode!=='PENDING'&&['SO_FORMAL','RD_SAMPLE'].includes(order?.Order_Category) &&
    ![order.Status,line.Line_Status].some(s=>['Done','Cancelled'].includes(s)) &&
    Number(line.Requested_Qty)>Number(line.Fulfilled_Qty||0);
}

export function businessDate(now=new Date()) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}

export function warehouseBalance(data,partner) {
  const result=new Map();
  for(const row of data.Inventory_Ledger||[]){
    if(row.Custodian_Partner_ID!==partner) continue;
    const key=JSON.stringify([row.Item_ID,row.Stock_Key??row.Lot_Spec_Tag]);
    if(!result.has(key)) result.set(key,{item:row.Item_ID,tag:row.Stock_Key??row.Lot_Spec_Tag,sent:0,used:0,lost:0,returned:0,balance:0,orders:new Set()});
    const v=result.get(key), n=Number(row.Qty_Delta);
    v.balance+=n;
    if(row.Ref_Order_ID) v.orders.add(row.Ref_Order_ID);
    if(row.Movement_Type==='501_SUB_SEND') v.sent+=n;
    if(row.Movement_Type==='502_SUB_CONSUME') v.used-=n;
    if(row.Movement_Type==='504_SUB_RETURN') v.returned-=n;
    if(row.Movement_Type==='505_SUB_LOSS') v.lost-=n;
  }
  return [...result.values()];
}

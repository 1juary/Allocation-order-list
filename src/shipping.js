// Shared with GAS. Validate the whole parcel before creating a shipment.
export function checkShipment(data,p,items){
  const linked=p.Ref_Order_ID||p.Ref_Order_Line_ID||items.some(i=>i.Ref_Order_ID||i.Ref_Order_Line_ID);
  const place=String(p.Location_Holder||items[0]?.Location_Holder||'主仓库').trim();
  const personal=place==='个人借用仓';
  const person=String(p.Holder_Person||'').trim();
  if(items.some(i=>String(i.Location_Holder||place).trim()!==place))throw Error('同一包裹只能从一个仓位发货');
  if(linked&&(place!=='主仓库'||p.Auto_Zero_In))throw Error('关联订单只允许主仓库实库存发货，请先归还主仓');
  if(personal&&(!person||p.Auto_Zero_In))throw Error('个人直发必须选择保管人，不能自动补入库');
  const requested=new Map();
  let linkedPartner='';
  for(const i of items){
    if(!i.Item_ID||!Number.isFinite(Number(i.Qty))||Number(i.Qty)<=0)throw Error('请核对发货物料和数量');
    if(linked){
      const order=data.Order_Master.find(o=>o.Order_ID===i.Ref_Order_ID);
      const line=data.Order_Line.find(l=>l.Order_Line_ID===i.Ref_Order_Line_ID);
      if(!order||!['SO_FORMAL','RD_SAMPLE'].includes(order.Order_Category)||!line||
        line.Order_ID!==order.Order_ID||line.Item_ID!==i.Item_ID||
        [order.Status,line.Line_Status].some(s=>['Cancelled','Done'].includes(s)))throw Error('请核对关联订单、明细和物料');
      if(order.PO_ID){
        const po=(data.Customer_PO||[]).find(p=>p.PO_ID===order.PO_ID);
        const poLine=(data.Customer_PO_Line||[]).find(l=>l.PO_Line_ID===line.PO_Line_ID);
        if(!po||po.Status!=='Active'||String(order.Contract_Company_ID||'')!==String(po.Company_ID||'')||
          !poLine||poLine.PO_ID!==po.PO_ID||poLine.Item_ID!==line.Item_ID||String(poLine.Line_Status||'Active')!=='Active')
          throw Error('客户 PO / TMP、契约公司或白名单已变化，请刷新核对');
      }
      const linkedCompany=String(order.Partner_ID||'');
      if(linkedCompany&&linkedPartner&&linkedPartner!==linkedCompany)throw Error('同一包裹只能合并交付对象相同的出货订单');
      if(linkedCompany)linkedPartner=linkedCompany;
      if(p.Partner_ID&&order.Partner_ID&&p.Partner_ID!==order.Partner_ID)throw Error('收件单位与订单不一致');
      const n=(requested.get(line)||0)+Number(i.Qty);
      if(n>Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0))throw Error('发货超过订单待发数量');
      requested.set(line,n);
    }
    if(personal){
      const material=data.Item_Master.find(m=>m.Item_ID===i.Item_ID);
      if(!material||material.Item_Type==='KIT'||material.Status==='Deprecated')throw Error('个人直发请选择在用实物物料');
      const lot=v=>String(v||'').trim()==='标准版'?'':String(v||'').trim();
      const key=JSON.stringify([i.Item_ID,lot(i.Lot_Spec_Tag)]);
      const available=data.Inventory_Ledger.filter(r=>r.Item_ID===i.Item_ID&&r.Location_Holder===place&&
        String(r.Holder_Person||'').trim()===person&&lot(r.Stock_Key??r.Lot_Spec_Tag)===lot(i.Lot_Spec_Tag)&&!r.Custodian_Partner_ID)
        .reduce((sum,r)=>sum+Number(r.Qty_Delta),0);
      const n=(requested.get(key)||0)+Number(i.Qty);
      if(n>available)throw Error(person+' 名下该物料批次库存不足，可发 '+available);
      requested.set(key,n);
    }
  }
  return personal?person:'';
}

// Ledger append order is the FIFO order. Reversals release the exact original sources.
export function personalAllocations(ledger,added){
  const result=[];
  const key=r=>JSON.stringify([r.Item_ID,String(r.Holder_Person||'').trim(),
    String((r.Stock_Key??r.Lot_Spec_Tag)||'').trim()==='标准版'?'':String((r.Stock_Key??r.Lot_Spec_Tag)||'').trim()]);
  const personal=r=>r.Location_Holder==='个人借用仓'&&!r.Custodian_Partner_ID;
  const targets=new Set(added.filter(personal).map(r=>r.Ledger_ID));
  if(!targets.size)return result;
  const keys=new Set(added.filter(personal).map(key));
  const pools=new Map(),uses=new Map();
  for(const r of ledger){
    if(!personal(r)||!keys.has(key(r)))continue;
    const k=key(r),qty=Number(r.Qty_Delta);
    if(!pools.has(k))pools.set(k,new Map());
    const pool=pools.get(k);
    const record=(source,n)=>{
      if(targets.has(r.Ledger_ID))result.push({Source_Ledger_ID:source,Target_Ledger_ID:r.Ledger_ID,
        Allocated_Qty:n,Allocation_Type:r.Business_Type||'PERSONAL_RETURN'});
    };
    if(qty>0){
      if(r.Related_Ledger_ID&&uses.has(r.Related_Ledger_ID)){
        const parts=uses.get(r.Related_Ledger_ID);
        if(parts.reduce((n,a)=>n+a.qty,0)!==qty)throw Error('原核销数量异常');
        for(const a of parts){
          pool.set(a.id,pool.get(a.id)+a.qty);
          record(a.id,-a.qty);
        }
        uses.delete(r.Related_Ledger_ID);
      }else pool.set(r.Ledger_ID,qty);
      continue;
    }
    const parts=[];
    let need=-qty;
    const candidates=r.Related_Ledger_ID?[[r.Related_Ledger_ID,pool.get(r.Related_Ledger_ID)]]:pool;
    for(const [id,left] of candidates){
      if(!need)break;
      if(!left)continue;
      const n=Math.min(left,need);
      pool.set(id,left-n);
      need-=n;
      parts.push({id,qty:n});
      record(id,n);
    }
    if(need)throw Error('个人领用余额不足或已被核销，请先核对原流水');
    uses.set(r.Ledger_ID,parts);
  }
  return result;
}

export function holderStock(data,person){
  return {...data,Inventory_Ledger:data.Inventory_Ledger.filter(r=>
    r.Location_Holder!=='个人借用仓'||(person&&String(r.Holder_Person||'').trim()===person))};
}

// Embedded unchanged in Code.gs. Reservations are derived from open lines, never posted as stock.
function configRequirement(data,category,line,original){
  const sales=['SO_FORMAL','RD_SAMPLE'].includes(category);
  const prior=original?.Config_Mode||'';
  const mode=line.Config_Mode??(original?prior:sales?'ANY':'');
  const id=line.Required_Variant_ID??(mode==='VARIANT'?original?.Required_Variant_ID||'':'');
  if(!['','ANY','STANDARD','VARIANT','PENDING'].includes(mode)||(!sales&&(mode||id))||
     (!mode&&sales&&(!original||prior))||typeof id!=='string'||Boolean(id)!==(mode==='VARIANT'))
    throw Error('请核对订单配置要求');
  const changed=prior!==mode||id!==(original?.Required_Variant_ID||'')||original?.Item_ID!==line.Item_ID;
  if(changed&&Number(original?.Fulfilled_Qty)>0)throw Error('已有履约记录，不能更换配置，请拆分剩余需求');
  if(id&&changed){
    const policy=(data.Item_Lot_Policy||[]).find(r=>r.Item_ID===line.Item_ID);
    if(policy?.Enabled===false||policy?.Variant_Enabled===false||
       !(data.Item_Variant||[]).some(v=>v.Item_ID===line.Item_ID&&v.Variant_ID===id&&v.Enabled===true))
      throw Error('请选择该料号已启用的配置');
  }
  return {Config_Mode:mode,Required_Variant_ID:id};
}

function configurationPool(key){
  if(!key)return '';
  if(typeof key==='string'&&key.startsWith('["')){
    let tuple;
    try{tuple=JSON.parse(key)}catch{return null}
    if(Array.isArray(tuple)&&tuple.length===4)return tuple[1]||'';
  }
  return null; // History has no evidence of standard configuration.
}

function reservationPlan(data){
  const items=new Map(),lines=new Map();
  const orders=new Map((data.Order_Master||[]).map(o=>[o.Order_ID,o]));
  function item(id){
    if(!items.has(id))items.set(id,{pools:new Map(),reserved:0,free:0,shortage:0,pending:0,demand:0,lines:new Map()});
    return items.get(id);
  }
  function pool(id,variant){
    const pools=item(id).pools;
    if(!pools.has(variant))pools.set(variant,{variant,physical:0,reserved:0,demand:0});
    return pools.get(variant);
  }
  for(const r of data.Inventory_Ledger||[]){
    if(r.Custodian_Partner_ID||(r.Location_Holder||'主仓库')!=='主仓库')continue;
    pool(r.Item_ID,configurationPool(r.Stock_Key??r.Lot_Spec_Tag)).physical+=Number(r.Qty_Delta);
  }
  const open=(data.Order_Line||[]).filter(l=>{
    const o=orders.get(l.Order_ID);
    return o&&!o.Is_Archived&&['SO_FORMAL','RD_SAMPLE'].includes(o.Order_Category)&&
      ![l.Line_Status,o.Status].some(s=>['Done','Cancelled'].includes(s))&&Number(l.Requested_Qty)>Number(l.Fulfilled_Qty||0);
  }).sort((a,b)=>{
    const left=String(a.Order_Line_ID),right=String(b.Order_Line_ID);
    const seq=id=>/^OL-\d+$/.test(id)?Number(id.slice(3)):Number.MAX_SAFE_INTEGER;
    return seq(left)-seq(right)||(left<right?-1:left>right?1:0);
  });
  for(const l of open){
    const x=item(l.Item_ID),mode=l.Config_Mode||'ANY',need=Number(l.Requested_Qty)-Number(l.Fulfilled_Qty||0);
    const variant=mode==='STANDARD'?'':mode==='VARIANT'?l.Required_Variant_ID:undefined;
    const entry={item:l.Item_ID,mode,need,variant,reserved:0,available:0};
    if(mode==='STANDARD'||mode==='VARIANT'){
      if(mode==='VARIANT'&&!variant)throw Error('订单缺少指定配置，请核对 '+l.Order_Line_ID);
      const p=pool(l.Item_ID,variant);
      entry.reserved=Math.min(need,Math.max(0,p.physical-p.reserved));
      p.reserved+=entry.reserved;
      p.demand+=need;
      x.reserved+=entry.reserved;
      x.shortage+=need-entry.reserved;
    }else if(mode==='PENDING')x.pending+=need;
    else if(mode!=='ANY')throw Error('未知订单配置要求');
    x.demand+=need;
    lines.set(l.Order_Line_ID,entry);
    x.lines.set(l.Order_Line_ID,entry);
  }
  for(const x of items.values()){
    for(const p of x.pools.values())x.free+=Math.max(0,p.physical-p.reserved);
    for(const l of x.lines.values())l.available=l.mode==='ANY'?x.free:l.reserved;
  }
  function allowance(id,key,lineId){
    const x=items.get(id),l=lines.get(lineId),v=configurationPool(key);
    if(l&&(l.item!==id||l.mode==='PENDING'||l.variant!==undefined&&v!==l.variant))return 0;
    if(l?.variant!==undefined)return l.reserved;
    const p=x?.pools.get(v);
    return Math.max(0,(p?.physical||0)-(p?.reserved||0));
  }
  return {items,lines,allowance};
}

function checkReservations(data,rows){
  const plan=reservationPlan(data),used=new Map();
  for(const r of rows){
    if(r.Custodian_Partner_ID||(r.Location_Holder||'主仓库')!=='主仓库'||!(r.Qty_Delta<0))continue;
    const key=r.Stock_Key??r.Lot_Spec_Tag??'',v=configurationPool(key);
    const lid=r.Movement_Type==='201_DIRECT_OUT'&&r.Business_Type!=='REVERSAL'?r.Ref_Order_Line_ID:'';
    const l=plan.lines.get(lid);
    if(l?.mode==='PENDING')throw Error('订单配置待确认，暂不能发货');
    if(l&&l.variant!==undefined&&l.variant!==v)throw Error('所选库存与订单指定配置不符');
    const x=plan.items.get(r.Item_ID);
    if(!x?.reserved&&l?.variant===undefined)continue;
    const bucket=JSON.stringify([r.Item_ID,v,l?.variant!==undefined?lid:'']);
    const n=(used.get(bucket)||0)-Number(r.Qty_Delta);
    if(n>plan.allowance(r.Item_ID,key,lid))throw Error('配置可用库存不足，请核对订单预留及本次合计数量');
    used.set(bucket,n);
  }
}
export {configRequirement,configurationPool,reservationPlan,checkReservations};

export function requirementLabel(data,line){
  if(!line.Config_Mode)return '';
  const variant=(data.Item_Variant||[]).find(v=>v.Variant_ID===line.Required_Variant_ID&&v.Item_ID===line.Item_ID);
  return ({ANY:'不限配置',STANDARD:'指定标准',PENDING:'待确认',VARIANT:variant?[variant.Name,variant.Parameter].filter(Boolean).join(' '):'配置待核对'})[line.Config_Mode];
}

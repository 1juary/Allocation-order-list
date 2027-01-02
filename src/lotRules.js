// Shared between the demo and the GAS handler. Keep the embedded copy identical.
function planLotCatalog(data,p,actor,newId){
  const requireOk=(ok,message)=>{if(!ok)throw Error(message)};
  const clean=v=>String(v??'').trim();
  const canonical=v=>clean(v).normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
  function field(key,required=false){
    const v=clean(p[key]);
    requireOk(!required||v,'请填写 '+key);
    requireOk(v.length<=160,'字段过长：'+key);
    return v;
  }
  const id=field('Item_ID',true);
  const item=data.Item_Master.find(r=>r.Item_ID===id);
  requireOk(item&&item.Item_Type!=='KIT'&&item.Status!=='Deprecated'&&!item.Is_Archived,'请选择有效实物料号');
  const employee=key=>data.Employee_Master.some(r=>r.Employee_ID===key&&r.Status==='Active'&&!r.Is_Archived);
  requireOk(actor&&employee(actor.id),'需要有效员工身份');
  const own=table=>(data[table]||[]).filter(r=>r.Item_ID===id);
  const policy=own('Item_Lot_Policy')[0];
  const designer=actor?.testOpen===true||(policy&&[policy.Designer_ID,policy.Delegate_ID].includes(actor.id));
  const plans=[];
  const emit=(table,fields)=>{
    const row={...fields,Item_ID:id,Operator_ID:actor.id};
    plans.push({table,row});
    return row;
  };
  const version=row=>requireOk(Number(p.Record_Version||0)===Number(row?.Record_Version||0),'记录已变化，请刷新重试');
  const enabled=p.Enabled===undefined?true:p.Enabled;
  requireOk(typeof enabled==='boolean','Enabled 必须为布尔值');
  requireOk(p.Is_Default===undefined||typeof p.Is_Default==='boolean','Is_Default 必须为布尔值');
  if(p.op==='policy'){
    requireOk(actor.admin,'仅批次管理员可以指定设计者');
    version(policy);
    const owner=field('Designer_ID',true),delegate=field('Delegate_ID');
    requireOk(employee(owner)&&(!delegate||employee(delegate)&&delegate!==owner),'请选择有效且不同的设计者和代理');
    const flag=name=>{
      if(p[name]!==undefined&&typeof p[name]!=='boolean')requireOk(false,name+' 必须为布尔值');
      return p[name]===undefined?(policy&&policy[name]!==undefined?policy[name]!==false:true):p[name];
    };
    emit('Item_Lot_Policy',{Designer_ID:owner,Delegate_ID:delegate,Enabled:enabled,
      Variant_Enabled:flag('Variant_Enabled'),Source_Enabled:flag('Source_Enabled'),Lot_Enabled:flag('Lot_Enabled'),Note_Enabled:flag('Note_Enabled')});
    return plans;
  }
  // Revoking a mistaken registration remains available while new maintenance is paused.
  if(p.op==='voidLink'){
    requireOk(actor.warehouse,'仅仓库登记员可撤销批次关联');
    const link=own('Lot_Ledger_Link').find(r=>r.Link_ID===p.Link_ID&&r.Enabled);
    requireOk(link,'批次关联已撤销或不存在');
    version(link);
    emit('Lot_Ledger_Link',{...link,Enabled:false,Void_Reason:field('Void_Reason',true)});
    return plans;
  }
  requireOk(policy?.Enabled,'请先由管理员指定设计者并开启批次管理');
  if(p.op==='variants'){
    requireOk(designer,'仅设计者或指定代理可维护配置选项');
    requireOk(Array.isArray(p.Options)&&p.Options.length>0&&p.Options.length<=50,'请每行填写一个配置选项，最多 50 项');
    const existing=own('Item_Variant'),seen=new Set();
    for(const raw of p.Options){
      requireOk(typeof raw==='string','配置选项必须是文字');
      const name=clean(raw);requireOk(name&&name.length<=160,'配置选项名称不能为空且不能超过 160 字符');
      const key=canonical(name);requireOk(!seen.has(key)&&!existing.some(r=>canonical(r.Name)===key),'配置选项重复：'+name);
      seen.add(key);
      emit('Item_Variant',{Variant_ID:newId('VAR'),Name:name,Parameter:'',Is_Default:false,Enabled:true});
    }
    return plans;
  }
  if(p.op==='variant'||p.op==='source'){
    const variant=p.op==='variant';
    const table=variant?'Item_Variant':'Item_Approved_Source',key=variant?'Variant_ID':'Source_ID';
    const rows=own(table),old=rows.find(r=>r[key]===p[key]);
    requireOk(!p[key]||old,'记录不属于该料号');
    requireOk(designer||(!variant&&actor.warehouse&&!old),'仅设计者或指定代理可维护规格和批准来源');
    version(old);
    const fields={[key]:old?.[key]||newId(variant?'VAR':'SRC'),Enabled:enabled};
    if(variant){
      const name=field('Name',true),parameter=field('Parameter');
      requireOk(!rows.some(r=>r!==old&&canonical(r.Name)===canonical(name)),'该料号已有同名规格，请检查停用记录');
      const standard=enabled&&p.Is_Default===true;
      requireOk(!standard||!rows.some(r=>r!==old&&r.Enabled&&r.Is_Default),'请先取消原默认规格');
      if(old&&own('Lot_Ledger_Link').some(r=>r.Variant_ID===old.Variant_ID))
        requireOk(parameter===old.Parameter,'已登记批次的参数不可改写，请新增配置');
      emit(table,{...fields,Name:name,Parameter:parameter,Is_Default:standard});
    }else{
      // Approval may omit the identity and keep it unchanged; any supplied change is rejected below.
      const partner=field('Partner_ID',!old),maker=field('Manufacturer'),part=field('Vendor_Part');
      requireOk(partner||!old||partner===old.Partner_ID,'来源身份不可改写，请新增来源');
      const identity={Partner_ID:partner||old?.Partner_ID||'',Manufacturer:maker||old?.Manufacturer||'',Vendor_Part:part||old?.Vendor_Part||''};
      requireOk(data.Partner_Master.some(r=>r.Partner_ID===identity.Partner_ID&&['Supplier','Both'].includes(r.Partner_Type)&&!r.Is_Archived),'请选择有效供应商');
      const same=r=>r.Partner_ID===identity.Partner_ID&&canonical(r.Manufacturer)===canonical(identity.Manufacturer)&&canonical(r.Vendor_Part)===canonical(identity.Vendor_Part);
      requireOk(!rows.some(r=>r!==old&&same(r)),'该来源已登记');
      requireOk(!old||same(old),'来源身份不可改写，请新增来源');
      emit(table,{...fields,Partner_ID:identity.Partner_ID,Manufacturer:identity.Manufacturer,Vendor_Part:identity.Vendor_Part,
        Approval:designer?'APPROVED':'PENDING',Enabled:!!designer&&enabled});
    }
    return plans;
  }
  requireOk(actor.warehouse,'仅仓库登记员可登记批次');
  const links=own('Lot_Ledger_Link');
  requireOk(p.op==='lot','未知批次操作');
  const variant=own('Item_Variant').find(r=>r.Variant_ID===p.Variant_ID&&r.Enabled);
  requireOk(variant,'请选择本料号启用的规格');
  const src=data.Inventory_Ledger.find(r=>r.Ledger_ID===p.Ledger_ID&&r.Item_ID===id);
  const production=['302_ASSY_PRODUCE','604_PROD_IN'].includes(src?.Movement_Type);
  requireOk(src&&src.Qty_Delta>0&&src.Location_Holder!=='报废仓'&&!src.Custodian_Partner_ID&&
    (production||['101_PO_IN','102_FREE_IN','503_SUB_RECEIVE'].includes(src.Movement_Type))&&
    src.Business_Type!=='REVERSAL'&&!String(src.Notes||'').includes('[已冲销]')&&
    !data.Inventory_Ledger.some(r=>r.Business_Type==='REVERSAL'&&r.Related_Ledger_ID===src.Ledger_ID),'只能登记本料号未冲销的实收入库凭证');
  const source=production?'':field('Source_ID',true);
  if(!production){
    const s=own('Item_Approved_Source').find(r=>r.Source_ID===source&&r.Enabled&&r.Approval==='APPROVED');
    requireOk(s,'请选择本料号已批准的来源');
    const order=data.Order_Master.find(r=>r.Order_ID===src.Ref_Order_ID);
    if(order?.Partner_ID&&['PO_SUPPLIER','PO_ADHOC','SUBCONTRACT'].includes(order.Order_Category))
      requireOk(order.Partner_ID===s.Partner_ID,'来源与采购或委外订单不符');
  }
  const qty=Number(p.Qty),batch=field('Vendor_Lot',true),quality=field('Quality',true);
  requireOk(['PENDING','PASS','HOLD'].includes(quality),'请选择初检状态');
  const used=links.filter(r=>r.Enabled&&r.Ledger_ID===src.Ledger_ID);
  requireOk(Number.isSafeInteger(qty)&&qty>0&&qty+used.reduce((n,r)=>n+Number(r.Qty),0)<=src.Qty_Delta,'数量超出原凭证未登记余额');
  const lot=own('Lot_Master').find(r=>r.Origin===(production?'MAKE':'BUY')&&r.Source_ID===source&&canonical(r.Vendor_Lot)===canonical(batch));
  const lotId=lot?.Lot_ID||newId('LOT');
  requireOk(!used.some(r=>r.Lot_ID===lotId&&r.Variant_ID===variant.Variant_ID),'同凭证、批次、配置已登记，请先撤销错误关联');
  if(!lot)emit('Lot_Master',{Lot_ID:lotId,Origin:production?'MAKE':'BUY',Source_ID:source,Vendor_Lot:batch});
  emit('Lot_Ledger_Link',{Link_ID:newId('LL'),Lot_ID:lotId,Ledger_ID:src.Ledger_ID,Variant_ID:variant.Variant_ID,Source_ID:source,
    Qty:qty,Quality:quality,Receipt_Date:src.Txn_Date||'',Original_Tag:src.Lot_Spec_Tag||'',Enabled:true,Void_Reason:''});
  return plans;
}
export {planLotCatalog};

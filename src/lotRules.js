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
  requireOk(policy?.Enabled,'请先由管理员指定设计者并开启批次管理');
  if(p.op==='variants'){
    requireOk(designer,'仅设计者或指定代理可维护配置选项');
    const fieldName=field('Name',true);
    requireOk(Array.isArray(p.Options)&&p.Options.length>0&&p.Options.length<=50,'请至少填写一个参数值，最多 50 项');
    const existing=own('Item_Variant'),seen=new Set(),fieldKey=canonical(fieldName);
    requireOk(!existing.some(r=>r.Enabled!==false&&canonical(r.Name)!==fieldKey),'同一料号只支持一个配置字段名称；如需更换，请先停用原字段下的选项');
    for(const raw of p.Options){
      requireOk(typeof raw==='string','参数值必须是文字');
      const value=clean(raw);requireOk(value&&value.length<=160,'参数值不能为空且不能超过 160 字符');
      const key=canonical(value);requireOk(!seen.has(key)&&!existing.some(r=>canonical(r.Name)===fieldKey&&canonical(r.Parameter)===key),'配置字段「'+fieldName+'」下已有相同参数：'+value);
      seen.add(key);
      emit('Item_Variant',{Variant_ID:newId('VAR'),Name:fieldName,Parameter:value,Is_Default:false,Enabled:true});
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
      const name=field('Name',true),parameter=field('Parameter',true);
      requireOk(!rows.some(r=>r!==old&&r.Enabled!==false&&canonical(r.Name)!==canonical(name)),'同一料号只支持一个配置字段名称；请继续使用现有字段，或先停用旧字段下的选项');
      requireOk(!rows.some(r=>r!==old&&canonical(r.Name)===canonical(name)&&canonical(r.Parameter)===canonical(parameter)),'该配置字段下已有相同参数，请检查停用记录');
      if(old&&(own('Lot_Ledger_Link').some(r=>r.Variant_ID===old.Variant_ID)||own('Order_Line').some(r=>r.Required_Variant_ID===old.Variant_ID)))
        requireOk(parameter===old.Parameter&&name===old.Name,'已登记批次或已被订单引用的配置字段和参数不可改写，请新增选项');
      emit(table,{...fields,Name:name,Parameter:parameter,Is_Default:false});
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
  throw Error('未知批次操作，批次关联只能随入库创建');
}
export {planLotCatalog};

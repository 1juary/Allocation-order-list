const isOptional=row=>row?.Is_Optional===true||String(row?.Is_Optional||'').toLowerCase()==='true';

export function isUsableFrozenRecipe(recipe){
  return Array.isArray(recipe)&&recipe.length>0&&recipe.every(row=>Number.isSafeInteger(Number(row.Qty_Per_Unit))&&Number(row.Qty_Per_Unit)>=1&&['COMPANY','SUPPLIER'].includes(row.Supply_Mode||'COMPANY'))&&recipe.some(row=>!isOptional(row)&&(row.Supply_Mode||'COMPANY')==='COMPANY');
}

export function recipeLinesForItem(data,itemId){
  return (data?.BOM_Recipe||[]).filter(row=>row.Parent_Item_ID===itemId);
}

export function subcontractEligibility(data,itemId){
  const item=(data?.Item_Master||[]).find(row=>row.Item_ID===itemId);
  if(!item)return {ok:false,code:'ITEM_NOT_FOUND',message:'加工成品不存在，请重新选择'};
  if(item.Item_Type==='KIT')return {ok:false,code:'KIT_NOT_REAL',message:'虚拟材料包不能作为委外加工成品'};
  if(item.Status==='Deprecated')return {ok:false,code:'DEPRECATED',message:'已停用物料不能新建委外加工单'};
  const recipe=recipeLinesForItem(data,itemId);
  if(!recipe.length)return {ok:false,code:'NO_RECIPE',message:`${item.Item_Name||itemId} 尚未配置 BOM，不能作为委外加工成品`};
  const invalid=recipe.some(row=>!Number.isSafeInteger(Number(row.Qty_Per_Unit))||Number(row.Qty_Per_Unit)<1||!['COMPANY','SUPPLIER'].includes(row.Supply_Mode||'COMPANY'));
  if(invalid)return {ok:false,code:'INVALID_RECIPE',message:`${item.Item_Name||itemId} 的 BOM 数量或供料方式异常，请先修正配方`};
  const companyMandatory=recipe.filter(row=>!isOptional(row)&&(row.Supply_Mode||'COMPANY')==='COMPANY');
  if(!companyMandatory.length)return {ok:false,code:'NO_COMPANY_PART',message:`${item.Item_Name||itemId} 的配方没有我司供料必选件，不能按委外发料办理`};
  return {ok:true,item,recipe,companyMandatory,optional:recipe.filter(isOptional),supplier:recipe.filter(row=>(row.Supply_Mode||'COMPANY')==='SUPPLIER')};
}

export function eligibleSubcontractItems(data){
  return (data?.Item_Master||[]).filter(item=>subcontractEligibility(data,item.Item_ID).ok);
}

export function describeFrozenRecipe(eligibility, data = null){
  if(!eligibility?.ok)return '';
  const nameOf = id => (data?.Item_Master || []).find(i => i.Item_ID === id)?.Item_Name || id;
  const part=row=>`${nameOf(row.Child_Item_ID)} × ${row.Qty_Per_Unit}${isOptional(row)?'（选配不自动扣）':row.Supply_Mode==='SUPPLIER'?'（供应商自备）':''}`;
  return `将冻结：${eligibility.companyMandatory.map(part).join('、')}`+(eligibility.optional.length?`；选配：${eligibility.optional.map(part).join('、')}`:'')+(eligibility.supplier.length?`；供应商自备：${eligibility.supplier.map(part).join('、')}`:'');
}

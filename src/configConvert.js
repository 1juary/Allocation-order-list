import {stockDimensions,stockSelection,stockBalances,stockPosition} from './stockDimensions.js?v=reserve56';
import {checkReservations} from './reservations.js?v=reserve56';

// Embedded unchanged in Code.gs. Same-item, same-source/lot configuration conversion.
function planConfigConvert(data,p,groupId){
  const itemId=String(p.Item_ID||'').trim();
  const item=(data.Item_Master||[]).find(r=>r.Item_ID===itemId);
  if(!item||item.Item_Type==='KIT'||item.Status==='Deprecated'||String(item.Is_Archived).toLowerCase()==='true')
    throw Error('请选择有效的实物料号');
  const policy=(data.Item_Lot_Policy||[]).find(r=>r.Item_ID===itemId);
  if(policy?.Enabled===false||policy?.Variant_Enabled===false)
    throw Error('该料号未开启配置管理，不能执行配置转换');
  const location=String(p.Location_Holder||'主仓库').trim();
  if(!['主仓库','实验室'].includes(location))
    throw Error('配置转换仅支持在主仓库或实验室执行');
  const qty=Number(p.Qty);
  if(!Number.isSafeInteger(qty)||qty<=0)throw Error('转换数量必须为正整数');
  const operator=String(p.Operator_Person||'').trim();
  const reviewer=String(p.Reviewer_Person||'').trim();
  const reason=String(p.Reason||p.Notes||'').trim();
  if(!operator)throw Error('请填写操作人');
  if(!reviewer)throw Error('请填写复核人');
  if(operator===reviewer)throw Error('操作人与复核人不能为同一人');
  if(!reason)throw Error('请填写转换原因');

  const fromKey=stockSelection(p);
  const isHistorical=fromKey==='历史未分类';
  let fromVariant=isHistorical?'__HIST__':'',sourceId='',lotId='';
  if(fromKey&&!isHistorical){
    let tuple;
    try{tuple=JSON.parse(fromKey)}catch{throw Error('原库存记录无效，请重新选择')}
    if(!Array.isArray(tuple)||tuple.length!==4||tuple[0]!==itemId)
      throw Error('原库存记录与当前料号不符');
    [,fromVariant,sourceId,lotId]=tuple;
  }
  const targetVariant=String(p.Target_Variant_ID||'').trim();
  if(targetVariant===fromVariant)throw Error('目标配置与原配置相同，无需转换');
  if(targetVariant){
    const v=(data.Item_Variant||[]).find(r=>r.Item_ID===itemId&&r.Variant_ID===targetVariant&&r.Enabled===true);
    if(!v)throw Error('目标配置不存在或已停用');
  }
  const sourceLedgerId=String(p.Source_Ledger_ID||'').trim();
  if(sourceLedgerId){
    const src=(data.Inventory_Ledger||[]).find(r=>r.Ledger_ID===sourceLedgerId);
    if(!src||src.Item_ID!==itemId)throw Error('来源凭证与当前料号不符');
  }

  stockDimensions(data);
  const balance=stockBalances(data.Inventory_Ledger||[]);
  const posKey=stockPosition({Item_ID:itemId,Location_Holder:location,Stock_Key:fromKey});
  const available=balance.get(posKey)||0;
  if(qty>available)throw Error(`当前仓位该批次原配置余额不足（可用 ${available}）`);

  const toKey=targetVariant||sourceId||lotId?JSON.stringify([itemId,targetVariant,sourceId,lotId]):'';
  const txnDate=String(p.Txn_Date||'').trim();
  const noteBase=`复核:${reviewer} | 原因:${reason}`;
  const outRow={
    Txn_Date:txnDate,Movement_Type:'403_CONFIG_CONVERT',Business_Type:'CONFIG_CONVERT',
    Movement_Group_ID:groupId,Item_ID:itemId,Stock_Key:fromKey,Lot_Spec_Tag:'',
    Qty_Delta:-qty,Location_Holder:location,Operator_Person:operator,Holder_Person:'',
    Related_Ledger_ID:sourceLedgerId,Source_Channel:'配置转换',
    Notes:`配置转换转出 | ${noteBase}`,
    _link:isHistorical?null:{Variant_ID:fromVariant,Source_ID:sourceId,Lot_ID:lotId}
  };
  const inRow={
    Txn_Date:txnDate,Movement_Type:'403_CONFIG_CONVERT',Business_Type:'CONFIG_CONVERT',
    Movement_Group_ID:groupId,Item_ID:itemId,Stock_Key:toKey,Lot_Spec_Tag:'',
    Qty_Delta:qty,Location_Holder:location,Operator_Person:operator,Holder_Person:'',
    Related_Ledger_ID:sourceLedgerId,Source_Channel:'配置转换',
    Notes:`配置转换转入 | ${noteBase}`,
    _link:{Variant_ID:targetVariant,Source_ID:sourceId,Lot_ID:lotId}
  };
  checkReservations(data,[outRow]);
  return {rows:[outRow,inRow],fromKey,toKey};
}

export {planConfigConvert};

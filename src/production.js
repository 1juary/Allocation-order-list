import {finishRecipe} from './finish.js';
// Shared with Code.gs. Production balances belong to one order line and lot.
export function productionLines(data,order){
  const loc=order.Production_Location||'产线仓';
  const ledger=data.Inventory_Ledger;
  return data.Order_Line.filter(l=>l.Order_ID===order.Order_ID&&l.Line_Status!=='Cancelled').map(l=>{
    const history=ledger.filter(r=>r.Ref_Order_ID===order.Order_ID&&r.Ref_Order_Line_ID===l.Order_Line_ID&&r.Location_Holder===loc);
    const sum=code=>history.filter(r=>r.Movement_Type.startsWith(code)).reduce((n,r)=>n+Number(r.Qty_Delta),0);
    const issued=sum('601'),returned=-sum('602'),used=-sum('603'),lost=-sum('605');
    const clean=v=>{const s=String(v??'').trim();return s==='标准版'?'':s};
    const lots=new Map();
    for(const r of history){const t=clean(r.Stock_Key??r.Lot_Spec_Tag);lots.set(t,(lots.get(t)||0)+Number(r.Qty_Delta));}
    const stock=new Map();
    for(const r of ledger)if(r.Item_ID===l.Item_ID&&(r.Location_Holder||'主仓库')==='主仓库'&&!r.Custodian_Partner_ID){
      const tag=clean(r.Stock_Key??r.Lot_Spec_Tag);
      stock.set(tag,(stock.get(tag)||0)+Number(r.Qty_Delta));
    }
    return {line:l,stock,lots,issued,returned,used,lost,left:issued-returned-used-lost};
  });
}

export function planProduction(data,p,group){
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  const valid=n=>Number.isSafeInteger(n)&&n>0;
  const o=data.Order_Master.find(x=>x.Order_ID===p.order);
  check(o?.Order_Category==='PRODUCTION'&&!['Cancelled','Done'].includes(o.Status),'生产单已关闭或不存在');
  const loc=o.Production_Location||'产线仓';
  check(loc.startsWith('产线仓')&&!loc.includes('实验室'),'产线仓位异常');
  check(group&&/^\d{4}-\d\d-\d\d$/.test(p.date)&&Number.isFinite(Date.parse(p.date))&&new Date(p.date).toISOString().startsWith(p.date),'请检查业务日期');
  const lines=productionLines(data,o);
  check(lines.length&&lines.every(x=>x.issued===Number(x.line.Fulfilled_Qty||0)&&x.left>=0),'领用记录不一致，请先核对');
  if(p.op==='supplement'){
    check(lines.some(x=>x.issued),'请先登记首次领料');
    check(String(p.notes||'').trim(),'请填写补料原因');
    check(Array.isArray(p.items)&&p.items.length,'请添加补料明细');
    let next=0;
    for(const line of data.Order_Line){
      const match=/^OL-(\d+)$/.exec(line.Order_Line_ID);
      if(match) next=Math.max(next,Number(match[1]));
    }
    check(Number.isSafeInteger(next+p.items.length),'明细编号超出范围');
    const additions=[],seenItems=new Set();
    const issueItems=p.items.map(({item,qty,tag})=>{
      const material=data.Item_Master.find(i=>i.Item_ID===item);
      check(material&&material.Status!=='Deprecated'&&material.Item_Type!=='KIT','请选择有效实物物料');
      check(valid(Number(qty)),'补料数量必须为正整数');
      check(!lines.some(x=>x.line.Item_ID===item&&x.issued<Number(x.line.Requested_Qty)),item+' 尚有计划未领，请先登记领料');
      const key=JSON.stringify([item,String(tag||'').trim()]);
      check(!seenItems.has(key),'相同物料和批次请合并补料');
      seenItems.add(key);
      const line='OL-'+String(++next).padStart(3,'0');
      const originals=lines.filter(x=>x.line.Item_ID===item&&x.line.Line_Type!=='SUPPLEMENT'&&
        !String(x.line.Notes||'').startsWith('【生产补料】'));
      const parent=originals.length===1?originals[0].line.Order_Line_ID:'';
      additions.push({Line_Type:'SUPPLEMENT',Parent_Order_Line_ID:parent,Order_ID:o.Order_ID,Order_Line_ID:line,Item_ID:item,Spec_Variant:String(tag||'').trim(),Requested_Qty:Number(qty),
        Fulfilled_Qty:0,Line_Status:'Open',Planned_Date:p.date,Notes:'【生产补料】'+String(p.notes).trim()});
      return {line,qty,tag};
    });
    const staged={...data,Order_Line:data.Order_Line.concat(additions)};
    const plan=planProduction(staged,{...p,op:'issue',items:issueItems},group);
    for(const row of plan.rows){
      row.Source_Channel='生产补料';
      row.Business_Type='PRODUCTION_SUPPLEMENT';
      row.Reason_Code=lines.some(x=>x.line.Item_ID===row.Item_ID)?'EXTRA_QTY':'ADDED_ITEM';
    }
    for(const line of additions)Object.assign(line,plan.updates.find(u=>u.id===line.Order_Line_ID).patch);
    return {...plan,additions,updates:[]};
  }
  if(p.op==='undoReturn'){
    check(p.sourceGroup&&p.sourceGroup!==group&&String(p.notes||'').trim(),'请选择退料批次并填写撤销原因');
    const original=data.Inventory_Ledger.filter(r=>r.Ref_Order_ID===o.Order_ID&&
      r.Movement_Group_ID===p.sourceGroup&&r.Movement_Type==='602_PROD_RETURN');
    const debits=original.filter(r=>r.Location_Holder===loc&&Number(r.Qty_Delta)<0);
    check(debits.length&&original.length===2*debits.length,'本单退料记录不完整或不支持撤销');
    const linked=new Set(data.Inventory_Ledger.map(r=>r.Related_Ledger_ID).filter(Boolean));
    const matched=new Set(),taken=new Map();
    for(const r of original){
      check(r.Ledger_ID&&!r.Related_Ledger_ID&&!linked.has(r.Ledger_ID),'该退料已撤销或存在关联流水');
    }
    for(const r of debits){
      const qty=-Number(r.Qty_Delta),tag=String((r.Stock_Key??r.Lot_Spec_Tag)||'').trim();
      const x=lines.find(x=>x.line.Order_Line_ID===r.Ref_Order_Line_ID&&x.line.Item_ID===r.Item_ID);
      const pair=original.find(t=>!matched.has(t)&&t.Location_Holder==='主仓库'&&
        t.Item_ID===r.Item_ID&&t.Ref_Order_Line_ID===r.Ref_Order_Line_ID&&
        String((t.Stock_Key??t.Lot_Spec_Tag)||'').trim()===tag&&Number(t.Qty_Delta)===qty);
      check(pair&&x&&valid(qty),'无法匹配原退料明细');
      matched.add(pair);
      const key=JSON.stringify([r.Item_ID,tag]);
      taken.set(key,(taken.get(key)||0)+qty);
      check(taken.get(key)<=(x.stock.get(tag)||0),r.Item_ID+' 主仓原批次不足，无法撤销整批退料');
    }
    const rows=original.map(r=>({Movement_Type:r.Movement_Type,Item_ID:r.Item_ID,Lot_Spec_Tag:r.Stock_Key??r.Lot_Spec_Tag,
      Qty_Delta:-Number(r.Qty_Delta),Location_Holder:r.Location_Holder,Ref_Order_ID:o.Order_ID,
      Ref_Order_Line_ID:r.Ref_Order_Line_ID,Movement_Group_ID:group,Related_Ledger_ID:r.Ledger_ID,
      Business_Type:'PRODUCTION_RETURN_REVERSAL',Reason_Code:'CORRECTION',Source_Channel:'撤销生产退料',Txn_Date:p.date,Notes:String(p.notes).trim()}));
    return {rows,updates:[],order:{Status:'Partial',Production_Status:o.Production_Status}};
  }
  if(p.op==='finishReturn'){
    check(Array.isArray(p.returns),'缺少本次退料明细');
    const plan=planProduction(data,{...p,op:'finish'},group);
    const {parts}=finishRecipe(data,lines,p.output);
    for(const [id,per] of parts){
      const used=-plan.rows.filter(r=>r.Movement_Type==='603_PROD_USE'&&r.Item_ID===id).reduce((sum,r)=>sum+r.Qty_Delta,0);
      check(used>=per*Number(p.qty),id+' 耗料不足，请按最新配方重新计算');
    }
    if(p.returns.length){
      const staged={...data,Inventory_Ledger:data.Inventory_Ledger.concat(plan.rows)};
      const back=planProduction(staged,{...p,op:'return',items:p.returns},group);
      plan.rows.push(...back.rows);
    }
    return plan;
  }
  const rows=[],updates=[],taken=new Map(),seen=new Set();
  function move(type,item,qty,place,tag,line=''){
    const business={issue:'PRODUCTION_ISSUE',return:'PRODUCTION_RETURN',loss:'PRODUCTION_LOSS'};
    rows.push({Business_Type:business[p.op]||type,Reason_Code:p.op==='loss'?'LOSS':'',Movement_Type:type,Item_ID:item,Lot_Spec_Tag:tag,Qty_Delta:qty,Location_Holder:place,
      Movement_Group_ID:group,Ref_Order_ID:o.Order_ID,Ref_Order_Line_ID:line,Txn_Date:p.date,
      Source_Channel:'生产管理',Notes:String(p.notes||'').trim()});
  }
  const items=p.items||[];
  check(['issue','return','finish','loss','close'].includes(p.op),'未知生产业务');
  if(p.op==='close'){
    check(!items.length&&lines.some(x=>x.issued)&&lines.every(x=>!x.left),'请先领料并处理全部产线余料');
    check(lines.every(x=>x.issued===Number(x.line.Requested_Qty))||String(p.notes||'').trim(),'未领齐结案请注明原因');
    return {rows,updates,order:{Status:'Done',Production_Status:'已结案',Closed_Date:p.date,
      Purpose_Background:[o.Purpose_Background,p.notes?'结案说明：'+p.notes:''].filter(Boolean).join('\n')}};
  }
  check(items.length,'请填写本次物料数量');
  if(p.op==='loss')check(String(p.notes||'').trim(),'请填写损耗原因');
  const clean=v=>{const s=String(v??'').trim();return s==='标准版'?'':s};
  for(const item of items){
    const x=lines.find(r=>r.line.Order_Line_ID===item.line);
    const qty=Number(item.qty),tag=clean(item.tag);
    check(x&&valid(qty),'明细或数量无效');
    const id=x.line.Item_ID;
    const key=JSON.stringify([item.line,tag]);
    check(!seen.has(key),'同一明细同一批次请合并数量');seen.add(key);
    const add=(type,n,place)=>move(type,id,n,place,tag,item.line);
    if(p.op==='issue'){
      const stockKey=JSON.stringify([id,tag]);
      const n=(taken.get(stockKey)||0)+qty;taken.set(stockKey,n);
      check(n<=(x.stock.get(tag)||0),id+' 主仓对应批次库存不足');
      x.issued+=qty;
      check(x.issued<=Number(x.line.Requested_Qty),id+' 超过待领数量');
      add('601_PROD_ISSUE',-qty,'主仓库');add('601_PROD_ISSUE',qty,loc);
    }else{
      check(qty<=(x.lots.get(tag)||0),id+' 超过本单本批次产线余量');
      if(p.op==='return'){add('602_PROD_RETURN',-qty,loc);add('602_PROD_RETURN',qty,'主仓库')}
      else add(p.op==='finish'?'603_PROD_USE':'605_PROD_LOSS',-qty,loc);
    }
  }
  if(p.op==='finish'){
    const output=data.Item_Master.find(i=>i.Item_ID===p.output);
    check(output&&['FG','SEMI'].includes(output.Item_Type)&&output.Status!=='Deprecated'&&valid(Number(p.qty)),'请选择有效的半成品或成品及数量');
    check(!rows.some(r=>r.Item_ID===p.output),'产出物料不能与本次耗料相同');
    move('604_PROD_IN',p.output,Number(p.qty),'主仓库',clean(p.tag));
  }
  if(p.op==='issue')for(const x of lines)if(x.issued!==Number(x.line.Fulfilled_Qty||0)){
    updates.push({id:x.line.Order_Line_ID,patch:{Fulfilled_Qty:x.issued,Line_Status:x.issued===Number(x.line.Requested_Qty)?'Done':'Partial'}});
  }
  return {rows,updates,order:{Status:'Partial',Production_Status:lines.every(x=>x.issued===Number(x.line.Requested_Qty))?'已领齐':'部分领料'}};
}

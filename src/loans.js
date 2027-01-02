import {personalAllocations} from './shipping.js?v=reserve56';
function validLoanDate(v){
  return /^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
}
function loanFields(p){
  const type=p.Loan_Type, due=p.Expected_Return_Date||'', purpose=String(p.Loan_Purpose||'').trim();
  if(!['TEMPORARY','LONG_TERM'].includes(type))throw Error('请选择临时借用或长期保管');
  if(!validLoanDate(p.Txn_Date)|| (type==='TEMPORARY'?(!validLoanDate(due)||due<p.Txn_Date):!!due))
    throw Error('请核对归还日期，不得早于借出日');
  if(purpose.length>200)throw Error('借用用途不能超过 200 字');
  return {Loan_Type:type,Expected_Return_Date:due,Loan_Purpose:purpose};
}
function loanKey(r){
  const lot=String((r.Stock_Key??r.Lot_Spec_Tag)||'').trim();
  return JSON.stringify([r.Item_ID,String(r.Holder_Person||'').trim(),lot==='标准版'?'':lot]);
}
function loanRows(data,today){
  const ledger=data.Inventory_Ledger||[],groups=new Map(),byId=new Map(),dest=new Map(),changes=new Map(),stored=new Map();
  for(const r of ledger){
    byId.set(r.Ledger_ID,r);
    if(r.Movement_Group_ID&&Number(r.Qty_Delta)>0)dest.set(r.Movement_Group_ID,r.Location_Holder);
    if(r.Location_Holder!=='个人借用仓'||r.Custodian_Partner_ID)continue;
    const key=loanKey(r);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  for(const c of data.Loan_Change_Log||[]){
    if(!changes.has(c.Source_Ledger_ID))changes.set(c.Source_Ledger_ID,[]);
    changes.get(c.Source_Ledger_ID).push(c);
  }
  for(const a of data.Inventory_Allocation||[]){
    if(!stored.has(a.Target_Ledger_ID))stored.set(a.Target_Ledger_ID,[]);
    stored.get(a.Target_Ledger_ID).push(a);
  }
  const results=[];
  for(const group of groups.values()){
    const sources=new Map();
    for(const r of group){
      if(!(Number(r.Qty_Delta)>0)||r.Business_Type==='REVERSAL'||String(r.Source_Channel||'').includes('红字冲销'))continue;
      const history=(changes.get(r.Ledger_ID)||[]).sort((a,b)=>a.Change_Version-b.Change_Version);
      const last=history[history.length-1],type=last?last.New_Loan_Type:r.Loan_Type;
      const due=last?last.New_Return_Date:r.Expected_Return_Date;
      const row={...r,type,due,history,links:[],version:history.length,returned:0,other:0,left:Number(r.Qty_Delta),
        issue:history.some((c,i)=>Number(c.Change_Version)!==i+1)||(type==='TEMPORARY'&&!validLoanDate(due))};
      sources.set(r.Ledger_ID,row);
    }
    try{
      const links=personalAllocations(group,group);
      const expected=new Map();
      for(const a of links){
        const s=sources.get(a.Source_Ledger_ID),target=byId.get(a.Target_Ledger_ID);
        if(!s)throw Error('来源异常');
        s.links.push(a);
        const n=Number(a.Allocated_Qty);
        if(stored.has(a.Target_Ledger_ID)){
          const k=JSON.stringify([a.Target_Ledger_ID,a.Source_Ledger_ID]);
          expected.set(k,(expected.get(k)||0)+n);
        }
        if(target.Business_Type==='REVERSAL'&&n>0){s.reversed=true;s.left-=n;continue}
        const orig=n<0?byId.get(target.Related_Ledger_ID):target;
        const back=orig.Movement_Type==='202_INTERNAL_MOVE'&&
          (dest.get(orig.Movement_Group_ID)==='主仓库'||(!orig.Movement_Group_ID&&String(orig.Notes).includes('调拨转出至 主仓库')));
        s[back?'returned':'other']+=n;s.left-=n;
      }
      for(const r of group)for(const a of stored.get(r.Ledger_ID)||[]){
        const k=JSON.stringify([a.Target_Ledger_ID,a.Source_Ledger_ID]);
        expected.set(k,(expected.get(k)||0)-Number(a.Allocated_Qty));
      }
      if([...expected.values()].some(n=>n!==0))throw Error('分摊异常');
    }catch{for(const s of sources.values())s.issue=true}
    for(const s of sources.values()){
      s.days=s.due?(Date.parse(s.due)-Date.parse(today))/86400000:null;
      s.issue=s.issue||s.left<0||s.left>Number(s.Qty_Delta)||s.returned<0||s.other<0;
      s.status=s.issue?'issue':s.reversed?'reversed':!s.left?s.other?'settled':'returned':
        s.type==='LONG_TERM'?'long':s.type!=='TEMPORARY'?'legacy':
        s.days<0?'late':s.days===0?'today':s.days<=3?'soon':'open';
      results.push(s);
    }
  }
  return results.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||String(a.Txn_Date).localeCompare(String(b.Txn_Date))||a.Ledger_ID.localeCompare(b.Ledger_ID));
}
function resolveLoan(rows,p){
  const matches=rows.filter(r=>loanKey(r)===loanKey(p)&&r.left>0&&!r.reversed);
  const source=p.Loan_Source_Ledger_ID?matches.find(r=>r.Ledger_ID===p.Loan_Source_Ledger_ID):matches.length===1?matches[0]:null;
  if(!source||source.issue||source.left<Number(p.Qty))throw Error('请选择原借出流水并核对该笔未还数量，余额不足或来源异常');
  if(p.To_Location!=='主仓库'&&source.type==='TEMPORARY'&&!String(p.Notes||'').trim())throw Error('临时借用转至其他仓位请填写原因');
  return source.Ledger_ID;
}
function loanChange(rows,p,today){
  const r=rows.find(x=>x.Ledger_ID===p.Source_Ledger_ID);
  if(!r||!r.left||r.issue||r.reversed||r.type!=='TEMPORARY'||p.version!==r.version)throw Error('借用状态已变化，请刷新核对');
  const extend=p.Change_Type==='EXTEND',reason=String(p.Reason||'').trim();
  if(!String(p.Operator_Person||"").trim())throw Error("请填写变更经办人");
  if(!reason||reason.length>200||(!extend&&p.Change_Type!=='TO_LONG_TERM'))throw Error('请核对操作和原因');
  if(extend&&(!validLoanDate(p.New_Return_Date)||p.New_Return_Date<=r.due||p.New_Return_Date<today))throw Error('新还期必须晚于原还期且不能早于今天');
  return {Source_Ledger_ID:r.Ledger_ID,Change_Type:p.Change_Type,Old_Loan_Type:r.type,New_Loan_Type:extend?r.type:'LONG_TERM',
    Old_Return_Date:r.due,New_Return_Date:extend?p.New_Return_Date:'',Reason:reason,Change_Version:r.version+1,
    Operator_Person:String(p.Operator_Person||'').trim()};
}
export {loanFields,loanKey,loanRows,resolveLoan,loanChange};
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});
export const loanToday=()=>clock.format(new Date());
let previous;
export function loans(data){
  const day=loanToday(),ledger=data.Inventory_Ledger,logs=data.Loan_Change_Log,links=data.Inventory_Allocation;
  if(previous?.ledger!==ledger||previous?.logs!==logs||previous?.links!==links||previous?.day!==day||
     previous?.n!==ledger?.length||previous?.m!==logs?.length||previous?.l!==links?.length)
    previous={ledger,logs,links,day,n:ledger?.length,m:logs?.length,l:links?.length,rows:loanRows(data,day)};
  return previous.rows;
}

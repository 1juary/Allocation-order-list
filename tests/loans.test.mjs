import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loanFields,loanRows,loanChange,resolveLoan} from '../src/loans.js';
import {loanBanner} from '../src/components/loanView.js';
const source={Ledger_ID:'A',Txn_Date:'2026-12-15',Item_ID:'I',Holder_Person:'甲',Lot_Spec_Tag:'X',Location_Holder:'个人借用仓',
 Movement_Type:'202_INTERNAL_MOVE',Business_Type:'PERSONAL_BORROW',Loan_Type:'TEMPORARY',Expected_Return_Date:'2027-01-01',Qty_Delta:10};
const today='2026-12-29';
const outgoing={...source,Ledger_ID:'B',Related_Ledger_ID:'A',Qty_Delta:-4,Business_Type:'PERSONAL_SHIPMENT',Movement_Type:'201_DIRECT_OUT'};
const data=(...rows)=>({Inventory_Ledger:rows,Item_Master:[]});
test('借用日期按自然日跨年，3 天提醒，旧流水不追溯',()=>{
 const d=data(source);
 for(const [day,status] of [['2026-12-28','open'],[today,'soon'],['2026-12-31','soon'],['2027-01-01','today'],['2027-01-02','late']])
   assert.equal(loanRows(d,day)[0].status,status);
 assert.equal(loanRows(data({...source,Loan_Type:'',Expected_Return_Date:''}),today)[0].status,'legacy');
 assert.throws(()=>loanFields({...source,Expected_Return_Date:'2026-02-31'}));
 assert.throws(()=>loanFields({...source,Loan_Type:'LONG_TERM'}));
 assert.throws(()=>loanChange(loanRows(d,today),{Source_Ledger_ID:'A',version:0,Change_Type:'EXTEND',Operator_Person:'甲',Reason:'延长',New_Return_Date:today},today));
});
test('个人直发、冲销及异常分摊独立核算',()=>{
 const d=data(source,outgoing);
 const [r]=loanRows(d,today);
 assert.deepEqual([r.left,r.returned,r.other],[6,0,4]);
 assert.throws(()=>resolveLoan([r],{...source,Holder_Person:'乙',Qty:1}));
 assert.throws(()=>resolveLoan([r],{...source,Lot_Spec_Tag:'Y',Qty:1}));
 const reversal={...outgoing,Ledger_ID:'C',Related_Ledger_ID:'B',Qty_Delta:4,Business_Type:'REVERSAL'};
 assert.equal(loanRows(data(source,outgoing,reversal),today)[0].left,10);
 assert.equal(loanRows(data(source,{...reversal,Qty_Delta:-10,Related_Ledger_ID:'A'}),today)[0].status,'reversed');
 d.Inventory_Allocation=[{Target_Ledger_ID:'B',Source_Ledger_ID:'A',Allocated_Qty:3}];
 assert.equal(loanRows(d,today)[0].status,'issue');
});
test('首页按借出笔数提示且转义，前后台计算一致',()=>{
 const d=data({...source,Expected_Return_Date:'2026-12-16',Holder_Person:'<B>'});
 const html=loanBanner(d,{mode:'demo'});
 assert.ok(html.includes('借用归还提醒')&&!html.includes('<B>'));
 const js=readFileSync('src/loans.js','utf8').replaceAll('\r','');
 const core=js.slice(js.indexOf('function validLoanDate'),js.indexOf('export {loanFields')).trim();
 assert.ok(readFileSync('gas/Code.gs','utf8').replaceAll('\r','').includes(core));
});

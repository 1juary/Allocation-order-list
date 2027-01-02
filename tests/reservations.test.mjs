import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {configRequirement,configurationPool,reservationPlan,checkReservations,requirementLabel} from '../src/reservations.js';
import {availableLots,validateBatchDeductions} from '../src/search.js';
import {stockLotOptions} from '../src/stockLots.js';
import {computeInventoryModel} from '../src/model.js';
import {cancellation} from '../src/cancellation.js';
import {createStore} from '../src/store.js';
import {orderReadiness} from '../src/orderReadiness.js';

const code=readFileSync('gas/Code.gs','utf8').replaceAll('\r','');
const specific={Config_Mode:'VARIANT',Required_Variant_ID:'V1'};
function setup(){
 let seq=0;
 const g={Utilities:{getUuid:()=>'fake-'+(++seq),formatDate:(_d,_zone,fmt)=>fmt==='yyyyMM'?'202701':'2027-01-02'}};
 vm.runInNewContext(code+';this.schema=TABLES;',g);
 const seed={
  Item_Master:[{Item_ID:'M',Item_Name:'模组',Item_Type:'FG',Status:'Active'},{Item_ID:'J',Item_Type:'RAW'}],
  Employee_Master:[{Employee_ID:'E',Status:'Active'}],Partner_Master:[{Partner_ID:'P',Partner_Type:'Customer'}],
  Item_Variant:[{Item_ID:'M',Variant_ID:'V1',Name:'地址',Parameter:'20',Enabled:true},
    {Item_ID:'M',Variant_ID:'V2',Name:'地址',Parameter:'30',Enabled:true},
    {Item_ID:'J',Variant_ID:'V3',Enabled:true},{Item_ID:'M',Variant_ID:'V4',Enabled:false}],
  Inventory_Ledger:[{Ledger_ID:'H',Item_ID:'M',Qty_Delta:12,Location_Holder:'主仓库',Lot_Spec_Tag:'地址20'}],
  Order_Master:[{Order_ID:'OLD',Order_Category:'RD_SAMPLE',Status:'Open',Partner_ID:'P'}],
  Order_Line:[{Order_ID:'OLD',Order_Line_ID:'H1',Item_ID:'M',Requested_Qty:10,Fulfilled_Qty:0,Line_Status:'Open',Spec_Variant:'地址20'}]
 };
 const db={tables:{},useApi:true,requests:[]};
 for(const [n,h] of Object.entries(g.schema))db.tables[n]=g.buildMemoryTable_(n,1,h,[h,...(seed[n]||[]).map(r=>h.map(k=>r[k]??''))]);
 const read=()=>g.exportDbSnapshot_(db).data;
 const receive=(Variant_ID,Qty,Vendor_Lot)=>g.recordInbound_(db,{Items:[{Item_ID:'M',Qty,Structured_Receipt:true,Variant_ID,Vendor_Lot}]}).ledger[0].Stock_Key;
 const a=receive('V1',3,'A'),b=receive('V1',2,'B'),other=receive('V2',9,'C'),standard=receive('',2,'S');
 const book=(req,n=4)=>g.saveOrder_(db,{order:{Order_Category:'RD_SAMPLE',Project_ID:'X',Partner_ID:'P',Default_Sender_Employee_ID:'E',Our_DRI:'测试',Status:'Open'},lines:[{Item_ID:'M',Requested_Qty:n,...req}]}).lines[0];
 const send=(line,parts)=>g.recordOutbound_(db,{Partner_ID:'P',Carrier:'自提/面交',Sender_Name:'测试员',Sender_Company:'测试公司',
   Items:parts.map(([Stock_Key,Qty])=>({Item_ID:'M',Qty,Stock_Key,...(line?{Ref_Order_ID:line.Order_ID,Ref_Order_Line_ID:line.Order_Line_ID}:{})}))}).ledger;
 return {g,db,read,book,send,a,b,other,standard,receive};
}

test('前后端配置规则相同，拒绝跨料号、停用、部分履约换配置及不支持的业务',()=>{
 for(const fn of [configRequirement,configurationPool,reservationPlan,checkReservations,requirementLabel])
   assert.ok(code.includes(fn.toString().replaceAll('\r','')),fn.name);
 const {read,book}=setup();
 const line={...specific,Item_ID:'M'};
 for(const id of ['V3','V4',''])assert.throws(()=>book({...specific,Required_Variant_ID:id}),/配置/);
 assert.throws(()=>configRequirement(read(),'INTERNAL',line),/配置/);
 assert.throws(()=>configRequirement(read(),'SO_FORMAL',line,{...line,Required_Variant_ID:'V2',Fulfilled_Qty:1}),/履约/);
 assert.equal(configRequirement(read(),'SO_FORMAL',{Item_ID:'M'}).Config_Mode,'ANY');
 assert.equal(configRequirement(read(),'SO_FORMAL',{Item_ID:'M'},read().Order_Line[0]).Config_Mode,'');
});

test('同配置两批共用预留额度，按明细号排序，发货只释放本行，冲销及取消动态重算',()=>{
 const {g,db,book,send,read,a,b,other}=setup();
 const one=book(specific),two=book(specific);
 const plan=()=>reservationPlan(read());
 const reserved=l=>plan().lines.get(l.Order_Line_ID).reserved;
 assert.deepEqual([reserved(one),reserved(two)],[4,1]);
 const data=read();
 const item=computeInventoryModel(data).byItemMap.get('M');
 assert.equal(item.allocation.shortage,3);
 assert.equal(item.localQty,28);
 assert.equal(item.allocation.free,23);
 assert.equal(orderReadiness(data.Order_Master.find(o=>o.Order_ID===two.Order_ID),[two],()=>28,{},l=>plan().lines.get(l.Order_Line_ID)).label,'缺 3 件');
 assert.throws(()=>send(two,[[a,1],[b,1]]),/预留/);
 assert.throws(()=>send(one,[[other,1]]),/不符/);
 assert.throws(()=>send(null,[[a,1]]),/预留/);
 assert.throws(()=>g.recordTransferOrAdjust_(db,{Item_ID:'M',Qty:1,Stock_Key:b,Movement_Type:'202_INTERNAL_MOVE',From_Location:'主仓库',To_Location:'实验室'}),/预留/);
 assert.throws(()=>g.recordTransferOrAdjust_(db,{Item_ID:'M',Qty:-1,Stock_Key:a,Movement_Type:'401_ADJUST',Location_Holder:'主仓库'}),/预留/);
 const split=[a,b].map(Lot_Spec_Tag=>({Item_ID:'M',Lot_Spec_Tag,Qty:1,Ref_Order_Line_ID:two.Order_Line_ID}));
 assert.equal(validateBatchDeductions(data,split).ok,false);
 const rows=send(one,[[a,2],[b,1]]);
 assert.deepEqual([reserved(one),reserved(two)],[1,1]);
 g.reverseLedgerEntry_(db,{Ledger_ID:rows[0].Ledger_ID,Reason:'退回'});
 assert.deepEqual([reserved(one),reserved(two)],[3,1]);
 const cancelled=cancellation(read(),one.Order_Line_ID,2,'需求调整','2027-01-02');
 g.saveOrder_(db,cancelled);
 assert.deepEqual([reserved(one),reserved(two)],[1,3]);
});

test('历史不推断，指定标准不替换，待确认不可发货，普通订单仅使用未锁定量',()=>{
 const {book,read,send,a,other,standard}=setup();
 const old=read().Order_Line[0],fixed=book(specific,3),normal=book({Config_Mode:'STANDARD'}),pending=book({Config_Mode:'PENDING'});
 const data=read();
 assert.equal(data.Order_Line[0].Spec_Variant,'地址20');
 assert.deepEqual(availableLots(data,'M','主仓库',normal.Order_Line_ID).map(x=>x.tag),[standard]);
 assert.match(stockLotOptions(data,'M','主仓库','',{lineId:pending.Order_Line_ID}),/待确认/);
 for(const key of [other,'历史未分类'])assert.throws(()=>send(normal,[[key,1]]),/不符/);
 assert.throws(()=>send(pending,[[a,1]]),/待确认/);
 assert.throws(()=>send(old,[[a,3]]),/预留/);
 send(old,[['历史未分类',1]]);
 send(old,[[a,2]]);
 assert.equal(reservationPlan(read()).lines.get(fixed.Order_Line_ID).reserved,3);
 send(normal,[[standard,2]]);
 assert.equal(availableLots(read(),'M','主仓库',normal.Order_Line_ID).length,0);
});

test('本地演示端与 GAS 同步拦截挪用，失败恢复订单及流水',async()=>{
 const {book,read,a}=setup();
 book(specific,5);
 const store=createStore(()=>{},{initialConfig:null});
 store.state.data=structuredClone(read());
 const before=JSON.stringify(store.state.data);
 await assert.rejects(store.mutate('recordOutbound',{Item_ID:'M',Stock_Key:a,Qty:1}),/预留/);
 assert.equal(JSON.stringify(store.state.data),before);
});

test('5.6 迁移只追加 N:O 表头，重复运行零写入，列冲突拒绝',()=>{
 const {g}=setup();
 const h=Array.from(g.schema.Order_Line).slice(0,13);
 let calls=0;
 const sheet={getLastColumn:()=>h.length,getRange:()=>({getValues:()=>[h]}),getMaxColumns:()=>13,getSheetId:()=>8};
 Object.assign(g,{LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},PropertiesService:{getScriptProperties:()=>({getProperty:()=>1})},
   SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet})},Sheets:{Spreadsheets:{batchUpdate:({requests})=>{
    calls++;assert.equal(requests.length,2);const update=requests[1].updateCells;
    assert.equal(update.start.columnIndex,13);assert.equal(update.start.rowIndex,0);
    h.push(...update.rows[0].values.map(v=>v.userEnteredValue.stringValue));
   }}}});
 g.migrateAllocation56();g.migrateAllocation56();
 assert.equal(calls,1);assert.deepEqual(h.slice(13),['Config_Mode','Required_Variant_ID']);
 h[13]='other';assert.throws(()=>g.migrateAllocation56(),/表头/);
 assert.equal(calls,1);
});

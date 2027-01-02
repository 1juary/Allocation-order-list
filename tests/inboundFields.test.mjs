import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {renderInboundAttributes} from '../src/inboundAttributes.js';

let uuid=0;
const gas={Utilities:{formatDate:()=> '2027-01-02',getUuid:()=>String(++uuid)},console};
vm.runInNewContext(readFileSync('gas/Code.gs','utf8')+';this.schema=TABLES;this.lotHeaders=LOT_TABLES;',gas);

function setup(extra={}){
 const seed={
  Item_Master:[{Item_ID:'I',Item_Name:'可调模组',Item_Type:'SEMI',Status:'Active'},{Item_ID:'J',Item_Name:'其他模组',Item_Type:'SEMI',Status:'Active'}],
  Location_Master:[{Location_ID:'LOC-001',Location_Name:'主仓库',Location_Type:'MAIN',Is_Available:true,Enabled:true}],
  Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:true,Lot_Enabled:true,Note_Enabled:true,Record_Version:1}],
  Item_Variant:[{Variant_ID:'VAR-1',Item_ID:'I',Name:'0x20',Parameter:'EEPROM 0x20',Enabled:true,Record_Version:1},{Variant_ID:'VAR-J',Item_ID:'J',Name:'J配置',Enabled:true,Record_Version:1}],
  Item_Approved_Source:[{Source_ID:'SRC-1',Item_ID:'I',Partner_ID:'P',Manufacturer:'工厂甲',Approval:'APPROVED',Enabled:true,Record_Version:1},{Source_ID:'SRC-J',Item_ID:'J',Partner_ID:'P',Manufacturer:'工厂甲',Approval:'APPROVED',Enabled:true,Record_Version:1}],
  Lot_Master:[{Lot_ID:'LOT-1',Item_ID:'I',Origin:'BUY',Source_ID:'SRC-1',Vendor_Lot:'B001',Vendor_Date:'2026-12-25',Vendor_Date_Type:'PRODUCTION',Record_Version:1}],
  Inventory_Ledger:[],
 };
 if(extra.Item_Variant)seed.Item_Variant=extra.Item_Variant;
 if(extra.Item_Approved_Source)seed.Item_Approved_Source=extra.Item_Approved_Source;
 if(extra.Item_Lot_Policy)seed.Item_Lot_Policy=extra.Item_Lot_Policy;
 const db={useApi:true,requests:[],fallbackOps:[],tables:{}};
 for(const [name,headers] of Object.entries(gas.schema)){
  const rows=[headers];
  for(const r of (seed[name]||[]))rows.push(headers.map(h=>r[h]??''));
  db.tables[name]=gas.buildMemoryTable_(name,1,headers,rows);
 }
 return db;
}

const payload=(item={})=>({Movement_Type:'101_PO_IN',Txn_Date:'2027-01-02',Location_Holder:'主仓库',Items:[{Item_ID:'I',Qty:2,Structured_Receipt:true,...item}]});

test('5.4 表头在 5.3 基础上只追加字段开关、供应商日期与关联来源',()=>{
 assert.deepEqual(Array.from(gas.lotHeaders.Item_Lot_Policy).slice(8),['Variant_Enabled','Source_Enabled','Lot_Enabled','Note_Enabled']);
 assert.deepEqual(Array.from(gas.lotHeaders.Lot_Master).slice(9),['Vendor_Date','Vendor_Date_Type']);
 assert.deepEqual(Array.from(gas.lotHeaders.Lot_Ledger_Link).slice(15),['Source_ID']);
});

test('收料来源下拉优先显示供应商档案名称，可选制造商和供方料号留空时绝不暴露内部 Source_ID',()=>{
 const source={Source_ID:'SRC-internal-only',Item_ID:'I',Partner_ID:'P',Manufacturer:'',Vendor_Part:'',Approval:'APPROVED',Enabled:true};
 const data={Item_Master:[],Partner_Master:[{Partner_ID:'P',Partner_Name:'备选供应商甲'}],Item_Approved_Source:[source],Item_Variant:[],Lot_Master:[]};
 const plain=renderInboundAttributes(data,{Item_ID:'I'});
 assert.match(plain,/<option value="SRC-internal-only"[^>]*>备选供应商甲<\/option>/);
 assert.equal(plain.includes('>SRC-internal-only<'),false);
 const missingPartner=renderInboundAttributes({...data,Partner_Master:[]},{Item_ID:'I'});
 assert.match(missingPartner,/>未知供应商（P）<\/option>/);
 assert.equal(missingPartner.includes('SRC-internal-only</option>'),false,'即使档案缺失也不能用内部 Source_ID 充当名称');
 const detailed=renderInboundAttributes({...data,Item_Approved_Source:[{...source,Manufacturer:'实际工厂乙',Vendor_Part:'VP-01'}]},{Item_ID:'I'});
 assert.match(detailed,/>备选供应商甲 · 实际工厂乙 · VP-01<\/option>/);
});

test('结构化入库原子记录配置、批准来源、既有批次和自由备注，备注不进入旧标签扣库键',()=>{
 const db=setup();
 const {ledger,inboundLinks}=gas.recordInbound_(db,payload({Variant_ID:'VAR-1',Source_ID:'SRC-1',Lot_ID:'LOT-1',Receipt_Note:'标准版 · 随货备注'}));
 assert.equal(ledger.length,1);assert.equal(ledger[0].Lot_Spec_Tag,'');assert.equal(ledger[0].Qty_Delta,2);
 assert.equal(inboundLinks.length,1);const link=db.tables.Lot_Ledger_Link.rows[0].data;
 assert.equal(link.Link_ID,inboundLinks[0].Link_ID);assert.equal(link.Ledger_ID,ledger[0].Ledger_ID);
 assert.deepEqual([link.Variant_ID,link.Source_ID,link.Lot_ID,link.Qty,link.Quality,link.Receipt_Date,link.Original_Tag],[ 'VAR-1','SRC-1','LOT-1',2,'','2027-01-02','标准版 · 随货备注']);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);assert.equal(db.tables.Lot_Master.rows.length,1);
});

test('收料时可主动登记新供应商批次及生产或送货日期，之后只能下拉引用已有批次',()=>{
 const db=setup();
 const p=payload({Vendor_Lot:'SUP-20270102-A',Vendor_Date:'2026-12-28',Vendor_Date_Type:'PRODUCTION',Source_ID:'SRC-1',Receipt_Note:'首批'});
 const result=gas.recordInbound_(db,p);
 const lot=db.tables.Lot_Master.byId.get(result.inboundLinks[0].Lot_ID).data;
 assert.match(lot.Lot_ID,/^LOT-/);assert.deepEqual([lot.Vendor_Lot,lot.Vendor_Date,Vendor_Date_Type(lot),lot.Source_ID],['SUP-20270102-A','2026-12-28','PRODUCTION','SRC-1']);
 assert.equal(db.tables.Inventory_Ledger.rows.length,1);
 const oldRows=db.tables.Inventory_Ledger.rows.length;
 assert.throws(()=>gas.recordInbound_(db,payload({Vendor_Lot:' sup-20270102-a ',Source_ID:'SRC-1'})),/已经登记/);
 assert.equal(db.tables.Inventory_Ledger.rows.length,oldRows+1); // memory copy only; failed handler is never committed by dispatch_
});
function Vendor_Date_Type(lot){return lot.Vendor_Date_Type}

test('空白配置、空白来源和空白批次均合法；自由备注保留原文',()=>{
 const db=setup();
 const result=gas.recordInbound_(db,payload({Receipt_Note:'  包装完好，标准版说明保留  '}));
 const link=db.tables.Lot_Ledger_Link.rows[0].data;
 assert.deepEqual([result.ledger[0].Lot_Spec_Tag,link.Variant_ID,link.Source_ID,link.Lot_ID,link.Original_Tag],['','','','','包装完好，标准版说明保留']);
});

test('停用字段、跨料号选项、未批准来源、不一致来源和非法日期全部拒绝',()=>{
 const cases=[
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:false,Source_Enabled:true,Lot_Enabled:true,Note_Enabled:true}]},{Variant_ID:'VAR-1'},/未启用配置/],
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:false,Lot_Enabled:true,Note_Enabled:true}]},{Source_ID:'SRC-1'},/未启用来料来源/],
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:true,Lot_Enabled:false,Note_Enabled:true}]},{Vendor_Lot:'NEW'},/未启用供应商批次/],
  [{Item_Lot_Policy:[{Item_ID:'I',Designer_ID:'D',Enabled:true,Variant_Enabled:true,Source_Enabled:true,Lot_Enabled:true,Note_Enabled:false}]},{Receipt_Note:'不允许'},/未启用来料备注/],
  [{},{Variant_ID:'VAR-J'},/配置不属于/],[{},{Source_ID:'SRC-J'},/来源不属于/],[{},{Lot_ID:'LOT-NOT'},/批次不属于/],
  [{},{Lot_ID:'LOT-1',Source_ID:'SRC-J'},/来源不属于|不一致/],
  [{},{Vendor_Lot:'NEW-DATE',Vendor_Date:'2027-02-30',Vendor_Date_Type:'DELIVERY'},/日期格式/],
  [{},{Vendor_Lot:'NEW-TYPE',Vendor_Date:'2027-01-01',Vendor_Date_Type:'UNKNOWN'},/日期类型/],
  [{},{Receipt_Note:'x'.repeat(1001)},/1000/],
 ];
 for(const [extra,fields,pattern] of cases){const db=setup(extra);assert.throws(()=>gas.recordInbound_(db,payload(fields)),pattern,JSON.stringify(fields))}
});

test('旧版客户端不带结构化标记时继续写原标签，不会被误改成新备注',()=>{
 const db=setup();
 gas.recordInbound_(db,{Movement_Type:'101_PO_IN',Txn_Date:'2027-01-02',Items:[{Item_ID:'I',Qty:1,Lot_Spec_Tag:'旧标签'}]});
 assert.equal(db.tables.Inventory_Ledger.rows[0].data.Lot_Spec_Tag,'旧标签');
 assert.equal(db.tables.Lot_Ledger_Link.rows.length,0);
});

test('5.4 迁移只在旧表头尾部追加列，重复运行零写入，冲突整批停止',()=>{
 const old={
  Item_Lot_Policy:'Item_ID Designer_ID Delegate_ID Enabled Operator_ID Created_At Updated_At Record_Version'.split(' '),
  Lot_Master:'Lot_ID Item_ID Origin Source_ID Vendor_Lot Operator_ID Created_At Updated_At Record_Version'.split(' '),
  Lot_Ledger_Link:'Link_ID Item_ID Lot_ID Ledger_ID Variant_ID Qty Quality Receipt_Date Original_Tag Enabled Void_Reason Operator_ID Created_At Updated_At Record_Version'.split(' '),
 };
 const sheets=Object.entries(old).map(([title,headers],i)=>({title,id:i+1,headers,getSheetId(){return this.id},getLastColumn(){return this.headers.length},getRange(){return {getValues:()=>[this.headers]}},getProtections(){return [{isWarningOnly:()=>false,canEdit:()=>true,getUnprotectedRanges:()=>[]}]}}));
 const book={getSheetByName:name=>sheets.find(s=>s.title===name)||null};
 let batches=0,locked=false;
 Object.assign(gas, {
  LockService: {getScriptLock: () => ({waitLock() { locked = true; }, releaseLock() { locked = false; }})},
  PropertiesService: {getScriptProperties: () => ({getProperty: () => 'id'})},
  DriveApp: {getFileById: () => ({getOwner: () => ({getEmail: () => 'owner@test'})})},
  SpreadsheetApp: {openById: () => book, ProtectionType: {SHEET: 'SHEET'}},
  Sheets: {Spreadsheets: {batchUpdate: ({requests}) => {
   batches++;
   for (const r of requests) {
    if (r.appendDimension) {
     const s = sheets.find(x => x.id === r.appendDimension.sheetId);
     for (let i = 0; i < r.appendDimension.length; i++) s.headers.push('');
    }
    if (r.updateCells) {
     const s = sheets.find(x => x.id === r.updateCells.start.sheetId);
     r.updateCells.rows[0].values.forEach((v, i) => { s.headers[r.updateCells.start.columnIndex + i] = v.userEnteredValue.stringValue; });
    }
   }
  }}}
 });
 const first=gas.migrateAllocation54();
 assert.deepEqual(Array.from(first.updated).sort(),['Item_Lot_Policy','Lot_Ledger_Link','Lot_Master']);
 assert.equal(batches,1);assert.equal(locked,false);
 for(const s of sheets)assert.deepEqual(s.headers,Array.from(gas.lotHeaders[s.title]));
 assert.deepEqual(Array.from(gas.migrateAllocation54().updated),[]);assert.equal(batches,1);
 sheets[1].headers[3]='Wrong';
 assert.throws(()=>gas.migrateAllocation54(),/表头与 GAS 5.3 不一致/);assert.equal(batches,1);assert.equal(locked,false);
});

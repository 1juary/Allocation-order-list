import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createMockData} from '../src/mock.js';
import {renderDashboardView} from '../src/views/dashboardView.js';
import {fixedLocations,internalTargetLocations,placePicker} from '../src/warehouse.js';

const gas={Utilities:{getUuid:()=> 'fake',formatDate:()=> '2026-12-28'}};
const runtimeSource=readFileSync('gas/Code.gs','utf8');
const opsSource=readFileSync('gas/ops/DatabaseOps.gs','utf8');
vm.runInNewContext(runtimeSource+'\n'+opsSource+';this.tables=TABLES;',gas);
function database(seed){
  const db={requests:[],useApi:true,tables:{},receipts:[]};
  for(const [k,h] of Object.entries(gas.tables))
    db.tables[k]=gas.buildMemoryTable_(k,1,h,[h,...(seed[k]||[]).map(r=>h.map(x=>r[x]??''))]);
  return db;
}
const row=(who,n,id='I')=>({Ledger_ID:'LED-00'+n,Item_ID:id,Location_Holder:'个人借用仓',Holder_Person:who,Qty_Delta:n,Lot_Spec_Tag:'X'});
test('姓名不能进入仓位，内部领用限实验室和个人借用仓',()=>{
  const data={Location_Master:['甲','实验室','个人借用仓','主仓库','产线仓'].map(Location_Name=>({Location_Name,Enabled:true}))};
  assert.deepEqual(fixedLocations(data),['主仓库','实验室','个人借用仓']);
  assert.deepEqual(internalTargetLocations(data),['实验室','个人借用仓']);
  assert.ok(!placePicker(data,'ledger','exact:甲').includes('甲'));
  const db=database({...data,Partner_Master:[{Partner_ID:'P',Partner_Type:'Internal_Loc',Partner_Name:'实验室'}]});
  assert.equal(gas.internalDestination_(db,'P'),'实验室');
  assert.throws(()=>gas.saveOrder_(db,{order:{Order_Category:'INTERNAL',Partner_ID:'甲',Our_DRI:'乙'}}),/实验室/);
  assert.throws(()=>gas.appendDbLedgerRows_(db,[{Location_Holder:'甲',Qty_Delta:1}]),/固定/);
});
test('同料同批分人显示',()=>{
  const d=createMockData(),id=d.Item_Master[0].Item_ID;
  d.Inventory_Ledger=[row('甲',2,id),row('乙',7,id)];
  for(const [name,n] of [['甲',2],['乙',7]]){
    const html=renderDashboardView(d,{filters:{location:'holder:'+name,stockScope:'all'}});
    assert.match(html,new RegExp('class="stock-num"[^>]*>\\s*'+n+'\\s*<'));
  }
});
test('借用归还分人校验且成对记账',()=>{
  const db=database({Inventory_Ledger:[row('甲',2),row('乙',7)]});
  const move=(Holder_Person,Qty)=>gas.recordTransferOrAdjust_(db,{Movement_Type:'202_INTERNAL_MOVE',Item_ID:'I',Lot_Spec_Tag:'X',Txn_Date:'2026-12-26',From_Location:'个人借用仓',To_Location:'主仓库',Holder_Person,Qty,Operator_Person:'代办',Notes:'本次归还'});
  assert.throws(()=>move('',1),/领用人/);
  assert.throws(()=>move('甲',3),/不足/);
  assert.equal(db.requests.length,0);
  const {ledger}=move('甲',2);
  assert.equal(ledger.length,2);
  assert.ok(ledger.every(r=>r.Holder_Person==='甲'&&r.Operator_Person==='代办'&&r.Notes.includes('本次归还')));
  assert.equal(ledger[0].Qty_Delta+ledger[1].Qty_Delta,0);
});

test('订单发货仅主仓，合并校验待发数量并禁止自动补录',()=>{
  const db=database({Order_Master:[{Order_ID:'O',Partner_ID:'A',Order_Category:'SO_FORMAL',Status:'Open'}],
    Order_Line:[{Order_ID:'O',Order_Line_ID:'L',Item_ID:'I',Requested_Qty:2,Fulfilled_Qty:0}],
    Inventory_Ledger:[{...row('',4),Location_Holder:'主仓库'}]});
  const item={Item_ID:'I',Qty:2,Lot_Spec_Tag:'X',Ref_Order_ID:'O',Ref_Order_Line_ID:'L'};
  for(const Location_Holder of ['实验室','个人借用仓']){
    assert.throws(()=>gas.recordOutbound_(db,{...item,Location_Holder,Holder_Person:'甲'}),/主仓库/);
  }
  assert.throws(()=>gas.recordOutbound_(db,{...item,Auto_Zero_In:true}),/主仓库/);
  assert.throws(()=>gas.recordOutbound_(db,{Items:[item,item]}),/待发/);
  assert.equal(db.requests.length,0);
  const sender={Sender_Company:'我方公司',Sender_Name:'赵工',Sender_Phone:'13800000000',Sender_Address:'发货地'};
  for(const missing of ['Sender_Company','Sender_Name','Sender_Phone','Sender_Address']){
    assert.throws(()=>gas.recordOutbound_(db,{...item,Partner_ID:'A',...sender,[missing]:'',Ship_To_Partner_ID:'B',Ship_To_Company:'代收公司',Ship_To_Name:'李工',Ship_To_Phone:'00123'}),/实际发货/);
  }
  assert.equal(db.requests.length,0);
  const {shipment}=gas.recordOutbound_(db,{...item,Partner_ID:'A',...sender,Ship_To_Partner_ID:'B',Ship_To_Company:'代收公司',Ship_To_Name:'李工',Ship_To_Phone:'00123'});
  assert.equal(shipment.Partner_ID,'A');
  assert.equal(shipment.Sender_Name,'赵工');
  assert.equal(shipment.Sender_Address,'发货地');
  assert.equal(shipment.Ship_To_Company,'代收公司');
  assert.equal(shipment.Ship_To_Phone,'00123');
  assert.equal(db.tables.Order_Line.byId.get('L').data.Fulfilled_Qty,2);
  assert.equal(db.tables.Order_Master.byId.get('O').data.Status,'Done');
});

test('自提面交只需实际发货公司和发货人，直发仍可登记实际收发快照',()=>{
  const seed=()=>({Order_Master:[{Order_ID:'O',Partner_ID:'A',Order_Category:'SO_FORMAL',Status:'Open'}],
    Order_Line:[{Order_ID:'O',Order_Line_ID:'L',Item_ID:'I',Requested_Qty:1,Fulfilled_Qty:0}],
    Inventory_Ledger:[{...row('',4),Item_ID:'I',Location_Holder:'主仓库'}]});
  const linked={Item_ID:'I',Qty:1,Lot_Spec_Tag:'X',Location_Holder:'主仓库',Ref_Order_ID:'O',Ref_Order_Line_ID:'L',Partner_ID:'A'};
  const self=gas.recordOutbound_(database(seed()),{...linked,Carrier:'自提/面交',Sender_Company:'我方公司',Sender_Name:'赵工'}).shipment;
  assert.equal(self.Carrier,'自提/面交');
  assert.equal(self.Sender_Phone,'');
  const direct=gas.recordOutbound_(database(seed()),{Item_ID:'I',Qty:1,Lot_Spec_Tag:'X',Location_Holder:'主仓库',Carrier:'自提/面交',Ship_To_Company:'代收公司',Ship_To_Name:'李工',Ship_To_Phone:'00123',Shipping_Address_Snapshot:'第三方地址'}).shipment;
  assert.equal(direct.Sender_Name,'');
  assert.equal(direct.Ship_To_Company,'代收公司');
  assert.equal(direct.Ship_To_Name,'李工');
  assert.equal(direct.Shipping_Address_Snapshot,'第三方地址');
});

test('新建出货类订单必须保存独立于 Our_DRI 的有效默认发货人',()=>{
  const db=database({Employee_Master:[{Employee_ID:'EMP-001',Employee_Name:'物流员',Status:'Active',Is_Archived:false}]});
  const base={Order_Category:'SO_FORMAL',Project_ID:'P',Partner_ID:'A',Contact_ID:'C',Our_DRI:'销售甲',Purpose_Background:'交付',Status:'Open'};
  assert.throws(()=>gas.saveOrder_(db,{order:base,lines:[]}),/默认发货人/);
  const {order}=gas.saveOrder_(db,{order:{...base,Default_Sender_Employee_ID:'EMP-001'},lines:[]});
  assert.equal(order.Our_DRI,'销售甲');
  assert.equal(order.Default_Sender_Employee_ID,'EMP-001');
  assert.throws(()=>gas.saveOrder_(db,{order:{...base,Order_ID:'X',Default_Sender_Employee_ID:'EMP-404'},lines:[]}),/默认发货人/);
});

test('个人直发按保管人核销多笔领用，冲销恢复原来源',()=>{
  const db=database({Item_Master:[{Item_ID:'I',Item_Type:'FG'}],Inventory_Ledger:[row('甲',2),row('乙',7),row('甲',3)]});
  const p={Item_ID:'I',Qty:4,Lot_Spec_Tag:'X',Location_Holder:'个人借用仓',Holder_Person:'甲'};
  for(const patch of [{Holder_Person:''},{Auto_Zero_In:true},{Qty:6},{Lot_Spec_Tag:'Y'}]){
    assert.throws(()=>gas.recordOutbound_(db,{...p,...patch}));
  }
  assert.equal(db.requests.length,0);
  const shipped=gas.recordOutbound_(db,p).ledger[0];
  assert.equal(shipped.Holder_Person,'甲');
  assert.equal(shipped.Business_Type,'PERSONAL_SHIPMENT');
  const links=()=>Array.from(db.tables.Inventory_Allocation.rows,e=>[e.data.Source_Ledger_ID,e.data.Allocated_Qty]);
  assert.deepEqual(links(),[['LED-002',2],['LED-003',2]]);
  const reverse=()=>gas.reverseLedgerEntry_(db,{Ledger_ID:shipped.Ledger_ID,Reason:'误发'});
  const restored=reverse().ledger[0];
  assert.equal(restored.Holder_Person,'甲');
  assert.equal(restored.Qty_Delta,4);
  assert.deepEqual(links().slice(2),[['LED-002',-2],['LED-003',-2]]);
  assert.throws(reverse,/冲销/);
  gas.recordOutbound_(db,{...p,Qty:5});
  assert.deepEqual(links().slice(4),[['LED-002',2],['LED-003',3]]);
});

test('迁移先核对所有旧表，再追加表头，重复运行不再写入',()=>{
  let writes=0;
  const sheets={};
  const create=(name,headers=[])=>sheets[name]={
    headers,getLastColumn:()=>headers.length,getMaxColumns:()=>26,
    getRange:(row,col)=>({getValues:()=>[headers],setValues:([values])=>{
      assert.equal(row,1);assert.equal(col,headers.length+1);headers.push(...values);writes++;
    }})
  };
  create('Shipment_Header',gas.tables.Shipment_Header.slice(0,16));
  create('Order_Line',gas.tables.Order_Line.slice(0,9));
  create('Inventory_Ledger',gas.tables.Inventory_Ledger.slice(0,20));
  gas.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){}})};
  gas.PropertiesService={getScriptProperties:()=>({getProperty:()=>'test'})};
  gas.SpreadsheetApp={openById:()=>({getSheetByName:name=>sheets[name],insertSheet:create}),flush(){}};
  sheets.Inventory_Ledger.headers[19]='unexpected';
  assert.throws(()=>gas.migrateAllocation35(),/表头/);
  assert.equal(writes,0);
  sheets.Inventory_Ledger.headers[19]='Holder_Person';
  gas.migrateAllocation35();
  gas.migrateAllocation35();
  assert.equal(writes,7);
  for(const [k,sheet] of Object.entries(sheets))assert.deepEqual([...sheet.headers],[...gas.tables[k]]);
});

test('GAS 4.2 迁移只给 Order_Master 追加默认发货人列',()=>{
  let writes=0;
  const sheet={headers:gas.tables.Order_Master.slice(0,26),maxColumns:26,
    getLastColumn(){return this.headers.length},getMaxColumns(){return this.maxColumns},
    insertColumnsAfter(after,n){this.maxColumns+=n},
    getRange(row,col,rows,cols){return {
      getValues:()=>[sheet.headers.slice(col-1,col-1+cols)],
      setValue:value=>{while(sheet.headers.length<col-1)sheet.headers.push('');sheet.headers[col-1]=value;writes++}
    }}};
  gas.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){}})};
  gas.PropertiesService={getScriptProperties:()=>({getProperty:()=>'test'})};
  gas.SpreadsheetApp={openById:()=>({getSheetByName:name=>name==='Order_Master'?sheet:null}),flush(){}};
  const result=gas.migrateAllocation42();
  assert.equal(result.header,'Default_Sender_Employee_ID');
  assert.equal(sheet.headers[26],'Default_Sender_Employee_ID');
  gas.migrateAllocation42();
  assert.equal(writes,1);
  // 4.2 remains a narrow migration; later schema columns are owned by migrateAllocation50.
  assert.deepEqual([...sheet.headers],[...gas.tables.Order_Master.slice(0,27)]);
});

test('前端与 GAS 发货校验、个人库存分摊逻辑一致',()=>{
  const shared=readFileSync('src/shipping.js','utf8').replaceAll('\r','').split('export function holderStock')[0].replaceAll('export function','function').trim();
  assert.ok(readFileSync('gas/Code.gs','utf8').replaceAll('\r','').includes(shared));
});

test('代还只显示有余额的保管人和批次，部分归还保留余量',async()=>{
  const {returnBalances}=await import('../src/routing.js');
  const data={Inventory_Ledger:[row('甲',4),row('甲',-2),row('乙',5),row('乙',-5),{...row('甲',3),Lot_Spec_Tag:'Y'}]};
  const people=returnBalances(data,'I');
  assert.deepEqual([...people.keys()],['甲']);
  assert.deepEqual([...people.get('甲')],[['X',2],['Y',3]]);
});

test('员工独立建档、版本冲突及停用后排除历史推荐',async()=>{
 const db=database({});
 const {employee}=gas.saveEmployee_(db,{Employee_Name:' 赵工 ',Phone:'00123',Status:'Active'});
 assert.equal(employee.Employee_Name,'赵工');
 assert.equal(employee.Phone,'00123');
 assert.equal(db.tables.Partner_Master.rows.length,0);
 const {suggestions}=await import('../src/search.js');
 const data={Employee_Master:[employee],Order_Master:[{Our_DRI:'赵工'}]};
 assert.equal(suggestions('dri',data)[0].value,'赵工');
 data.Employee_Master=[gas.saveEmployee_(db,{...employee,Status:'Deprecated'}).employee];
 assert.equal(suggestions('dri',data).length,0);
 assert.throws(()=>gas.saveEmployee_(db,employee),/更新/);
});

test('共享排序按范围校验版本，冲突整批拒绝，恢复默认保留版本',()=>{
 const db=database({});
 const save=(...changes)=>gas.saveSortPreferences_(db,{changes});
 const order={key:'orders',ids:['O2','O1'],version:0};
 save(order);
 const table=db.tables.UI_Sort_Preference;
 assert.equal(table.byId.get('orders').data.Sort_Order_JSON,'["O2","O1"]');
 assert.throws(()=>save({...order,key:'lines:O1'},order),/其他人/);
 assert.equal(table.rows.length,1);
 save({...order,ids:[],version:1});
 assert.equal(table.byId.get('orders').data.Record_Version,2);
 assert.throws(()=>save({...order,key:'bad'}));
 assert.equal(db.tables.Order_Master.rows.length,0);
});

test('多物料调拨合并校验库存、分行配对，重复领用行与超领整批拒绝',()=>{
  const seed={Item_Master:[{Item_ID:'A'},{Item_ID:'B'}],
    Inventory_Ledger:['A','B'].map((id,i)=>({...row('',i+3,id),Location_Holder:'主仓库'})),
    Order_Master:[{Order_ID:'O',Order_Category:'INTERNAL',Partner_ID:'实验室',Status:'Open'}],
    Order_Line:['A','B'].map(Item_ID=>({Item_ID,Order_ID:'O',Order_Line_ID:'L'+Item_ID,Requested_Qty:2,Fulfilled_Qty:0,Line_Status:'Open'}))};
  const db=database(seed);
  const p={Movement_Type:'202_INTERNAL_MOVE',From_Location:'主仓库',To_Location:'实验室',Txn_Date:'2026-12-29'};
  const a={Item_ID:'A',Lot_Spec_Tag:'X',Qty:2},b={...a,Item_ID:'B'};
  const batch=(Items,Ref_Order_ID='')=>gas.recordTransferBatch_(db,{...p,Items,Ref_Order_ID});
  assert.throws(()=>batch([a,a]),/不足/);
  const x={...a,Ref_Order_ID:'O',Ref_Order_Line_ID:'LA'},y={...b,Ref_Order_ID:'O',Ref_Order_Line_ID:'LB'};
  assert.throws(()=>batch([x,x],'O'),/重复/);
  assert.throws(()=>batch([x,{...y,Qty:3}],'O'));
  assert.equal(db.requests.length,0);
  const prev=gas.Utilities.getUuid;
  let seq=0;gas.Utilities.getUuid=()=>String(++seq);
  try{
    const {ledger}=batch([x,y],'O');
    assert.equal(ledger.length,4);
    assert.equal(ledger[0].Movement_Group_ID,ledger[1].Movement_Group_ID);
    assert.notEqual(ledger[0].Movement_Group_ID,ledger[2].Movement_Group_ID);
    assert.equal(ledger.reduce((sum,r)=>sum+r.Qty_Delta,0),0);
    for(const id of ['LA','LB'])assert.equal(db.tables.Order_Line.byId.get(id).data.Fulfilled_Qty,2);
  }finally{gas.Utilities.getUuid=prev}
});

test('借出、延期、部分代还、全部归还与冲销均按借出流水处理',()=>{
  const db=database({Inventory_Ledger:[{...row('',20),Location_Holder:'主仓库'}]});
  let seq=0;const prev=gas.Utilities.getUuid;
  gas.Utilities.getUuid=()=>String(++seq);
  try{
    const issue={Movement_Type:'202_INTERNAL_MOVE',Item_ID:'I',Lot_Spec_Tag:'X',Qty:10,Txn_Date:'2026-12-27',From_Location:'主仓库',To_Location:'个人借用仓',Holder_Person:'甲'};
    const move=p=>gas.recordTransferOrAdjust_(db,p).ledger;
    assert.throws(()=>move(issue),/临时借用/);
    const loan={...issue,Loan_Type:'TEMPORARY',Expected_Return_Date:'2026-12-28'};
    assert.throws(()=>move({...loan,Expected_Return_Date:'2026-12-26'}),/日期/);
    const first=move(loan)[1],second=move(loan)[1];
    const list=()=>gas.currentLoans_(db),get=()=>list().find(r=>r.Ledger_ID===second.Ledger_ID);
    const change={Source_Ledger_ID:second.Ledger_ID,Change_Type:'EXTEND',New_Return_Date:'2027-01-02',Reason:'延期测试',Operator_Person:'丙',version:0,requestId:'x'};
    gas.changeLoanTerms_(db,change);
    assert.equal(get().due,'2027-01-02');
    assert.throws(()=>gas.changeLoanTerms_(db,change),/状态/);
    const back={...issue,From_Location:'个人借用仓',To_Location:'主仓库',Qty:4,Operator_Person:'乙'};
    assert.throws(()=>move(back),/请选择原借出/);
    back.Loan_Source_Ledger_ID=second.Ledger_ID;
    move(back);assert.equal(get().left,6);
    assert.equal(list().find(r=>r.Ledger_ID===first.Ledger_ID).left,10);
    assert.throws(()=>move({...back,Qty:7}),/不足/);
    const last=move({...back,Qty:6});
    assert.equal(get().status,'returned');
    gas.reverseLedgerEntry_(db,{Ledger_ID:last[1].Ledger_ID,Reason:'测试'});
    assert.equal(get().left,6);
    gas.changeLoanTerms_(db,{...change,version:1,Change_Type:'TO_LONG_TERM',requestId:'y'});
    assert.equal(get().status,'long');
    assert.equal(get().history.length,2);
    assert.equal(get().Expected_Return_Date,'2026-12-28');
  }finally{gas.Utilities.getUuid=prev}
});

test('连续组装批次不重号，冲销只影响对应批次并拦截无效耗料',()=>{
  const db=database({Item_Master:[{Item_ID:'A'},{Item_ID:'B'},{Item_ID:'K',Item_Type:'KIT'}],
    Inventory_Ledger:[{...row('',10,'A'),Location_Holder:'主仓库'}]});
  const build=(item='A',qty=1)=>gas.recordAssembly_(db,{Parent_Item_ID:'B',Produce_Qty:1,
    Components:[{Item_ID:item,Qty:qty,Lot_Spec_Tag:'X'}]});
  for(const invalid of [['B',1],['K',1],['',1],['A',0],['A',-2],['A',1.2]])
    assert.throws(()=>build(...invalid));
  assert.equal(db.requests.length,0);
  build();build();
  const entries=db.tables.Inventory_Ledger.rows.map(r=>r.data);
  assert.notEqual(entries[1].Assembly_Batch_ID,entries[3].Assembly_Batch_ID);
  const result=gas.reverseLedgerEntry_(db,{Ledger_ID:entries[3].Ledger_ID,Reason:'误组装'});
  assert.equal(result.ledger.length,2);
  assert.ok(!entries[1].Notes.includes('已冲销'));
});

test('虚拟包不能直接登记库存，盘点要求明确仓位、非零整数',()=>{
  const db=database({Item_Master:[{Item_ID:'K',Item_Type:'KIT'},{Item_ID:'I',Item_Type:'RAW'}]});
  const adjust=p=>gas.recordTransferOrAdjust_(db,{Movement_Type:'401_ADJUST',Item_ID:'I',Qty:2,Location_Holder:'主仓库',...p});
  assert.throws(()=>adjust({Item_ID:'K'}),/虚拟材料包/);
  for(const patch of [{Qty:1.2},{Qty:0},{Location_Holder:''},{Location_Holder:'个人借用仓'},{Movement_Type:'UNKNOWN'}])
    assert.throws(()=>adjust(patch));
  assert.equal(db.requests.length,0);
  assert.equal(adjust({}).ledger[0].Qty_Delta,2);
});

test('旧组装批号存在多笔产出时不允许整批冲销',()=>{
  const db=database({Inventory_Ledger:['A','B'].map((Item_ID,i)=>({
    Ledger_ID:'LD'+i,Item_ID,Movement_Type:'302_ASSY_PRODUCE',Qty_Delta:1,
    Location_Holder:'主仓库',Assembly_Batch_ID:'ASSY-OLD'
  }))});
  assert.throws(()=>gas.reverseLedgerEntry_(db,{Ledger_ID:'LD0',Reason:'撤销'}),/多笔产出/);
  assert.equal(db.requests.length,0);
});

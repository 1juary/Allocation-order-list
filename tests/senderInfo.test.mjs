import test from 'node:test';
import assert from 'node:assert/strict';
import {senderEmployeeById,senderFromEmployee,defaultSenderForOrder,defaultSenderForOrders,shipmentCorrections,missingSenderFields,outboundSenderRequirements} from '../src/senderInfo.js';
import {shipmentData,summarize,orderIds,shippingFilters} from '../src/shipmentReport.js';
import {drafts,reprintShipment} from '../src/components/deliveryNoteModal.js';
import {formalDraft} from '../src/components/formalDelivery.js';
import {senderFields} from '../src/components/employees.js';
import {renderOrderModalHtml} from '../src/components/orderModal.js';
import {createMockData} from '../src/mock.js';
import {createStore} from '../src/store.js';

const e={Employee_ID:'EMP-T',Employee_Name:'陈工',Company:'测试',Phone:'0123',Sender_Address:'地址',Status:'Active',Is_Archived:false};
const data=createMockData();
data.Employee_Master=[e];
data.Order_Master.find(o=>o.Order_ID==='ORD-202612-002').Default_Sender_Employee_ID='EMP-T';
test('default sender follows the explicit employee ID, never Our_DRI',()=>{
  assert.equal(senderEmployeeById(data,'EMP-T').Employee_ID,'EMP-T');
  assert.equal(senderFromEmployee(data,'EMP-T').Sender_Phone,'0123');
  assert.deepEqual(defaultSenderForOrder(data,{Our_DRI:'陈工'}),{});
  assert.equal(defaultSenderForOrder(data,{Default_Sender_Employee_ID:'EMP-T'}).Sender_Name,'陈工');
  assert.equal(defaultSenderForOrders(data,['ORD-202612-002']).Sender_Name,'陈工');
  assert.deepEqual(defaultSenderForOrders(data,['ORD-202612-002','ORD-202612-001']),{});
  const same=structuredClone(data);same.Order_Master.find(o=>o.Order_ID==='ORD-202612-001').Default_Sender_Employee_ID='EMP-T';
  assert.equal(defaultSenderForOrders(same,['ORD-202612-002','ORD-202612-001']).Sender_Name,'陈工');
  for(const list of [[{...e,Status:'Deprecated'}],[{...e,Is_Archived:true}]]){
    assert.equal(senderEmployeeById({Employee_Master:list},'EMP-T'),null);
  }
});
test('order-linked outbound sender requirements follow carrier and detect missing fields',()=>{
  const order={Order_ID:'O',Our_DRI:'陈工'};
  assert.deepEqual(outboundSenderRequirements(order,'顺丰'),{Sender_Company:true,Sender_Name:true,Sender_Phone:true,Sender_Address:true});
  assert.deepEqual(outboundSenderRequirements(order,'自提/面交'),{Sender_Company:true,Sender_Name:true,Sender_Phone:false,Sender_Address:false});
  assert.deepEqual(outboundSenderRequirements(null,'顺丰'),{Sender_Company:false,Sender_Name:false,Sender_Phone:false,Sender_Address:false});
  assert.deepEqual(missingSenderFields({Sender_Company:'',Sender_Name:'陈工',Sender_Phone:'',Sender_Address:''},order,'顺丰'),['Sender_Company','Sender_Phone','Sender_Address']);
  assert.deepEqual(missingSenderFields({Sender_Company:'',Sender_Name:'陈工'},order,'自提/面交'),['Sender_Company']);
  assert.deepEqual(missingSenderFields({},null,'顺丰'),[]);
});
test('planned formal note prefills the order default sender but never replaces an actual shipment snapshot',()=>{
  const base=drafts(data,['OL-002'])[0];
  assert.equal(formalDraft(base,data).Sender_Name,'陈工');
  assert.equal(formalDraft({...base,Sender_Name:'实发人',Sender_Company:'实发公司',Sender_Phone:'9',Sender_Address:'实发地'},data).Sender_Name,'实发人');
});
test('outbound sender panel is open, labeled for actual shipping and shows the matched employee',()=>{
  const html=senderFields(data,{Sender_Name:'陈工',Sender_Company:'测试',Sender_Phone:'0123',Sender_Address:'地址'},{open:true,required:true,title:'本次实际发货信息',labels:{Sender_Name:'实际发货人'}});
  assert.match(html,/class="optional-group sender-panel" data-sender open/);
  assert.match(html,/本次实际发货信息/);
  assert.match(html,/value="EMP-T" selected/);
  assert.match(html,/实际发货人/);
  assert.match(html,/data-sender-req="Sender_Company" hidden/);
});
test('order modal always contains the default sender module and keeps it separate from Our_DRI',()=>{
  for(const category of ['SO_FORMAL','PO_SUPPLIER']){
    const html=renderOrderModalHtml(data,category);
    assert.match(html,/id="ord-default-sender"/);
    assert.match(html,/name="Default_Sender_Employee_ID"/);
    assert.match(html,/value="EMP-T" selected/);
  }
  const edit=renderOrderModalHtml(data,'SO_FORMAL',{editOrder:{order:{...data.Order_Master.find(o=>o.Order_ID==='ORD-202612-002'),Our_DRI:'销售甲'},lines:[]}});
  assert.match(edit,/name="Our_DRI" value="销售甲"/);
  assert.match(edit,/name="Default_Sender_Employee_ID"/);
});
test('frontend refuses to silently drop default sender on a live GAS older than 4.2',async()=>{
  let called=false;
  const store=createStore(()=>{},{initialConfig:{gasUrl:'https://example.test/exec',token:'secret'},callGas:async()=>{called=true;return {schemaVersion:'4.1',data:createMockData()}}});
  await assert.rejects(()=>store.mutate('saveOrder',{order:{Order_Category:'SO_FORMAL',Default_Sender_Employee_ID:'EMP-T'},lines:[]}),/GAS 4\.2/);
  assert.equal(called,false);
});
test('draft uses the order default sender and reprint preserves actual sender',()=>{
  assert.equal(drafts(data,['OL-002'])[0].Sender_Name,'陈工');
  const d=structuredClone(data);
  d.Shipment_Header.find(x=>x.Shipment_ID==='SHP-003').Sender_Name='另一位';
  assert.equal(reprintShipment(d,'SHP-003').Sender_Name,'另一位');
});
test('correction clears stale destination ID and ignores unrelated changes',()=>{
  const s={Ship_To_Company:'旧公司',Ship_To_Partner_ID:'1',Sender_Name:'甲'};
  assert.deepEqual(shipmentCorrections(s,{Sender_Name:'甲',Tracking_No:'X'}),{});
  assert.deepEqual(shipmentCorrections(s,{Ship_To_Company:' 新公司 '}),{Ship_To_Company:'新公司',Ship_To_Partner_ID:''});
});
test('owners, actual senders and unconfirmed historical partners stay separate',()=>{
  const d=structuredClone(data);
  for(const o of d.Order_Master)o.External_Order_No='PO-X';
  const s=d.Shipment_Header.find(x=>x.Shipment_ID==='SHP-003');
  Object.assign(s,{Sender_Name:'乙',Ship_To_Company:'',Ship_To_Partner_ID:''});
  const source=shipmentData(d);
  assert.equal(orderIds(source,{owner:'陈工',shipper:'乙'}).size,1);
  assert.equal(orderIds(source,{owner:'陈工',shipper:'陈工'}).size,0);
  assert.equal(summarize(source,{shipper:'乙'}).rows[0].receiver,'未登记');
  assert.match(shippingFilters(source,{buyer:'不存在'}),/暂无发货记录/);
  assert.doesNotMatch(shippingFilters(source,{}),/未登记|未记录/);
  const a=source.rows[0],b={...a,buyerId:'another'};
  const both={lines:[],rows:[a,b]};
  assert.equal(summarize(both,{group:'po'}).groups.length,2);
  assert.equal(summarize(both,{group:'combined'}).groups.length,1);
  d.Shipment_Header[d.Shipment_Header.indexOf(s)]={...s,Sender_Name:'丙'};
  assert.equal(orderIds(shipmentData(d),{shipper:'丙'}).size,1);
});

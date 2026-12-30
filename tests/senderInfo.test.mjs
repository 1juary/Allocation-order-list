import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestedEmployee,suggestedSender,shipmentCorrections,missingSenderFields,outboundSenderRequirements} from '../src/senderInfo.js';
import {shipmentData,summarize,orderIds,shippingFilters} from '../src/shipmentReport.js';
import {drafts,reprintShipment} from '../src/components/deliveryNoteModal.js';
import {formalDraft} from '../src/components/formalDelivery.js';
import {senderFields} from '../src/components/employees.js';
import {createMockData} from '../src/mock.js';

const e={Employee_ID:'EMP-T',Employee_Name:'陈工',Company:'测试',Phone:'0123',Sender_Address:'地址'};
const data=createMockData();
data.Employee_Master=[e];
test('only one active employee may supply sender defaults',()=>{
  assert.equal(suggestedEmployee(data,['陈工']).Employee_ID,'EMP-T');
  assert.equal(suggestedSender(data,['陈工','陈工']).Sender_Phone,'0123');
  for(const owners of [['陈工',''],['陈工','张工'],['张工']])assert.deepEqual(suggestedSender(data,owners),{});
  for(const list of [[e,e],[{...e,Status:'Deprecated'}],[{...e,Is_Archived:true}]]){
    assert.deepEqual(suggestedSender({Employee_Master:list},['陈工']),{});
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
test('planned formal note prefills DRI employee but never replaces an actual shipment snapshot',()=>{
  const base=drafts(data,['OL-002'])[0];base.dri='陈工';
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
test('draft uses DRI and reprint preserves actual sender',()=>{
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

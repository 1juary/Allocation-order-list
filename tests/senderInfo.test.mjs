import test from 'node:test';
import assert from 'node:assert/strict';
import {suggestedSender,shipmentCorrections} from '../src/senderInfo.js';
import {shipmentData,summarize,orderIds,shippingFilters} from '../src/shipmentReport.js';
import {drafts,reprintShipment} from '../src/components/deliveryNoteModal.js';
import {createMockData} from '../src/mock.js';

const e={Employee_Name:'陈工',Company:'测试',Phone:'0123',Sender_Address:'地址'};
const data=createMockData();
data.Employee_Master=[e];
test('only one active employee may supply sender defaults',()=>{
  assert.equal(suggestedSender(data,['陈工','陈工']).Sender_Phone,'0123');
  for(const owners of [['陈工',''],['陈工','张工'],['张工']])assert.deepEqual(suggestedSender(data,owners),{});
  for(const list of [[e,e],[{...e,Status:'Deprecated'}],[{...e,Is_Archived:true}]]){
    assert.deepEqual(suggestedSender({Employee_Master:list},['陈工']),{});
  }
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

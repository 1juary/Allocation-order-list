import test from 'node:test';
import assert from 'node:assert/strict';
import {shipmentData,orderIds,summarize,shippingFilters,reportView} from '../src/shipmentReport.js';
import {renderOrdersView} from '../src/views/ordersView.js';
const data={
  Order_Master:['A','D'].map(id=>({Order_ID:id,Partner_ID:id,External_Order_No:'PO-001',Order_Category:'SO_FORMAL',Status:'Partial'})),
  Order_Line:['A','D'].map(id=>({Order_ID:id,Order_Line_ID:id,Requested_Qty:20,Item_ID:'X'})),
  Item_Master:[{Item_ID:'X',Unit:'pcs'}],
  Shipment_Header:['B','B','C','B','B'].map((v,i)=>({Shipment_ID:'S'+i,Ship_To_Company:v,Sender_Company:i===2?'Z':'Y',Ship_Date:'2026-01-0'+(i+1)})),
  Inventory_Ledger:[5,3,6,2,1].map((n,i)=>({Ref_Order_ID:i===4?'D':'A',Ref_Order_Line_ID:i===4?'D':'A',Shipment_ID:'S'+i,Qty_Delta:-n,Movement_Type:'201_DIRECT_OUT'}))
};
const s=shipmentData(data);
test('recipient subset leaves full PO progress intact',()=>{
  const f={po:'PO-001',buyer:'A',receiver:'B'};
  const r=summarize(s,f);
  assert.equal(r.lines.length,1);
  assert.equal(r.lines[0].sent,16);
  assert.equal(r.groups[0].amount,10);
  assert.equal(r.rows.length,3);
  assert.equal(summarize(s,{...f,from:'2026-01-02',to:'2026-01-02'}).groups[0].amount,3);
  assert.match(renderOrdersView(data,{filters:{orderView:'report',shipping:f}}),/4 pcs/);
  assert.match(reportView(s,f,''),/80%/);
});
test('same PO across buyers and same-parcel constraints',()=>{
  assert.equal(summarize(s,{group:'po'}).groups.length,2);
  assert.equal(orderIds(s,{sender:'Z',receiver:'B'}).size,0);
  assert.deepEqual([...orderIds(s,{receiver:'C'})],['A']);
});
test('count each parcel once across materials and exclude unrelated movements',()=>{
  const d=structuredClone(data);
  d.Order_Line.push({...d.Order_Line[0],Order_Line_ID:'L',Item_ID:'K'});
  d.Inventory_Ledger.push({...d.Inventory_Ledger[0],Ref_Order_Line_ID:'L'},{...d.Inventory_Ledger[0],Movement_Type:'202_INTERNAL_MOVE'});
  const source=shipmentData(d);
  assert.equal(source.rows.length,6);
  assert.match(reportView(source,{buyer:'A'},''),/筛选批次<strong>4</);
});
test('missing recipient stays unknown and unshipped lines remain visible',()=>{
  const source=shipmentData({...data,Shipment_Header:[],Inventory_Ledger:data.Inventory_Ledger.slice(0,1)});
  assert.equal(source.rows[0].receiver,'未登记');
  assert.equal(summarize(source,{status:'未发货'}).lines[0].order,'D');
});

test('PO filter uses the same native select as every other shipping filter',()=>{
  const html=shippingFilters(s,{});
  assert.match(html,/<select data-shipping="po">/);
  assert.match(html,/<option value="" selected>全部<\/option>/);
  assert.match(html,/<option value="PO-001"/);
  assert.doesNotMatch(html,/datalist|shipping-pos|list="shipping-pos"/);
});

test('missing company labels are display fallbacks, never selectable companies',()=>{
  const d=structuredClone(data);
  d.Shipment_Header[0]={Shipment_ID:'S0',Ship_To_Company:'',Sender_Company:'',Sender_Name:'',Ship_To_Name:''};
  const html=shippingFilters(shipmentData(d),{});
  assert.doesNotMatch(html,/value="未登记"|value="未记录"/);
  assert.match(html,/value="__missing__"\s*>仅看资料缺失/);
  assert.deepEqual(summarize(shipmentData(d),{receiver:'__missing__'}).rows.map(r=>r.batch),['S0']);
  assert.doesNotMatch(html,/暂无发货记录/);
});

test('buyer filter only offers outbound customers and keeps unfiltered order views intact',()=>{
  const d={
    Item_Master:[{Item_ID:'X',Item_Name:'物料',Unit:'pcs'}],
    Partner_Master:[{Partner_ID:'C',Partner_Name:'客户甲'},{Partner_ID:'L',Partner_Name:'实验室'}],
    Order_Master:[{Order_ID:'SO',Order_Category:'SO_FORMAL',Partner_ID:'C',Status:'Open'},
      {Order_ID:'INT',Order_Category:'INTERNAL',Partner_ID:'L',Status:'Open'}],
    Order_Line:[],Shipment_Header:[],Inventory_Ledger:[]
  };
  const source=shipmentData(d);
  assert.deepEqual([...orderIds(source,{})],['SO','INT']);
  assert.deepEqual([...orderIds(source,{buyer:'客户甲'})],['SO']);
  assert.deepEqual([...orderIds(source,{buyer:'实验室'})],[]);
  const html=shippingFilters(source,{});
  assert.match(html,/value="客户甲"/);
  assert.doesNotMatch(html,/value="实验室"/);
});

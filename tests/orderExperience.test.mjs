import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockData } from '../src/mock.js';
import { renderOrdersView } from '../src/views/ordersView.js';
import { renderCustomerPOView } from '../src/views/customerPOView.js';
import { reminders, message } from '../src/components/reminder.js';
import { suggestions } from '../src/search.js';
import { reprintShipment } from '../src/components/deliveryNoteModal.js';
import { shipmentDraft, formalSheet } from '../src/components/formalDelivery.js';
import { shipmentData, summarize } from '../src/shipmentReport.js';
import { stockWorkbook } from '../src/stockWorkbook.js';

const render = (filters={}) => renderOrdersView(createMockData(), {
  scope:'ALL', filters:{orderDimension:'flat',orderStatus:'ALL',orderView:'table',...filters}
});

test('订单菜单使用实际编号，进度和交期排序独立', () => {
  const sequence = field => [...render({orderSortField:field,orderSortDir:'asc'})
    .matchAll(/data-order-grip="ORD-202612-(\d+)"/g)].map(m=>m[1]);
  assert.deepEqual(sequence('progress').slice(0,2),['002','003']);
  assert.deepEqual(sequence('planned'),['004','001','005','002','003']);
  const html=render();
  assert.match(html,/data-duplicate="ORD-202612-002"/);
  assert.doesNotMatch(html,/data-duplicate="\$\{/);
});

test('正式 PO 检索、发货统计及范围内联想一致', () => {
  const data=createMockData();
  assert.match(render({orderQuery:'PO-X-20261201'}),/data-order-grip="ORD-202612-001"/);
  const source=shipmentData(data);
  assert.equal(source.lines.find(l=>l.order==='ORD-202612-001').po,'PO-X-20261201');
  assert.ok(summarize(source,{group:'combined'}).groups.some(g=>g.name==='无 PO · ORD-202612-002'));
  const choices=suggestions('orders-q',data,'','ALL','',{dimension:'flat',category:'RD_SAMPLE'});
  assert.ok(choices.some(x=>x.value==='ORD-202612-002'));
  assert.ok(!choices.some(x=>x.value==='ORD-202612-003'));
});

test('看板已完成命中可见，公司数按筛选后的可见公司计算', () => {
  assert.match(render({orderView:'board',orderQuery:'ORD-202612-005'}),
    /class="order-lane" open><summary><i data-lane="Done"/);
  assert.match(renderCustomerPOView(createMockData(),{scope:'Project-Beta',filters:{}}),/>0 家公司</);
});

test('已收齐一行的催交消息限定订单和料号，不取消其他行', () => {
  const [rows]=reminders(createMockData(),['OL-004'],'2026-12-31');
  for(const tone of [0,1,2]){
    const text=message(rows,tone);
    assert.match(text,/PO-Y-20261203/);
    assert.match(text,/ITM-003/);
    assert.match(text,/其他明细仍按原约定/);
    assert.doesNotMatch(text,/ITM-002/);
  }
});

test('补打以原包裹快照为准，不以当前通讯录还原收件人', () => {
  const data=createMockData();
  const draft=()=>shipmentDraft(reprintShipment(data,'SHP-003'),data);
  assert.equal(draft().recipientName,'');
  assert.equal(draft().recipientPhone,'');
  assert.match(formalSheet(draft(),'存根联'),/来源包裹：SHP-003/);
  Object.assign(data.Shipment_Header.find(s=>s.Shipment_ID==='SHP-003'),
    {Ship_To_Name:'历史收件人',Ship_To_Phone:'123'});
  assert.equal(draft().recipientName,'历史收件人');
  assert.equal(draft().recipientPhone,'123');
});

test('导出日期列写 Excel 日期序号，文本编号保持原样', async () => {
  const file=stockWorkbook([{label:'发货日期',width:20,date:true},{label:'编号',width:22}],
    [['2026-12-12','2026-12-12']],'发货明细');
  const xml=await file.text();
  assert.ok(xml.includes('<c r="A3" s="4"><v>'+(Date.UTC(2026,11,12)/86400000+25569)+'</v></c>'));
  assert.match(xml,/r="B3" s="3" t="inlineStr"/);
});

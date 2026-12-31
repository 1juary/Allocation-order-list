import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

import { createMockData } from '../src/mock.js';
import { companyPoGroups, convertCustomerPOLocal, openShipmentOrdersForPo, poMetrics, saveCustomerPOLocal, validateOrderAgainstPO } from '../src/customerPO.js';
import { renderCustomerPOView } from '../src/views/customerPOView.js';
import { renderOrdersView } from '../src/views/ordersView.js';
import { renderCustomerPOLineRow, renderCustomerPOFormHtml, renderConversionFormHtml } from '../src/components/customerPOModal.js';
import { renderActionDrawer } from '../src/components/actionDrawer.js';
import { renderOrderModalHtml } from '../src/components/orderModal.js';
import { createStore } from '../src/store.js';
import { shipmentData } from '../src/shipmentReport.js';

const gas = { Utilities: { formatDate: (_d, _tz, pattern) => pattern === 'yyMM' ? '2612' : pattern === 'yyyyMM' ? '202612' : '2026-12-30' }, console };
vm.runInNewContext(readFileSync('gas/Code.gs', 'utf8') + ';this.tables=TABLES;', gas);

function database(seed = {}) {
  const db = { requests: [], useApi: true, tables: {}, receipts: [] };
  for (const [name, headers] of Object.entries(gas.tables)) {
    db.tables[name] = gas.buildMemoryTable_(name, 1, headers, [headers, ...(seed[name] || []).map(row => headers.map(h => row[h] ?? ''))]);
  }
  return db;
}

function baseSeed() {
  return {
    Partner_Master: [
      { Partner_ID: 'C1', Partner_Name: '客户一', Partner_Type: 'Customer' },
      { Partner_ID: 'C2', Partner_Name: '客户二', Partner_Type: 'Customer' }
    ],
    Item_Master: [
      { Item_ID: 'A', Item_Name: '物料 A', Item_Type: 'FG', Status: 'Active', Unit: 'pcs' },
      { Item_ID: 'B', Item_Name: '物料 B', Item_Type: 'RAW', Status: 'Active', Unit: 'pcs' }
    ],
    Employee_Master: [{ Employee_ID: 'E1', Employee_Name: '发货员', Status: 'Active', Is_Archived: false }],
    Inventory_Ledger: [
      { Ledger_ID: 'L-A', Item_ID: 'A', Qty_Delta: 30, Location_Holder: '主仓库', Lot_Spec_Tag: 'X' },
      { Ledger_ID: 'L-B', Item_ID: 'B', Qty_Delta: 30, Location_Holder: '主仓库', Lot_Spec_Tag: 'X' }
    ]
  };
}

function makePo(db, type, company, no, lines) {
  return gas.saveCustomerPO_(db, { po: { PO_Type: type, Company_ID: company, PO_No: no, Project_ID: 'PX' }, lines }).po;
}

function makeOrder(db, po, lines, delivery = po.Company_ID) {
  return gas.saveOrder_(db, {
    order: { Order_Category: 'SO_FORMAL', Partner_ID: delivery, PO_ID: po.PO_ID, Project_ID: 'PX', Our_DRI: 'gu', Default_Sender_Employee_ID: 'E1', Status: 'Open' }, lines
  });
}

test('公司下正式单与 TMP 平级，独立配额且公司风险透出', () => {
  const data = createMockData();
  const groups = companyPoGroups(data);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].formal.length, 2);
  assert.equal(groups[0].temp.length, 1);
  assert.equal(poMetrics(data, 'CPO-001').complete, true);
  const formal = poMetrics(data, 'CPO-002');
  const temp = poMetrics(data, 'CPO-003');
  assert.equal(formal.ordered, 18);
  assert.equal(formal.shipped, 0);
  assert.equal(temp.ordered, 5);
  assert.equal(temp.shipped, 0);
  assert.equal(formal.po.Reference_PO_ID, '');
  assert.equal(temp.po.Reference_PO_ID, 'CPO-002');
});

test('白名单外物料和跨 ORD 配额均在写入前拦截，编辑本单不会重复占用自己', () => {
  const data = createMockData();
  let check = validateOrderAgainstPO(data, { poId: 'CPO-002', companyId: 'PRT-001', lines: [{ Item_ID: 'ITM-005', Requested_Qty: 1 }] });
  assert.equal(check.code, 'PO_ITEM_NOT_ALLOWED');
  check = validateOrderAgainstPO(data, { poId: 'CPO-002', companyId: 'PRT-001', lines: [{ Item_ID: 'ITM-001', Requested_Qty: 13 }] });
  assert.equal(check.code, 'PO_QUOTA_EXCEEDED');
  data.Order_Master.push({ Order_ID: 'ORD-A', Order_Category: 'SO_FORMAL', Partner_ID: 'PRT-001', PO_ID: 'CPO-002', Status: 'Open' });
  data.Order_Line.push({ Order_Line_ID: 'OL-A', Order_ID: 'ORD-A', Item_ID: 'ITM-001', PO_Line_ID: 'CPL-002', Requested_Qty: 8, Fulfilled_Qty: 3, Line_Status: 'Partial' });
  assert.equal(poMetrics(data, 'CPO-002').lines.find(l => l.PO_Line_ID === 'CPL-002').reserved, 5);
  check = validateOrderAgainstPO(data, { poId: 'CPO-002', companyId: 'PRT-001', orderId: 'ORD-A', lines: [{ Item_ID: 'ITM-001', Requested_Qty: 12, Fulfilled_Qty: 3 }] });
  assert.equal(check.ok, true);
  check = validateOrderAgainstPO(data, { poId: 'CPO-002', companyId: 'PRT-001', lines: [{ Item_ID: 'ITM-001', Requested_Qty: 5 }] });
  assert.equal(check.code, 'PO_QUOTA_EXCEEDED');
});

test('GAS：外料与超量阻断，多个 ORD 共享授权量，实发与待发不双算', () => {
  const db = database(baseSeed());
  const po = makePo(db, 'FORMAL', 'C1', 'PO-001', [{ Item_ID: 'A', Ordered_Qty: 20 }]);
  const first = makeOrder(db, po, [{ Item_ID: 'A', Requested_Qty: 12, Planned_Date: '2026-12-31' }]);
  assert.equal(first.lines[0].PO_Line_ID, po.PO_LINE_ID || db.tables.Customer_PO_Line.rows[0].data.PO_Line_ID);
  assert.throws(() => makeOrder(db, po, [{ Item_ID: 'B', Requested_Qty: 1 }]), err => err.code === 'PO_ITEM_NOT_ALLOWED');
  assert.throws(() => makeOrder(db, po, [{ Item_ID: 'A', Requested_Qty: 9 }]), err => err.code === 'PO_QUOTA_EXCEEDED');
  const second = makeOrder(db, po, [{ Item_ID: 'A', Requested_Qty: 8 }]);
  assert.equal(second.lines[0].Requested_Qty, 8);
  assert.deepEqual([...gas.poCommittedByLine_(db, po.PO_ID).values()], [20]);
  assert.throws(() => makeOrder(db, { ...po, PO_ID: '' }, [{ Item_ID: 'A', Requested_Qty: 1 }]), err => err.code === 'PO_REQUIRED');
});

test('GAS 5.1：契约公司由 PO 固定，ORD 可保留不同交付对象并正常出库', () => {
  const db = database(baseSeed());
  const po = makePo(db, 'FORMAL', 'C1', 'PO-CONTRACT', [{ Item_ID: 'A', Ordered_Qty: 3 }]);
  const order = makeOrder(db, po, [{ Item_ID: 'A', Requested_Qty: 3 }], 'C2');
  const saved = db.tables.Order_Master.byId.get(order.order.Order_ID).data;
  assert.equal(saved.PO_ID, po.PO_ID);
  assert.equal(saved.Contract_Company_ID, 'C1');
  assert.equal(saved.Partner_ID, 'C2');
  const out = gas.recordOutbound_(db, {
    Items: [{ Item_ID: 'A', Qty: 1, Lot_Spec_Tag: 'X', Ref_Order_ID: order.order.Order_ID, Ref_Order_Line_ID: order.lines[0].Order_Line_ID }],
    Partner_ID: 'C2', Location_Holder: '主仓库', Carrier: '自提/面交', Sender_Company: '我方', Sender_Name: '发货员'
  });
  assert.equal(out.shipment.Partner_ID, 'C2');
  assert.equal(db.tables.Order_Line.byId.get(order.lines[0].Order_Line_ID).data.Fulfilled_Qty, 1);
  assert.equal(db.tables.Order_Master.byId.get(order.order.Order_ID).data.Partner_ID, 'C2');
});

test('GAS 5.1：把历史未归属 ORD 分配到 PO 时保留交付对象，写契约公司并整体校验配额', () => {
  const db = database(baseSeed());
  const legacyBase = { Order_Category: 'SO_FORMAL', Partner_ID: 'C2', Project_ID: 'PX', Our_DRI: 'gu', Default_Sender_Employee_ID: 'E1', Status: 'Open' };
  const l1 = gas.saveOrder_(db, { order: legacyBase, lines: [{ Item_ID: 'A', Requested_Qty: 2, Planned_Date: '2027-01-01' }] });
  const l2 = gas.saveOrder_(db, { order: legacyBase, lines: [{ Item_ID: 'A', Requested_Qty: 2, Planned_Date: '2027-01-02' }] });
  const po = makePo(db, 'FORMAL', 'C1', 'PO-ASSIGN', [{ Item_ID: 'A', Ordered_Qty: 3 }]);
  assert.throws(() => gas.assignOrdersToCustomerPO_(db, { poId: po.PO_ID, orderIds: [l1.order.Order_ID, l2.order.Order_ID] }), err => err.code === 'PO_QUOTA_EXCEEDED');
  assert.equal(db.tables.Order_Master.byId.get(l1.order.Order_ID).data.PO_ID || '', '');
  const result = gas.assignOrdersToCustomerPO_(db, { poId: po.PO_ID, orderIds: [l1.order.Order_ID] });
  assert.deepEqual([...result.assigned], [l1.order.Order_ID]);
  const saved = db.tables.Order_Master.byId.get(l1.order.Order_ID).data;
  assert.equal(saved.PO_ID, po.PO_ID);
  assert.equal(saved.Contract_Company_ID, 'C1');
  assert.equal(saved.Partner_ID, 'C2');
  assert.equal(saved.External_Order_No, 'PO-ASSIGN');
  assert.equal(db.tables.Order_Line.byId.get(l1.lines[0].Order_Line_ID).data.PO_Line_ID, db.tables.Customer_PO_Line.rows.find(r => r.data.PO_ID === po.PO_ID).data.PO_Line_ID);
  assert.equal(gas.assignOrdersToCustomerPO_(db, { poId: po.PO_ID, orderIds: [l1.order.Order_ID] }).skipped[0], l1.order.Order_ID);
  assert.throws(() => gas.assignOrdersToCustomerPO_(db, { poId: po.PO_ID, orderIds: [l2.order.Order_ID] }), err => err.code === 'PO_QUOTA_EXCEEDED');
  assert.ok(db.tables.PO_Change_Log.rows.some(r => r.data.Event_Type === 'ASSIGN_ORDERS'));
});

test('GAS：同公司多 ORD 共用一个 Shipment，按各行独立核销；跨公司合包被拒绝', () => {
  const db = database(baseSeed());
  const p1 = makePo(db, 'FORMAL', 'C1', 'PO-A', [{ Item_ID: 'A', Ordered_Qty: 3 }]);
  const p2 = makePo(db, 'TEMP', 'C1', '', [{ Item_ID: 'B', Ordered_Qty: 2 }]);
  const p3 = makePo(db, 'FORMAL', 'C2', 'PO-B', [{ Item_ID: 'B', Ordered_Qty: 1 }]);
  const o1 = makeOrder(db, p1, [{ Item_ID: 'A', Requested_Qty: 3 }]);
  const o2 = makeOrder(db, p2, [{ Item_ID: 'B', Requested_Qty: 2 }]);
  const o3 = makeOrder(db, p3, [{ Item_ID: 'B', Requested_Qty: 1 }]);
  const row = (order, item, qty) => ({ Item_ID: item, Qty: qty, Lot_Spec_Tag: 'X', Ref_Order_ID: order.order.Order_ID, Ref_Order_Line_ID: order.lines[0].Order_Line_ID });
  assert.throws(() => gas.recordOutbound_(db, { Items: [row(o1, 'A', 1), row(o3, 'B', 1)], Partner_ID: 'C1', Location_Holder: '主仓库', Carrier: '自提/面交', Sender_Company: '我方', Sender_Name: '发货员' }), /交付对象相同/);
  const out = gas.recordOutbound_(db, { Items: [row(o1, 'A', 1), row(o2, 'B', 2)], Partner_ID: 'C1', Location_Holder: '主仓库', Carrier: '自提/面交', Sender_Company: '我方', Sender_Name: '发货员' });
  assert.equal(out.ledger.length, 2);
  assert.ok(out.ledger.every(l => l.Shipment_ID === out.shipment.Shipment_ID));
  assert.equal(db.tables.Order_Line.byId.get(o1.lines[0].Order_Line_ID).data.Fulfilled_Qty, 1);
  assert.equal(db.tables.Order_Line.byId.get(o2.lines[0].Order_Line_ID).data.Fulfilled_Qty, 2);
  assert.deepEqual([...gas.poCommittedByLine_(db, p1.PO_ID).values()], [3]);
  assert.deepEqual([...gas.poCommittedByLine_(db, p2.PO_ID).values()], [2]);
});

test('GAS：独立转正保留内部 ID；多 TMP 合并为新正式 PO 时聚合授权并重绑 ORD', () => {
  const db = database(baseSeed());
  const t1 = makePo(db, 'TEMP', 'C1', '', [{ Item_ID: 'A', Ordered_Qty: 3 }, { Item_ID: 'B', Ordered_Qty: 2 }]);
  const t2 = makePo(db, 'TEMP', 'C1', '', [{ Item_ID: 'A', Ordered_Qty: 4 }]);
  const o1 = makeOrder(db, t1, [{ Item_ID: 'A', Requested_Qty: 2 }, { Item_ID: 'B', Requested_Qty: 2 }]);
  const o2 = makeOrder(db, t2, [{ Item_ID: 'A', Requested_Qty: 4 }]);
  db.tables.Order_Line.byId.get(o1.lines[0].Order_Line_ID).data.Fulfilled_Qty = 1;
  const promoted = gas.convertCustomerPO_(db, { mode: 'promote', sourcePoIds: [t1.PO_ID], officialPoNo: 'PO-SIGNED' });
  assert.equal(promoted.po.PO_ID, t1.PO_ID);
  assert.equal(db.tables.Order_Master.byId.get(o1.order.Order_ID).data.External_Order_No, 'PO-SIGNED');
  assert.equal(db.tables.Order_Line.byId.get(o1.lines[0].Order_Line_ID).data.PO_Line_ID, o1.lines[0].PO_Line_ID);
  const mergeDb = database(baseSeed());
  const m1 = makePo(mergeDb, 'TEMP', 'C1', '', [{ Item_ID: 'A', Ordered_Qty: 3 }, { Item_ID: 'B', Ordered_Qty: 2 }]);
  const m2 = makePo(mergeDb, 'TEMP', 'C1', '', [{ Item_ID: 'A', Ordered_Qty: 4 }]);
  const mo1 = makeOrder(mergeDb, m1, [{ Item_ID: 'A', Requested_Qty: 2 }, { Item_ID: 'B', Requested_Qty: 2 }]);
  const mo2 = makeOrder(mergeDb, m2, [{ Item_ID: 'A', Requested_Qty: 4 }]);
  mergeDb.tables.Order_Line.byId.get(mo1.lines[0].Order_Line_ID).data.Fulfilled_Qty = 1;
  const merged = gas.convertCustomerPO_(mergeDb, { mode: 'combine', sourcePoIds: [m1.PO_ID, m2.PO_ID], officialPoNo: 'PO-COMBINED', projectId: 'PX' });
  assert.equal(merged.lines.find(l => l.Item_ID === 'A').Ordered_Qty, 7);
  assert.equal(merged.lines.find(l => l.Item_ID === 'B').Ordered_Qty, 2);
  assert.deepEqual(new Set(merged.movedOrders), new Set([mo1.order.Order_ID, mo2.order.Order_ID]));
  for (const marker of [mo1, mo2]) {
    assert.equal(mergeDb.tables.Order_Master.byId.get(marker.order.Order_ID).data.PO_ID, merged.po.PO_ID);
    assert.equal(mergeDb.tables.Order_Line.byId.get(marker.lines[0].Order_Line_ID).data.Fulfilled_Qty, marker === mo1 ? 1 : 0);
  }
  assert.equal(mergeDb.tables.Customer_PO.byId.get(m1.PO_ID).data.Status, 'Merged');
  assert.equal(mergeDb.tables.Customer_PO.byId.get(m1.PO_ID).data.Resolved_PO_ID, merged.po.PO_ID);
  assert.ok(db.tables.PO_Change_Log.rows.some(r => r.data.Event_Type === 'PROMOTE'));
  const events = mergeDb.tables.PO_Change_Log.rows.map(r => r.data.Event_Type);
  assert.equal(events.filter(x => x === 'MERGE').length, 2);
});

test('GAS：已占用授权不能下调，改绑其他 PO 和历史实发均被拦截', () => {
  const db = database(baseSeed());
  const p1 = makePo(db, 'FORMAL', 'C1', 'PO-1', [{ Item_ID: 'A', Ordered_Qty: 5 }]);
  const p2 = makePo(db, 'FORMAL', 'C1', 'PO-2', [{ Item_ID: 'A', Ordered_Qty: 10 }]);
  const o = makeOrder(db, p1, [{ Item_ID: 'A', Requested_Qty: 4 }]);
  const line = db.tables.Customer_PO_Line.rows.find(r => r.data.PO_ID === p1.PO_ID).data;
  assert.throws(() => gas.saveCustomerPO_(db, { po: p1, lines: [{ ...line, Ordered_Qty: 3 }] }), err => err.code === 'PO_QUOTA_BELOW_COMMITTED');
  assert.throws(() => gas.saveOrder_(db, { order: { ...o.order, PO_ID: p2.PO_ID }, lines: o.lines }), /不能直接换绑/);
});

test('本地演示：公司归属保存 TMP、弱参考不参与归属，合并保持审计与进度', () => {
  const data = createMockData();
  const created = saveCustomerPOLocal(data, { po: { PO_Type: 'TEMP', Company_ID: 'PRT-001', Project_ID: 'Project-Alpha', Reference_PO_ID: 'CPO-002' }, lines: [{ Item_ID: 'ITM-005', Ordered_Qty: 2, Planned_Date: '2027-01-20' }] });
  assert.equal(created.po.Company_ID, 'PRT-001');
  assert.equal(created.po.Reference_PO_ID, 'CPO-002');
  assert.match(created.po.PO_No, /^TMP-\d{4}-\d{2}$/);
  const before = poMetrics(data, 'CPO-002').ordered;
  data.Customer_PO.find(p => p.PO_ID === created.po.PO_ID).Reference_PO_ID = '';
  assert.equal(poMetrics(data, 'CPO-002').ordered, before);
  const result = convertCustomerPOLocal(data, { mode: 'combine', sourcePoIds: [created.po.PO_ID], targetPoId: 'CPO-002' });
  assert.equal(result.lines.find(l => l.Item_ID === 'ITM-005').Ordered_Qty, 2);
  assert.equal(data.Customer_PO.find(p => p.PO_ID === created.po.PO_ID).Resolved_PO_ID, 'CPO-002');
  assert.ok(data.PO_Change_Log.some(l => l.Event_Type === 'MERGE'));
});

test('本地订单保留交付对象，契约公司从 PO 写入；发货汇总按下单契约公司而非收件方统计', async () => {
  const store = createStore(() => {}, { initialConfig: null, localStorage: undefined, sessionStorage: undefined });
  const data = store.state.data;
  data.Partner_Master.push({ Partner_ID: 'PRT-DELIVERY', Partner_Name: '交付对象公司', Partner_Type: 'Customer', Is_Archived: false });
  const result = await store.mutate('saveOrder', {
    order: { Order_Category: 'SO_FORMAL', Project_ID: 'Project-Alpha', Partner_ID: 'PRT-DELIVERY', PO_ID: 'CPO-002', Contact_ID: '', Our_DRI: '测试员', Default_Sender_Employee_ID: 'EMP-001', Purpose_Background: '契约与交付分离测试', Status: 'Open' },
    lines: [{ Item_ID: 'ITM-001', Requested_Qty: 11, Fulfilled_Qty: 0, Planned_Date: '2027-03-01' }]
  });
  assert.equal(result.result.order.PO_ID, 'CPO-002');
  assert.equal(result.result.order.Contract_Company_ID, 'PRT-001');
  assert.equal(result.result.order.Partner_ID, 'PRT-DELIVERY');
  const shipped = shipmentData(data, 'ALL').rows.find(r => r.order === 'ORD-202612-001');
  assert.equal(shipped.buyerId, 'PRT-001');
  assert.equal(shipped.buyer, '客户 X（装备制造）');
});

test('公司视图平级展示正式与临时区域，默认藏已完成但保留风险摘要和三个入口', () => {
  const data = createMockData();
  const html = renderCustomerPOView(data, { scope: 'ALL', filters: { expandedCompanies: ['PRT-001'] } });
  for (const text of ['按公司', '按订单平铺', '按出货单 ORD', '正式订单', '临时订单（待补签）', 'PO-X-20261220', 'TMP-2612-01', '参考 PO-X-20261220', '新建出货单', '转正 / 合并']) assert.ok(html.includes(text), text);
  assert.ok(html.includes('显示已履约 / 已合并 (1)'));
  assert.equal(html.includes('PO-X-20261201'), false);
  const history = renderCustomerPOView(data, { scope: 'ALL', filters: { expandedCompanies: ['PRT-001'], showCompletedPOs: true } });
  assert.ok(history.includes('PO-X-20261201'));
});

test('客户 PO 多物料白名单提供内联展开箭头，单项不显示，展开后列出全部物料与授权量', () => {
  const data = createMockData();
  const base = { expandedCompanies: ['PRT-001'], expandedPoRows: [] };
  const collapsed = renderCustomerPOView(data, { scope: 'ALL', filters: base });
  assert.match(collapsed, /class="po-items-toggle" data-toggle-po-items="CPO-002" aria-expanded="false"/);
  assert.equal(collapsed.includes('data-toggle-po-items="CPO-003"'), false);
  assert.equal(collapsed.includes('data-po-lines="CPO-002"'), false);
  const expanded = renderCustomerPOView(data, { scope: 'ALL', filters: { ...base, expandedPoRows: ['CPO-002'] } });
  assert.match(expanded, /class="po-items-toggle" data-toggle-po-items="CPO-002" aria-expanded="true"/);
  const panel = expanded.match(/<div class="po-expand-panel" id="po-lines-CPO-002"[\s\S]*?<\/div><\/div>/)?.[0] || '';
  assert.equal((panel.match(/class="po-expand-line"/g) || []).length, 2);
  assert.ok(panel.includes('物料 A · 智能终端整机（组装成品）'));
  assert.ok(panel.includes('物料 C · 接口主控板 V2'));
  assert.ok(panel.includes('12 套') && panel.includes('6 pcs'));
});

test('公司视图可独立滚动浏览多公司，白名单明细为带完整提示的紧凑单行', () => {
  const css = readFileSync('styles/customer-po.css', 'utf8');
  assert.match(css, /\.po-company-list\{[^}]*align-content:start;grid-auto-rows:max-content[^}]*overscroll-behavior:contain/, '固定滚动区域时公司卡片不得被 grid 压扁');
  assert.match(css, /\.customer-po-register>\.po-company-list\{flex:1 1 auto;min-height:0;overflow-y:auto\}/, '公司列表占用剩余视口高度并独立纵向滚动');
  assert.match(css, /\.customer-po-register>\.po-head,\.customer-po-register>\.po-legacy-note\{flex:none\}/, '顶部工具区与提示不随公司列表滚走');
  assert.ok(css.includes('.po-company-list::-webkit-scrollbar{width:10px}'));
  assert.match(css, /\.po-expand-line\{[^}]*min-height:28px;padding:3px 2px;border-top/, '明细行压低最小高度与上下内边距');
  assert.ok(css.includes('.po-expand-line>span{display:flex;align-items:baseline;gap:6px;min-width:0;flex:1}'));
  assert.ok(css.includes('.po-expand-line>b{flex:none;margin-left:auto;'));

  const data = createMockData();
  const expanded = renderCustomerPOView(data, { scope: 'ALL', filters: { expandedCompanies: ['PRT-001'], expandedPoRows: ['CPO-002'] } });
  const panel = expanded.match(/<div class="po-expand-panel" id="po-lines-CPO-002"[\s\S]*?<\/div><\/div>/)?.[0] || '';
  assert.ok(panel.includes('<strong title="物料 A · 智能终端整机（组装成品）">物料 A · 智能终端整机（组装成品）</strong>'));
  assert.ok(panel.includes('<small title="ITM-001 · 计划 2027-01-15">ITM-001 · 计划 2027-01-15</small>'));
  assert.equal((panel.match(/ title="/g) || []).length, 4, '两项物料的名称与料号日期均保留完整悬停提示');
});

test('客户 PO 新界面遵循公共控件、卡片、状态色和吸底操作栏规范', () => {
  const data = createMockData();
  const view = renderCustomerPOView(data, { scope: 'ALL', filters: { expandedCompanies: ['PRT-001'] } });
  const form = renderCustomerPOFormHtml(data, { type: 'FORMAL', companyId: 'PRT-001' });
  const convert = renderConversionFormHtml(data, 'CPO-003');
  const css = readFileSync('styles/customer-po.css', 'utf8');
  assert.ok(view.includes('po-row po-row-head'));
  assert.ok(view.includes('class="po-company-summary"'));
  assert.ok(view.includes('class="po-company-actions"'));
  assert.ok(form.includes('class="cpo-card"'));
  assert.ok(form.includes('class="cpo-lines-head"'));
  assert.ok(form.includes('dialog-actions cpo-dialog-actions'));
  assert.ok(form.includes('data-close="modal-dialog"'));
  assert.ok(convert.includes('class="cpo-choice"'));
  assert.ok(convert.includes('class="cpo-preview-scroll"'));
  for (const rule of ['var(--ui-control', 'var(--ui-small', '.cpo-card{', '.cpo-line-row{', '#action-drawer-form .out-peer-wrap{', '@media(max-width:560px)']) assert.ok(css.includes(rule), rule);
});

test('客户 PO 表单加宽并复用发起发货的搜索型物料选择器，已占用物料在其余行停用', () => {
  const css = readFileSync('styles/customer-po.css', 'utf8');
  assert.match(css, /dialog\.center-modal:has\(#customer-po-form\),dialog\.center-modal:has\(#customer-po-convert-form\)\{width:min\(1120px,calc\(100vw - 2rem\)\)\}/);
  const modal = readFileSync('src/components/customerPOModal.js', 'utf8');
  assert.ok(modal.includes('<select data-lookup="item" class="cpo-item${selectedLabel ? \'\' : \' is-placeholder\'}"'));
  assert.ok(modal.includes('option.disabled = duplicate;'));
  assert.ok(modal.includes('option.hidden = duplicate;'));
  assert.ok(modal.includes("lines.addEventListener('change', e => { if (e.target.matches('.cpo-item')) syncItemChoices(); });"));
  assert.match(readFileSync('src/draftUi.js', 'utf8'), /const item = row\.querySelector\('\.cpo-item'\); if \(item\) \{ item\.value = rec\.Item_ID \|\| ''; item\.classList\.toggle\('is-placeholder', !item\.value\); fire\(item\); \}/);

  const data = createMockData();
  const selected = renderCustomerPOLineRow(data, { PO_Line_ID: 'CPL-003', Item_ID: 'ITM-003', Ordered_Qty: 6, Planned_Date: '2027-01-15', Notes: '配套' });
  assert.match(selected, /<select data-lookup="item" class="cpo-item" aria-label="白名单物料" title="ITM-003 · 物料 C · 接口主控板 V2 · PN-SER-201" required>/);
  assert.ok(selected.includes('>ITM-003 · 物料 C · 接口主控板 V2 · PN-SER-201</option>'));
  const blank = renderCustomerPOLineRow(data, {});
  assert.match(blank, /class="cpo-item is-placeholder" aria-label="白名单物料" title=""/);
  assert.equal(blank.includes('PN-SER-201</option>'), true, '新行也提供带图号的完整物料候选');
});

test('客户 PO 的发起发货只绑定该 PO 的待发 ORD；没有待发 ORD 时明确新建出货单', () => {
  const data = createMockData();
  const addOrder = (id, overrides = {}, lineOverrides = {}) => {
    data.Order_Master.push({ Order_ID: id, Order_Category: 'SO_FORMAL', PO_ID: 'CPO-002', Partner_ID: 'PRT-001', Contact_ID: 'CNT-001', Status: 'Open', ...overrides });
    data.Order_Line.push({ Order_Line_ID: `OL-${id}`, Order_ID: id, Item_ID: 'ITM-001', Requested_Qty: 12, Fulfilled_Qty: 0, Line_Status: 'Open', Planned_Date: '2027-02-01', ...lineOverrides });
  };
  addOrder('ORD-X-DONE', { Status: 'Done' });
  addOrder('ORD-X-CANCELLED', { Status: 'Cancelled' });
  addOrder('ORD-X-EXHAUSTED', {}, { Requested_Qty: 12, Fulfilled_Qty: 12, Line_Status: 'Partial' });
  addOrder('ORD-X-LINE-DONE', {}, { Line_Status: 'Done' });
  addOrder('ORD-X-RD', { Order_Category: 'RD_SAMPLE' });
  assert.deepEqual(openShipmentOrdersForPo(data, 'CPO-002'), [], '完成、取消、已发齐及非正式订单均不算待发');
  let html = renderCustomerPOView(data, { scope: 'ALL', filters: { expandedCompanies: ['PRT-001'] } });
  assert.equal(html.includes('data-dispatch-po="CPO-002"'), false);
  assert.equal((html.match(/data-new-ord-for-po="CPO-002"/g) || []).length, 1);
  assert.match(html, /data-new-ord-for-po="CPO-002"[^>]*>新建出货单</);

  addOrder('ORD-X-LATE', {}, { Planned_Date: '2027-03-05' });
  addOrder('ORD-X-EARLY', {}, { Planned_Date: '2027-01-20' });
  addOrder('ORD-X-OTHER-PO', { PO_ID: 'CPO-003' }, { Planned_Date: '2027-01-01' });
  const open = openShipmentOrdersForPo(data, 'CPO-002');
  assert.deepEqual(open.map(entry => entry.order.Order_ID), ['ORD-X-EARLY', 'ORD-X-LATE']);
  assert.equal(open.every(entry => entry.lines.length === 1 && entry.lines[0].Item_ID === 'ITM-001'), true);
  html = renderCustomerPOView(data, { scope: 'ALL', filters: { expandedCompanies: ['PRT-001'] } });
  assert.match(html, /data-dispatch-po="CPO-002"[^>]*>发起发货</);
  assert.equal((html.match(/data-new-ord-for-po="CPO-002"/g) || []).length, 1, '仍保留新建下一张 ORD 的独立入口');
  assert.match(html, /data-new-ord-for-po="CPO-002"[^>]*>新建出货单</);
  assert.equal(html.includes('data-dispatch-po="CPO-001"'), false, '已履约历史 PO 不提供发起发货');

  const drawer = renderActionDrawer('outbound', data, { PO_ID: 'CPO-002' });
  assert.ok(drawer.includes('data-out-po-id="CPO-002"'));
  assert.match(drawer, /id="out-order-select" required>/);
  assert.ok(drawer.includes('— 选择该客户 PO 下的待发 ORD —'));
  const options = drawer.match(/<select data-lookup="order" id="out-order-select"[^>]*>[\s\S]*?<\/select>/)?.[0] || '';
  assert.ok(options.includes('ORD-X-EARLY') && options.includes('ORD-X-LATE'));
  assert.equal(options.includes('ORD-X-EXHAUSTED'), false, '状态尚未收口但余量为零的 ORD 也不提供，避免带入虚假的 1 件');
  assert.equal(options.includes('ORD-X-OTHER-PO') || options.includes('ORD-202612-002'), false, '从客户 PO 进入时只列该 PO 的待发 ORD');
});

test('表单显示公司、正式编号或 TMP 弱引用、白名单列；转正页提供三种目标方式', () => {
  const data = createMockData();
  const formal = renderCustomerPOFormHtml(data, { type: 'FORMAL', companyId: 'PRT-001' });
  assert.ok(formal.includes('正式合同号 / 客户 PO 号'));
  assert.ok(formal.includes('物料白名单与授权量'));
  const temp = renderCustomerPOFormHtml(data, { type: 'TEMP', companyId: 'PRT-001', prefillItemId: 'ITM-005', prefillQty: 3 });
  assert.ok(temp.includes('参考正式 PO（选填弱引用）'));
  assert.ok(temp.includes('保存后自动生成 TMP 短号'));
  const convert = renderConversionFormHtml(data, 'CPO-003');
  for (const value of ['promote', 'combine-new', 'combine-existing']) assert.ok(convert.includes(`value="${value}"`));
  assert.ok(convert.includes('合并差异预览'));
  const orderForm = renderOrderModalHtml(data, 'SO_FORMAL', { poId: 'CPO-002' });
  assert.ok(orderForm.includes('交付对象（签约公司由客户 PO 确定）'));
});

test('旧 GAS 不会静默丢掉客户 PO 写入或绑定字段', async () => {
  let called = false;
  const store = createStore(() => {}, { initialConfig: { gasUrl: 'https://example.test/exec', token: 'secret' }, callGas: async () => { called = true; return { schemaVersion: '4.2', data: createMockData() }; } });
  await assert.rejects(() => store.mutate('saveCustomerPO', { po: {}, lines: [] }), /GAS 5\.1/);
  await assert.rejects(() => store.mutate('saveOrder', { order: { Order_Category: 'SO_FORMAL', PO_ID: 'CPO-002' }, lines: [] }), /GAS 5\.1/);
  assert.equal(called, false);
});

test('网页先发布而 GAS 仍是旧版时自动保留原订单台账，不显示空白公司视图', () => {
  const legacy = createMockData();
  delete legacy.Customer_PO; delete legacy.Customer_PO_Line; delete legacy.PO_Change_Log;
  const html = renderOrdersView(legacy, { scope: 'ALL', filters: { orderDimension: 'company', orderCategory: 'ALL', orderStatus: 'ALL' } });
  assert.ok(html.includes('class="orders-table"'));
  assert.ok(html.includes('ORD-202612-001'));
  assert.equal(html.includes('data-order-dimension='), false);
});

test('发货抽屉提供同公司 ORD 选择，并保留逐行订单引用', () => {
  const data = createMockData();
  const html = renderActionDrawer('outbound', data, {});
  assert.ok(html.includes('id="out-peer-wrap"'));
  assert.ok(html.includes('同交付对象合包'));
  assert.ok(html.includes('class="out-peer-options"'));
  assert.ok(html.includes('data-ref-order'));
});

test('GAS 5.0 迁移只追加两个关联列并创建三张新表，可重复运行', () => {
  const sheets = {};
  let writes = 0;
  const make = (name, headers = [], max = headers.length) => sheets[name] = {
    headers, max, getLastColumn() { return this.headers.length; }, getMaxColumns() { return this.max; },
    insertColumnsAfter(_after, n) { this.max += n; },
    getRange(row, col, _rows, cols = 1) { return {
      getValues: () => [this.headers.slice(col - 1, col - 1 + cols)],
      setValue: value => { while (this.headers.length < col - 1) this.headers.push(''); this.headers[col - 1] = value; writes++; },
      setValues: values => { if (row !== 1 || cols !== values[0].length) throw Error('bad range'); this.headers = [...values[0]]; writes++; }
    }; }
  };
  make('Order_Master', gas.tables.Order_Master.slice(0, 27), 27);
  make('Order_Line', gas.tables.Order_Line.slice(0, 12), 12);
  gas.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  gas.PropertiesService = { getScriptProperties: () => ({ getProperty: () => 'test' }) };
  gas.SpreadsheetApp = { flush() {}, openById: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => make(n) }) };
  const first = gas.migrateAllocation50();
  assert.equal(first.schemaVersion, '5.0');
  assert.equal(sheets.Order_Master.headers[27], 'PO_ID');
  assert.equal(sheets.Order_Line.headers[12], 'PO_Line_ID');
  for (const name of ['Customer_PO', 'Customer_PO_Line', 'PO_Change_Log']) assert.deepEqual([...sheets[name].headers], [...gas.tables[name]]);
  const after = writes;
  gas.migrateAllocation50();
  assert.equal(writes, after);
});

test('GAS 5.1 迁移追加契约公司列，并从已绑定 PO 回填；不覆盖历史交付对象', () => {
  const headers = gas.tables.Order_Master.slice(0, 28);
  const rows = [
    headers,
    Object.assign(Array(28).fill(''), { 0: 'ORD-BOUND', 1: 'SO_FORMAL', 3: 'C2', 27: 'CPO-1' }),
    Object.assign(Array(28).fill(''), { 0: 'ORD-LEGACY', 1: 'SO_FORMAL', 3: 'C2' })
  ];
  let writes = 0;
  const sheet = { headers, rows, maxColumns: 28, getLastColumn() { return this.headers.length; }, getLastRow() { return this.rows.length; }, getMaxColumns() { return this.maxColumns; },
    insertColumnsAfter(_after, n) { this.maxColumns += n; },
    getRange(row, col, nr = 1, nc = 1) { return {
      getValues: () => Array.from({ length: nr }, (_v, ri) => Array.from({ length: nc }, (_x, ci) => this.rows[row - 1 + ri]?.[col - 1 + ci] ?? '')),
      setValue: value => { while (this.headers.length < col) this.headers.push(''); if (row === 1) { while (this.headers.length < col) this.headers.push(''); this.headers[col - 1] = value; } else { while (this.rows[row - 1].length < col) this.rows[row - 1].push(''); this.rows[row - 1][col - 1] = value; } writes++; }
    }; }
  };
  const poHeaders = gas.tables.Customer_PO;
  const poRow = poHeaders.map(h => ({ PO_ID: 'CPO-1', Company_ID: 'C1' }[h] || ''));
  const poSheet = { getLastRow: () => 2, getRange: (_r, _c, _nr, nc) => ({ getValues: () => [Array.from({ length: nc }, (_v, i) => poRow[i] ?? '')] }) };
  gas.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  gas.PropertiesService = { getScriptProperties: () => ({ getProperty: () => 'test' }) };
  gas.SpreadsheetApp = { flush() {}, openById: () => ({ getSheetByName: n => n === 'Order_Master' ? sheet : n === 'Customer_PO' ? poSheet : null }) };
  const result = gas.migrateAllocation51();
  assert.equal(result.schemaVersion, '5.1');
  assert.equal(sheet.headers[28], 'Contract_Company_ID');
  assert.equal(sheet.rows[1][28], 'C1');
  assert.equal(sheet.rows[1][3], 'C2');
  assert.equal(sheet.rows[2][28] || '', '');
  assert.equal(result.backfilled, 1);
  const after = writes;
  gas.migrateAllocation51();
  assert.equal(writes, after);
});

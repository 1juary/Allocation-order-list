import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

import { createMockData } from '../src/mock.js';
import { computeInventoryModel } from '../src/model.js';
import { cancelOrderRemaining } from '../src/cancellation.js';
import { rememberOutboundRows, composeOutboundRows } from '../src/outboundDraft.js';
import { createStore } from '../src/store.js';
import { planQuotaTransfer } from '../src/customerPO.js';
import { saveDraft, listDrafts, removeDraft, sanitizeSnapshot, draftStorageKey } from '../src/formDrafts.js';

test('取消中间订单行会立即释放详情与驾驶舱共用的库存占用，缓存不返回旧值', () => {
  const data = createMockData();
  const reserved = () => computeInventoryModel({ ...data }, 'ALL').byItemMap.get('ITM-004').reservedQty;
  const reservedSameRoot = () => computeInventoryModel(data, 'ALL').byItemMap.get('ITM-004').reservedQty;
  assert.equal(reservedSameRoot(), 3);
  const payload = cancelOrderRemaining(data, 'ORD-202612-002', '联调结束', '2026-12-31 10:00:00');
  Object.assign(data.Order_Master.find(o => o.Order_ID === payload.order.Order_ID), payload.order);
  for (const line of payload.lines) Object.assign(data.Order_Line.find(l => l.Order_Line_ID === line.Order_Line_ID), line);
  assert.equal(reservedSameRoot(), 0, '同一 data 引用的原地修改也必须失效');
  const fresh = computeInventoryModel(structuredClone(data), 'ALL').byItemMap.get('ITM-004');
  const cached = computeInventoryModel(data, 'ALL').byItemMap.get('ITM-004');
  assert.equal(cached.reservedQty, fresh.reservedQty);
  assert.equal(cached.atpQty, fresh.atpQty);
});

test('原地修改较早的流水批次后，库存缓存按新余额重算', () => {
  const data = createMockData();
  const before = computeInventoryModel(data, 'ALL').byItemMap.get('ITM-004').localQty;
  const earlier = data.Inventory_Ledger.find(row => row.Item_ID === 'ITM-004' && !row.Custodian_Partner_ID);
  earlier.Qty_Delta = Number(earlier.Qty_Delta) - 2;
  assert.equal(computeInventoryModel(data, 'ALL').byItemMap.get('ITM-004').localQty, before - 2);
});

test('合包编辑按订单保存整组行：同料不同批次、手工分批和空数量都不被默认值覆盖', () => {
  const cache = new Map();
  const editedA = [
    { Item_ID: 'C', Lot_Spec_Tag: 'LOT-1', Qty: '1', Ref_Order_ID: 'A', Ref_Order_Line_ID: 'LA-1' },
    { Item_ID: 'C', Lot_Spec_Tag: 'LOT-2', Qty: '', Ref_Order_ID: 'A', Ref_Order_Line_ID: 'LA-1' }
  ];
  rememberOutboundRows(cache, editedA);
  const defaults = id => [{ Item_ID: 'C', Lot_Spec_Tag: '', Qty: 2, Ref_Order_ID: id, Ref_Order_Line_ID: 'L-' + id }];
  let rows = composeOutboundRows(cache, ['A', 'B'], defaults);
  assert.deepEqual(rows.slice(0, 2), editedA);
  assert.deepEqual(rows[2], defaults('B')[0]);
  rows[2].Qty = '3';
  rememberOutboundRows(cache, rows);
  assert.deepEqual(composeOutboundRows(cache, ['A'], defaults), editedA);
  rows = composeOutboundRows(cache, ['A', 'B'], defaults);
  assert.deepEqual(rows.slice(0, 2), editedA);
  assert.equal(rows[2].Qty, '3');
});

const gas = { Utilities: { formatDate: (_d, _tz, pattern) => pattern === 'yyMM' ? '2612' : pattern === 'yyyyMM' ? '202612' : '2026-12-30' }, console };
vm.runInNewContext(readFileSync('gas/Code.gs', 'utf8') + ';this.tables=TABLES;', gas);

function database(seed = {}) {
  const db = { requests: [], useApi: true, tables: {}, receipts: [] };
  for (const [name, headers] of Object.entries(gas.tables)) {
    db.tables[name] = gas.buildMemoryTable_(name, 1, headers, [headers, ...(seed[name] || []).map(row => headers.map(h => row[h] ?? ''))]);
  }
  return db;
}

test('GAS 保存订单拒绝把其他公司的联系人挂到交付对象，合法的跨公司交付仍可保存', () => {
  const db = database({
    Partner_Master: [{ Partner_ID: 'X', Partner_Name: '客户 X', Partner_Type: 'Customer' }, { Partner_ID: 'Z', Partner_Name: '伙伴 Z', Partner_Type: 'Supplier' }],
    Contact_Master: [{ Contact_ID: 'CX', Partner_ID: 'X', Contact_Name: 'X 联系人' }, { Contact_ID: 'CZ', Partner_ID: 'Z', Contact_Name: 'Z 联系人' }],
    Item_Master: [{ Item_ID: 'A', Item_Name: '物料 A', Item_Type: 'RAW', Status: 'Active', Unit: 'pcs' }],
    Employee_Master: [{ Employee_ID: 'E1', Employee_Name: '发货员', Status: 'Active', Is_Archived: false }]
  });
  const po = gas.saveCustomerPO_(db, { po: { PO_Type: 'FORMAL', Company_ID: 'X', PO_No: 'PO-X', Project_ID: 'P' }, lines: [{ Item_ID: 'A', Ordered_Qty: 2 }] }).po;
  const base = { Order_Category: 'SO_FORMAL', PO_ID: po.PO_ID, Project_ID: 'P', Partner_ID: 'Z', Our_DRI: 'gu', Default_Sender_Employee_ID: 'E1', Status: 'Open' };
  assert.throws(() => gas.saveOrder_(db, { order: { ...base, Contact_ID: 'CX' }, lines: [{ Item_ID: 'A', Requested_Qty: 1 }] }), err => err.code === 'INVALID_INPUT' && /联系人/.test(err.message));
  const saved = gas.saveOrder_(db, { order: { ...base, Contact_ID: 'CZ' }, lines: [{ Item_ID: 'A', Requested_Qty: 1 }] }).order;
  assert.equal(saved.Contract_Company_ID, 'X');
  assert.equal(saved.Partner_ID, 'Z');
  assert.equal(saved.Contact_ID, 'CZ');
});

test('本地保存订单同样校验联系人归属，保留契约公司与交付对象分离', async () => {
  const store = createStore(() => {}, { initialConfig: null, localStorage: undefined, sessionStorage: undefined });
  const data = store.state.data;
  const base = { Order_Category: 'RD_SAMPLE', Project_ID: 'Project-Alpha', Partner_ID: 'PRT-003', Our_DRI: '测试员', Default_Sender_Employee_ID: 'EMP-001', Status: 'Open' };
  await assert.rejects(() => store.mutate('saveOrder', { order: { ...base, Contact_ID: 'CNT-001' }, lines: [{ Item_ID: 'ITM-003', Requested_Qty: 1 }] }), /联系人/);
  assert.equal(data.Order_Master.length, 5, '校验失败不能写入半张订单');
  const res = await store.mutate('saveOrder', { order: { ...base, Contact_ID: 'CNT-003' }, lines: [{ Item_ID: 'ITM-003', Requested_Qty: 1 }] });
  assert.equal(res.ok, true);
  assert.equal(res.result.order.Partner_ID, 'PRT-003');
  assert.equal(res.result.order.Contact_ID, 'CNT-003');
});

test('超额转单按物料逐行拆分：留在正式 PO 与转入 TMP 的数量守恒且保留行属性', () => {
  const data = createMockData();
  const lines = [
    { Item_ID: 'ITM-003', Spec_Variant: 'UX', Requested_Qty: 7, Planned_Date: '2027-01-08' },
    { Item_ID: 'ITM-001', Spec_Variant: '', Requested_Qty: 1, Planned_Date: '2027-01-08' }
  ];
  const plan = planQuotaTransfer(data, { poId: 'CPO-002', lines });
  assert.deepEqual(plan.within.map(l => [l.Item_ID, l.Requested_Qty, l.Spec_Variant]), [['ITM-003', 6, 'UX'], ['ITM-001', 1, '']]);
  assert.deepEqual(plan.overflow.map(l => [l.Item_ID, l.Requested_Qty, l.Spec_Variant]), [['ITM-003', 1, 'UX']]);
  assert.equal(plan.within.reduce((n, l) => n + l.Requested_Qty, 0) + plan.overflow.reduce((n, l) => n + l.Requested_Qty, 0), 8);
  assert.ok([...plan.within, ...plan.overflow].every(l => l.Planned_Date === '2027-01-08'));
});

test('表单草稿按工作簿/账号、动作、来源隔离；电话地址等敏感控件不进入持久快照', () => {
  const mem = (() => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })();
  const demo = { config: null }, live = { config: { gasUrl: 'https://gas.example/exec', spreadsheetId: 'book-1', token: 'user-a' } }, otherUser = { config: { gasUrl: 'https://gas.example/exec', spreadsheetId: 'book-1', token: 'user-b' } };
  assert.notEqual(draftStorageKey(demo), draftStorageKey(live));
  assert.notEqual(draftStorageKey(live), draftStorageKey(otherUser));
  const snapshot = { scalars: [
    { key: 'n:Notes', value: '保留' }, { key: 'n:Ship_To_Phone', value: '13800000000' }, { key: 'i:ic-addr', value: '敏感地址' },
    { key: 'd:out-contact-id', value: 'CNT-001' }, { key: 'n:Sender_Address', value: '敏感寄件地址' }
  ] };
  assert.deepEqual(sanitizeSnapshot(snapshot), { scalars: [{ key: 'n:Notes', value: '保留' }, { key: 'd:out-contact-id', value: 'CNT-001' }] });
  saveDraft(mem, live, { id: 'D1', action: 'recordInbound', sourceKey: 'ORD-A', title: '收料 A', snapshot });
  saveDraft(mem, live, { id: 'D2', action: 'recordInbound', sourceKey: 'ORD-B', title: '收料 B', snapshot });
  saveDraft(mem, otherUser, { id: 'D3', action: 'recordInbound', sourceKey: 'ORD-A', title: '另一账号', snapshot });
  assert.deepEqual(listDrafts(mem, live, 'recordInbound', 'ORD-A').map(d => d.id), ['D1']);
  assert.deepEqual(listDrafts(mem, live, 'new-order', ''), []);
  const stored = JSON.stringify(listDrafts(mem, live, 'recordInbound', ''));
  assert.equal(stored.includes('13800000000'), false);
  assert.equal(stored.includes('敏感'), false);
  assert.deepEqual(listDrafts(mem, otherUser, 'recordInbound', 'ORD-A').map(d => d.id), ['D3']);
  removeDraft(mem, live, 'D1');
  assert.deepEqual(listDrafts(mem, live, 'recordInbound', 'ORD-A'), []);
});

test('冲销原因只有空白时，本地与 GAS 写入都被阻断', async () => {
  const store = createStore(() => {}, { initialConfig: null, localStorage: undefined, sessionStorage: undefined });
  await assert.rejects(() => store.mutate('reverseLedgerEntry', { Ledger_ID: 'LED-015', Reason: '   ' }), /冲销原因/);
  const db = database({});
  assert.throws(() => gas.reverseLedgerEntry_(db, { Ledger_ID: 'missing', Reason: ' ' }), err => err.code === 'INVALID_INPUT' && /冲销原因/.test(err.message));
});

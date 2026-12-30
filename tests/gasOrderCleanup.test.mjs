import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const gas = {};
vm.runInNewContext(readFileSync('gas/Code.gs', 'utf8') + ';this.tables=TABLES;', gas);

function memory(seed) {
  const db = { tables: {} };
  for (const [name, headers] of Object.entries(gas.tables)) {
    db.tables[name] = gas.buildMemoryTable_(name, 1, headers, [headers, ...(seed[name] || []).map(row => headers.map(h => row[h] ?? ''))]);
  }
  return db;
}

test('订单清理 V1 精确规划主单、明细、附件、排序、回执；不碰库存与其他订单', () => {
  const a = 'ORD-209901-001', b = 'ORD-209901-002', keep = 'ORD-209901-099';
  const db = memory({
    Order_Master: [{ Order_ID: a, Status: 'Cancelled' }, { Order_ID: b, Status: 'Cancelled' }, { Order_ID: keep, Status: 'Open' }],
    Order_Line: [{ Order_Line_ID: 'OL-A', Order_ID: a }, { Order_Line_ID: 'OL-B', Order_ID: b }, { Order_Line_ID: 'OL-K', Order_ID: keep }],
    Attachment_Master: [{ Attachment_ID: 'ATT-1', Entity_Type: 'ORDER', Entity_ID: a }, { Attachment_ID: 'ATT-K', Entity_Type: 'ITEM', Entity_ID: 'ITEM-K' }],
    Subcontract_BOM: [{ Order_Line_ID: 'OL-A', Item_ID: 'I' }],
    UI_Sort_Preference: [
      { Preference_ID: 'lines:' + a, Module: 'lines', Scope_ID: a, Sort_Order_JSON: JSON.stringify(['OL-A']), Record_Version: 1 },
      { Preference_ID: 'orders', Module: 'orders', Scope_ID: '', Sort_Order_JSON: JSON.stringify([a, keep, b]), Record_Version: 3 }
    ]
  });
  const receipts = [
    { rowIndex: 2, action: 'saveOrder', requestId: 'R-A', result: JSON.stringify({ order: { Order_ID: a } }) },
    { rowIndex: 3, action: 'saveOrder', requestId: 'R-B', result: JSON.stringify({ order: { Order_ID: b } }) },
    { rowIndex: 4, action: 'saveOrder', requestId: 'R-K', result: JSON.stringify({ order: { Order_ID: keep } }) }
  ];
  const plan = gas.planOrderRemovalV1_(db, receipts, [a, b, 'ORD-209901-000']);
  assert.deepEqual(Array.from(plan.found), [a, b]);
  assert.deepEqual(Array.from(plan.missing), ['ORD-209901-000']);
  assert.equal(plan.counts.Order_Master, 2);
  assert.equal(plan.counts.Order_Line, 2);
  assert.equal(plan.counts.Attachment_Master, 1);
  assert.equal(plan.counts.Subcontract_BOM, 1);
  assert.equal(plan.counts.UI_Sort_Preference, 1);
  assert.equal(plan.counts.preferencesUpdated, 1);
  assert.equal(plan.counts.Write_Receipts, 2);
  assert.equal(plan.counts.inventoryLedger, 0);
  assert.deepEqual(Array.from(plan.blockers), []);
  assert.deepEqual(JSON.parse(plan.preferenceUpdates[0].sortOrder), [keep]);
  assert.equal(db.tables.Order_Master.rows.length, 3); // plan is read-only: all three seed orders remain
  const report = gas.orderRemovalReportV1_(plan);
  assert.deepEqual(Array.from(report.preferenceDeletes), ['lines:' + a]);
  assert.equal(report.inventoryImpact, 0);
});

test('订单清理 V1 发现库存流水或审计快照引用时阻断，不允许误删历史', () => {
  const id = 'ORD-209901-003';
  const blocked = memory({ Order_Master: [{ Order_ID: id, Status: 'Done' }], Order_Line: [{ Order_Line_ID: 'OL-X', Order_ID: id }], Inventory_Ledger: [{ Ledger_ID: 'L1', Ref_Order_ID: id, Ref_Order_Line_ID: 'OL-X', Qty_Delta: -1 }] });
  const plan = gas.planOrderRemovalV1_(blocked, [], [id]);
  assert.match(plan.blockers.join(' '), /库存流水/);
  assert.equal(gas.orderRemovalReportV1_(plan).inventoryImpact, 'BLOCKED');
  const snapshot = memory({ PO_Change_Log: [{ Change_ID: 'PCL-1', Details_JSON: JSON.stringify({ assigned: [id] }) }] });
  assert.match(gas.planOrderRemovalV1_(snapshot, [], [id]).blockers.join(' '), /快照\/审计/);
});

test('订单清理 V1 从脚本属性读取精确白名单并拒绝模糊或非法订单号', () => {
  const values = new Map([['SPREADSHEET_ID', 'sheet']]);
  gas.PropertiesService = { getScriptProperties: () => ({ getProperty: key => values.get(key) || '' }) };
  values.set('ORDER_REMOVAL_V1_IDS', 'ORD-209901-001, ORD-209901-002');
  assert.deepEqual(Array.from(gas.approvedOrderRemovalIdsV1_()), ['ORD-209901-001', 'ORD-209901-002']);
  values.set('ORDER_REMOVAL_V1_IDS', JSON.stringify(['ORD-209901-001']));
  assert.deepEqual(Array.from(gas.approvedOrderRemovalIdsV1_()), ['ORD-209901-001']);
  values.set('ORDER_REMOVAL_V1_IDS', 'ORD-209901-*');
  assert.throws(() => gas.approvedOrderRemovalIdsV1_(), /格式无效/);
  values.delete('ORDER_REMOVAL_V1_IDS');
  assert.throws(() => gas.approvedOrderRemovalIdsV1_(), /请先/);
});

test('订单清理 V1 在一次 batchUpdate 中更新排序、删除业务行与回执，重复运行无动作', () => {
  const id = 'ORD-209901-004', keep = 'ORD-209901-094';
  const db = memory({
    Order_Master: [{ Order_ID: id, Status: 'Cancelled' }, { Order_ID: keep, Status: 'Open' }],
    Order_Line: [{ Order_Line_ID: 'OL-DEL', Order_ID: id }, { Order_Line_ID: 'OL-KEEP', Order_ID: keep }],
    UI_Sort_Preference: [{ Preference_ID: 'orders', Module: 'orders', Scope_ID: '', Sort_Order_JSON: JSON.stringify([id, keep]), Record_Version: 1 }]
  });
  db.useApi = true; db.requests = []; db.receiptId = 77;
  let batches = 0, committed = [], receiptExists = true;
  const props = new Map([['SPREADSHEET_ID', 'sheet'], ['ORDER_REMOVAL_V1_IDS', id]]);
  Object.assign(gas, {
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) || '' }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    openDb_: () => db,
    SpreadsheetApp: { openById: () => ({ getSheetByName: () => ({ getLastRow: () => receiptExists ? 2 : 1, getRange: () => ({ getValues: () => [['saveOrder', 'REQ-1', '', JSON.stringify({ order: { Order_ID: id } })]] }) }) }) },
    Sheets: { Spreadsheets: { batchUpdate: ({ requests }) => { batches++; committed = requests; receiptExists = false; } } }
  });
  const report = gas.removeApprovedOrdersV1();
  assert.equal(batches, 1);
  assert.equal(report.deleteCounts.Order_Master, 1);
  assert.equal(report.deleteCounts.Order_Line, 1);
  assert.equal(report.deleteCounts.preferencesUpdated, 1);
  assert.equal(report.deleteCounts.Write_Receipts, 1);
  assert.deepEqual(Array.from(db.tables.Order_Master.rows, r => r.data.Order_ID), [keep]);
  assert.deepEqual(Array.from(db.tables.Order_Line.rows, r => r.data.Order_Line_ID), ['OL-KEEP']);
  assert.deepEqual(JSON.parse(db.tables.UI_Sort_Preference.rows[0].data.Sort_Order_JSON), [keep]);
  assert.equal(db.tables.UI_Sort_Preference.rows[0].data.Record_Version, 2);
  assert.equal(committed.filter(r => r.deleteDimension).length, 3); // order, line, receipt
  const again = gas.removeApprovedOrdersV1();
  assert.equal(batches, 1);
  assert.equal(Object.values(again.deleteCounts).reduce((n, value) => n + Number(value || 0), 0), 0);
});

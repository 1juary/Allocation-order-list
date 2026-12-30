import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const gas = { Utilities: { formatDate: () => '2026-12-31' } };
vm.runInNewContext(readFileSync('gas/Code.gs', 'utf8') + ';this.tables=TABLES;', gas);

function memory(seed) {
  const db = { tables: {}, useApi: false, requests: [], fallbackOps: [] };
  for (const [name, headers] of Object.entries(gas.tables)) {
    db.tables[name] = gas.buildMemoryTable_(name, 1, headers, [headers, ...(seed[name] || []).map(row => headers.map(h => row[h] ?? ''))]);
  }
  return db;
}

function fixture() {
  const headers = gas.tables.Order_Master;
  const order = (id, status, partner = 'DEL') => Object.fromEntries(headers.map(h => [h, ({ Order_ID: id, Order_Category: 'SO_FORMAL', Project_ID: 'PX', Partner_ID: partner, Status: status, Invoice_Status: 'Paid', Payment_Amount: 0, Is_Archived: false })[h] ?? '']));
  const line = (id, oid, item, qty, status = 'Done') => ({ Order_Line_ID: id, Order_ID: oid, Item_ID: item, Requested_Qty: qty, Fulfilled_Qty: status === 'Done' ? qty : 0, Line_Status: status });
  return {
    Partner_Master: [{ Partner_ID: 'C1', Partner_Name: 'Contract Co', Partner_Type: 'Customer' }, { Partner_ID: 'DEL', Partner_Name: 'Delivery Co', Partner_Type: 'Customer' }],
    Customer_PO: [{ PO_ID: 'PO-F', Company_ID: 'C1', PO_Type: 'FORMAL', PO_No: 'OFFICIAL-1', Project_ID: 'PX', Status: 'Active', Is_Archived: false }],
    Customer_PO_Line: [
      { PO_Line_ID: 'PL-1', PO_ID: 'PO-F', Item_ID: 'ITM-005', Ordered_Qty: 10, Line_Status: 'Active' },
      { PO_Line_ID: 'PL-2', PO_ID: 'PO-F', Item_ID: 'ITM-043', Ordered_Qty: 10, Line_Status: 'Active' },
      { PO_Line_ID: 'PL-3', PO_ID: 'PO-F', Item_ID: 'ITM-006', Ordered_Qty: 10, Line_Status: 'Active' },
      { PO_Line_ID: 'PL-4', PO_ID: 'PO-F', Item_ID: 'ITM-151', Ordered_Qty: 10, Line_Status: 'Active' }
    ],
    Order_Master: [order('ORD-W1', 'Open'), order('ORD-W2', 'Open'), order('ORD-S1', 'Done'), order('ORD-S2', 'Done'), order('ORD-BAD', 'Done')],
    Order_Line: [
      line('OL-W1', 'ORD-W1', 'ITM-005', 1, 'Open'), line('OL-W2A', 'ORD-W2', 'ITM-005', 1, 'Open'), line('OL-W2B', 'ORD-W2', 'ITM-005', 2, 'Open'),
      line('OL-S1F1', 'ORD-S1', 'ITM-006', 1), line('OL-S1F2', 'ORD-S1', 'ITM-151', 1), line('OL-S1T1', 'ORD-S1', 'ITM-145', 4), line('OL-S1T2', 'ORD-S1', 'ITM-008', 4),
      line('OL-S2F', 'ORD-S2', 'ITM-151', 1), line('OL-S2T1', 'ORD-S2', 'ITM-008', 3), line('OL-S2T2', 'ORD-S2', 'ITM-009', 1),
      line('OL-BAD', 'ORD-BAD', 'ITM-151', 1)
    ],
    Inventory_Ledger: [
      { Ledger_ID: 'L-OUT-BAD', Txn_Date: '2026-12-30', Movement_Type: '201_DIRECT_OUT', Item_ID: 'ITM-151', Qty_Delta: -1, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-BAD', Ref_Order_Line_ID: 'OL-BAD', Shipment_ID: 'SHP-BAD', Business_Type: 'CUSTOMER_SHIPMENT', Notes: 'returned later' },
      { Ledger_ID: 'L-RET', Txn_Date: '2026-12-30', Movement_Type: '103_RETURN_IN', Item_ID: 'ITM-151', Qty_Delta: 1, Location_Holder: '主仓库' },
      ...['OL-S1T1', 'OL-S1T2'].map((lid, i) => ({ Ledger_ID: 'L-S1-' + i, Txn_Date: '2026-12-28', Movement_Type: '201_DIRECT_OUT', Item_ID: i ? 'ITM-008' : 'ITM-145', Qty_Delta: i ? -4 : -4, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-S1', Ref_Order_Line_ID: lid, Shipment_ID: 'SHP-S1' })),
      ...['OL-S2T1', 'OL-S2T2'].map((lid, i) => ({ Ledger_ID: 'L-S2-' + i, Txn_Date: '2026-12-30', Movement_Type: '201_DIRECT_OUT', Item_ID: i ? 'ITM-009' : 'ITM-008', Qty_Delta: i ? -1 : -3, Location_Holder: '主仓库', Ref_Order_ID: 'ORD-S2', Ref_Order_Line_ID: lid, Shipment_ID: 'SHP-S2' }))
    ],
    Shipment_Header: [{ Shipment_ID: 'SHP-BAD', Direction: 'OUTBOUND', Partner_ID: 'DEL', Notes: 'original' }]
  };
}

const config = {
  contractPoId: 'PO-F', companyId: 'C1', projectId: 'PX', cancelPoLineIds: ['PL-2'], wholeFormalOrderIds: ['ORD-W1', 'ORD-W2'],
  splits: [
    { sourceOrderId: 'ORD-S1', formalLineIds: ['OL-S1F1', 'OL-S1F2'], derivedOrderId: 'ORD-D1', tempPoId: 'PO-T1', tempPoNo: 'TMP-1' },
    { sourceOrderId: 'ORD-S2', formalLineIds: ['OL-S2F'], derivedOrderId: 'ORD-D2', tempPoId: 'PO-T2', tempPoNo: 'TMP-2' }
  ],
  returnReversal: { orderId: 'ORD-BAD', lineId: 'OL-BAD', outboundLedgerId: 'L-OUT-BAD', returnLedgerId: 'L-RET', shipmentId: 'SHP-BAD' }
};

test('履约归集 V1：两张 TMP、混合单拆分、返库冲销、白名单与商务字段', () => {
  const db = memory(fixture());
  const preview = gas.reconcileFulfillmentV1_(gas.cloneDbForMaintenanceV1_(db), config, '2026-12-31T09:00:00.000Z');
  assert.equal(preview.temporaryOrders.length, 2);
  assert.equal(db.tables.Order_Master.rows.length, 5); // preview clone only
  const report = gas.reconcileFulfillmentV1_(db, config, '2026-12-31T09:00:00.000Z');
  assert.equal(report.movedLedgers, 4);
  assert.equal(report.returnReversal.newStockRows, 0);
  assert.deepEqual(Array.from(db.tables.Customer_PO.rows.map(r => r.data.PO_ID)), ['PO-F', 'PO-T1', 'PO-T2']);
  assert.equal(db.tables.Customer_PO_Line.byId.get('PL-2').data.Line_Status, 'Cancelled');
  for (const id of ['ORD-W1', 'ORD-W2', 'ORD-S1', 'ORD-S2', 'ORD-D1', 'ORD-D2']) {
    const o = db.tables.Order_Master.byId.get(id).data;
    assert.equal(o.Contract_Company_ID, 'C1');
    assert.ok(o.PO_ID === 'PO-F' || o.PO_ID.startsWith('PO-T'));
  }
  for (const id of ['ORD-D1', 'ORD-D2']) {
    const o = db.tables.Order_Master.byId.get(id).data;
    assert.equal(o.Invoice_Status, 'Pending'); assert.equal(o.Invoice_No, ''); assert.equal(o.Actual_Payment_Date, ''); assert.equal(o.Payment_Amount, 0);
  }
  assert.equal(db.tables.Order_Line.byId.get('OL-S1T1').data.Order_ID, 'ORD-D1');
  assert.equal(db.tables.Order_Line.byId.get('OL-S2T2').data.Order_ID, 'ORD-D2');
  assert.equal(db.tables.Inventory_Ledger.byId.get('L-S1-0').data.Ref_Order_ID, 'ORD-D1');
  assert.equal(db.tables.Inventory_Ledger.byId.get('L-S2-0').data.Ref_Order_ID, 'ORD-D2');
  assert.equal(db.tables.Inventory_Ledger.byId.get('L-OUT-BAD').data.Notes.endsWith('[已冲销]'), true);
  const returned = db.tables.Inventory_Ledger.byId.get('L-RET').data;
  assert.equal(returned.Business_Type, 'REVERSAL'); assert.equal(returned.Related_Ledger_ID, 'L-OUT-BAD'); assert.equal(returned.Qty_Delta, 1);
  assert.equal(db.tables.Order_Line.byId.get('OL-BAD').data.Fulfilled_Qty, 0);
  assert.equal(db.tables.Order_Master.byId.get('ORD-BAD').data.Status, 'Cancelled');
  assert.ok(db.tables.PO_Change_Log.rows.some(r => r.data.Event_Type === 'RECONCILE_FULFILLMENT_V1'));
  assert.equal(gas.reconcileFulfillmentV1_(db, config, '2026-12-31T09:01:00.000Z').alreadyApplied, true);
});

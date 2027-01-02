import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { planConfigConvert } from '../src/configConvert.js';
import { stockBalances, stockPosition } from '../src/stockDimensions.js';
import { createStore } from '../src/store.js';

const code = readFileSync('gas/Code.gs', 'utf8').replaceAll('\r', '');

function setup() {
  let seq = 0;
  const g = {
    Utilities: {
      getUuid: () => 'conv-' + (++seq),
      formatDate: (_d, _z, fmt) => (fmt === 'yyyyMM' ? '202701' : '2027-01-02')
    }
  };
  vm.runInNewContext(code + ';this.schema=TABLES;', g);
  const seed = {
    Item_Master: [{ Item_ID: 'M', Item_Name: '摄像头模组', Item_Type: 'FG', Status: 'Active' }],
    Employee_Master: [{ Employee_ID: 'E1', Status: 'Active' }],
    Partner_Master: [
      { Partner_ID: 'P-A', Partner_Name: '供应商甲', Partner_Type: 'Supplier' },
      { Partner_ID: 'P-B', Partner_Name: '供应商乙', Partner_Type: 'Supplier' },
      { Partner_ID: 'C1', Partner_Name: '客户1', Partner_Type: 'Customer' }
    ],
    Location_Master: [
      { Location_ID: 'LOC-001', Location_Name: '主仓库', Location_Type: 'MAIN', Is_Available: true, Enabled: true },
      { Location_ID: 'LOC-002', Location_Name: '实验室', Location_Type: 'LAB', Is_Available: false, Enabled: true }
    ],
    Item_Variant: [
      { Item_ID: 'M', Variant_ID: 'V-6C', Name: 'MIPI地址', Parameter: '0x6c', Enabled: true },
      { Item_ID: 'M', Variant_ID: 'V-20', Name: 'MIPI地址', Parameter: '0x20', Enabled: true },
      { Item_ID: 'M', Variant_ID: 'V-OFF', Name: 'MIPI地址', Parameter: '0x99', Enabled: false }
    ],
    Item_Approved_Source: [
      { Source_ID: 'SRC-A', Item_ID: 'M', Partner_ID: 'P-A', Approval: 'APPROVED', Enabled: true },
      { Source_ID: 'SRC-B', Item_ID: 'M', Partner_ID: 'P-B', Approval: 'APPROVED', Enabled: true }
    ],
    Inventory_Ledger: [
      { Ledger_ID: 'LED-HIST', Item_ID: 'M', Qty_Delta: 4, Location_Holder: '主仓库', Lot_Spec_Tag: '0x6c' }
    ]
  };
  const db = { tables: {}, useApi: true, requests: [] };
  for (const [n, h] of Object.entries(g.schema)) {
    db.tables[n] = g.buildMemoryTable_(n, 1, h, [h, ...(seed[n] || []).map(r => h.map(k => r[k] ?? ''))]);
  }
  const read = () => g.exportDbSnapshot_(db).data;
  const inA = g.recordInbound_(db, {
    Items: [{ Item_ID: 'M', Qty: 10, Structured_Receipt: true, Variant_ID: 'V-6C', Source_ID: 'SRC-A', Vendor_Lot: 'LOT-A' }]
  }).ledger[0];
  const inB = g.recordInbound_(db, {
    Items: [{ Item_ID: 'M', Qty: 5, Structured_Receipt: true, Variant_ID: 'V-6C', Source_ID: 'SRC-B', Vendor_Lot: 'LOT-B' }]
  }).ledger[0];
  return { g, db, read, inA, inB };
}

test('P1-04：前后端 planConfigConvert 保持一致', () => {
  assert.ok(code.includes(planConfigConvert.toString().replaceAll('\r', '')), 'planConfigConvert');
});

test('P1-04 验收案例：同料供应商甲批次A 10件0x6c拨3件至0x20，A为7/3、B仍为5、总量守恒且可成组冲销', () => {
  const { g, db, read, inA, inB } = setup();
  const res = g.recordConfigConvert_(db, {
    Item_ID: 'M',
    Stock_Key: inA.Stock_Key,
    Target_Variant_ID: 'V-20',
    Location_Holder: '主仓库',
    Qty: 3,
    Operator_Person: '张三',
    Reviewer_Person: '李四',
    Reason: '客户要求拨码调整至0x20',
    Source_Ledger_ID: inA.Ledger_ID
  });
  assert.equal(res.ledger.length, 2);
  assert.equal(res.ledger[0].Movement_Group_ID, res.ledger[1].Movement_Group_ID);
  assert.equal(res.ledger[0].Qty_Delta, -3);
  assert.equal(res.ledger[1].Qty_Delta, 3);
  assert.equal(res.ledger[0].Operator_Person, '张三');
  assert.match(res.ledger[0].Notes, /复核:李四/);
  assert.match(res.ledger[0].Notes, /客户要求拨码调整至0x20/);
  assert.equal(res.ledger[0].Related_Ledger_ID, inA.Ledger_ID);

  const data = read();
  const bal = stockBalances(data.Inventory_Ledger);
  const keyA6c = inA.Stock_Key;
  const [, , srcA, lotA] = JSON.parse(keyA6c);
  const keyA20 = JSON.stringify(['M', 'V-20', srcA, lotA]);
  const keyB6c = inB.Stock_Key;

  assert.equal(bal.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: keyA6c })), 7);
  assert.equal(bal.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: keyA20 })), 3);
  assert.equal(bal.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: keyB6c })), 5);

  // 禁止单独修改配置转换凭证元数据
  assert.throws(() => g.updateLedgerMeta_(db, { Ledger_ID: res.ledger[0].Ledger_ID, Notes: '篡改' }), /配置转换凭证不可单独修改/);

  // 成组冲销恢复 10 / 0 / 5
  g.reverseLedgerEntry_(db, { Ledger_ID: res.ledger[0].Ledger_ID, Reason: '误操作回退' });
  const balAfter = stockBalances(read().Inventory_Ledger);
  assert.equal(balAfter.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: keyA6c })), 10);
  assert.equal(balAfter.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: keyA20 })), 0);
  assert.equal(balAfter.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: keyB6c })), 5);
});

test('P1-04 拒绝矩阵：超额、同配置、同人复核、历史未分类、停用配置与挪用预留均整组拒绝', () => {
  const { g, db, inA } = setup();
  const base = {
    Item_ID: 'M', Stock_Key: inA.Stock_Key, Target_Variant_ID: 'V-20',
    Location_Holder: '主仓库', Qty: 3, Operator_Person: '张三', Reviewer_Person: '李四', Reason: '测试'
  };
  assert.throws(() => g.recordConfigConvert_(db, { ...base, Qty: 11 }), /余额不足/);
  assert.throws(() => g.recordConfigConvert_(db, { ...base, Target_Variant_ID: 'V-6C' }), /相同/);
  assert.throws(() => g.recordConfigConvert_(db, { ...base, Target_Variant_ID: 'V-OFF' }), /停用/);
  assert.throws(() => g.recordConfigConvert_(db, { ...base, Reviewer_Person: '张三' }), /同一人/);
  assert.throws(() => g.recordConfigConvert_(db, { ...base, Reason: '   ' }), /原因/);

  // 历史未分类库存允许通过配置转换迁入目标配置，且可成组冲销恢复
  const histRes = g.recordConfigConvert_(db, { ...base, Stock_Key: '历史未分类', Qty: 4, Target_Variant_ID: 'V-20' });
  assert.equal(histRes.ledger.length, 2);
  let balH = stockBalances(g.exportDbSnapshot_(db).data.Inventory_Ledger);
  assert.equal(balH.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: '历史未分类' })), 0);
  assert.equal(balH.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: JSON.stringify(['M', 'V-20', '', '']) })), 4);
  g.reverseLedgerEntry_(db, { Ledger_ID: histRes.ledger[0].Ledger_ID, Reason: '回退历史转换' });
  balH = stockBalances(g.exportDbSnapshot_(db).data.Inventory_Ledger);
  assert.equal(balH.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: '历史未分类' })), 4);

  // 预留锁定 14 件 0x6c（主仓共有 10 + 5 = 15 件 0x6c），最多只能转出 1 件
  g.saveOrder_(db, {
    order: { Order_Category: 'RD_SAMPLE', Project_ID: 'P1', Partner_ID: 'C1', Default_Sender_Employee_ID: 'E1', Our_DRI: '测试', Status: 'Open' },
    lines: [{ Item_ID: 'M', Requested_Qty: 14, Config_Mode: 'VARIANT', Required_Variant_ID: 'V-6C' }]
  });
  assert.throws(() => g.recordConfigConvert_(db, { ...base, Qty: 2 }), /预留/);
  const ok = g.recordConfigConvert_(db, { ...base, Qty: 1 });
  assert.equal(ok.ledger.length, 2);
});

test('本地演示 store 与 GAS 一致执行配置转换并在失败时回滚', async () => {
  const { read, inA } = setup();
  const store = createStore(() => {}, { initialConfig: null });
  store.state.data = structuredClone(read());
  const before = JSON.stringify(store.state.data);
  await assert.rejects(
    store.mutate('recordConfigConvert', {
      Item_ID: 'M', Stock_Key: inA.Stock_Key, Target_Variant_ID: 'V-20',
      Location_Holder: '主仓库', Qty: 99, Operator_Person: '张三', Reviewer_Person: '李四', Reason: '超额'
    }),
    /余额不足/
  );
  assert.equal(JSON.stringify(store.state.data), before);

  await store.mutate('recordConfigConvert', {
    Item_ID: 'M', Stock_Key: inA.Stock_Key, Target_Variant_ID: 'V-20',
    Location_Holder: '主仓库', Qty: 3, Operator_Person: '张三', Reviewer_Person: '李四', Reason: '演示转换'
  });
  const bal = stockBalances(store.state.data.Inventory_Ledger);
  assert.equal(bal.get(stockPosition({ Item_ID: 'M', Location_Holder: '主仓库', Stock_Key: inA.Stock_Key })), 7);
});

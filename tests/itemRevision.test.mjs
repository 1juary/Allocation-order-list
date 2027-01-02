import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { planItemRevision, revisionImpact, latestRevisionFor } from '../src/itemRevision.js';
import { createStore } from '../src/store.js';

const code = readFileSync('gas/Code.gs', 'utf8').replaceAll('\r', '');

function setup() {
  let seq = 0;
  const g = {
    Utilities: {
      getUuid: () => 'rev-' + (++seq),
      formatDate: (_d, _z, fmt) => (fmt === 'yyyyMM' ? '202701' : '2027-01-02')
    }
  };
  vm.runInNewContext(code + ';this.schema=TABLES;', g);
  const seed = {
    Item_Master: [
      { Item_ID: 'ITM-001', Item_Name: '光学采集板 V1', Drawing_Number: 'DWG-001-A', Item_Type: 'SFG', Unit: 'pcs', Status: 'Active' },
      { Item_ID: 'ITM-002', Item_Name: '传感器芯片', Item_Type: 'RAW', Unit: 'pcs', Status: 'Active' },
      { Item_ID: 'ITM-003', Item_Name: '整机模组', Item_Type: 'FG', Unit: 'set', Status: 'Active' }
    ],
    BOM_Recipe: [
      { Recipe_ID: 'BOM-001', Parent_Item_ID: 'ITM-001', Child_Item_ID: 'ITM-002', Qty_Per_Unit: 2, Supply_Mode: 'COMPANY', Is_Optional: false },
      { Recipe_ID: 'BOM-002', Parent_Item_ID: 'ITM-003', Child_Item_ID: 'ITM-001', Qty_Per_Unit: 1, Supply_Mode: 'COMPANY', Is_Optional: false }
    ],
    Inventory_Ledger: [
      { Ledger_ID: 'LED-001', Item_ID: 'ITM-001', Qty_Delta: 8, Location_Holder: '主仓库' }
    ],
    Order_Master: [
      { Order_ID: 'ORD-001', Order_Category: 'SO_FORMAL', Status: 'Open', Is_Archived: false }
    ],
    Order_Line: [
      { Order_Line_ID: 'OL-001', Order_ID: 'ORD-001', Item_ID: 'ITM-001', Requested_Qty: 5, Fulfilled_Qty: 0, Line_Status: 'Open' }
    ]
  };
  const db = { tables: {}, useApi: true, requests: [] };
  for (const [n, h] of Object.entries(g.schema)) {
    db.tables[n] = g.buildMemoryTable_(n, 1, h, [h, ...(seed[n] || []).map(r => h.map(k => r[k] ?? ''))]);
  }
  const read = () => g.exportDbSnapshot_(db).data;
  return { g, db, read };
}

test('P2-02：前后端 planItemRevision 保持一致', () => {
  assert.ok(code.includes(planItemRevision.toString().replaceAll('\r', '')), 'planItemRevision');
});

test('P2-02：设计换版创建新料号、复制BOM、保留旧料与旧BOM、可选停用旧料并统计上级影响面', () => {
  const { g, db, read } = setup();
  const impact = revisionImpact(read(), 'ITM-001');
  assert.equal(impact.stockQty, 8);
  assert.equal(impact.openOrders, 1);
  assert.equal(impact.ownBomCount, 1);
  assert.equal(impact.parents.length, 1);
  assert.equal(impact.parents[0].Parent_Item_ID, 'ITM-003');

  const res = g.createItemRevision_(db, {
    Old_Item_ID: 'ITM-001',
    New_Item_Name: '光学采集板 V2',
    New_Drawing_Number: 'DWG-001-B',
    Interchangeability: 'NONE',
    Effective_Date: '2027-01-05',
    Change_Summary: 'MIPI 接口由 2-lane 升级为 4-lane，结构孔位调整，不可互换',
    Operator_ID: '王佳磊',
    Copy_Bom: true,
    Deprecate_Old: true
  });

  assert.equal(res.item.Item_ID, 'ITM-004');
  assert.equal(res.copiedBom.length, 1);
  assert.equal(res.copiedBom[0].Parent_Item_ID, 'ITM-004');
  assert.equal(res.copiedBom[0].Child_Item_ID, 'ITM-002');
  assert.equal(res.revision.Old_Item_ID, 'ITM-001');
  assert.equal(res.revision.New_Item_ID, 'ITM-004');

  const data = read();
  // 旧料号停用，但旧 BOM 与历史库存不变
  assert.equal(data.Item_Master.find(i => i.Item_ID === 'ITM-001').Status, 'Deprecated');
  assert.equal(data.BOM_Recipe.filter(b => b.Parent_Item_ID === 'ITM-001').length, 1);
  assert.equal(data.BOM_Recipe.filter(b => b.Parent_Item_ID === 'ITM-004').length, 1);
  // 上级 BOM 不被静默替换
  assert.equal(data.BOM_Recipe.find(b => b.Recipe_ID === 'BOM-002').Child_Item_ID, 'ITM-001');
  // latestRevisionFor 返回最新升级记录
  const latest = latestRevisionFor(data, 'ITM-001');
  assert.equal(latest.New_Item_ID, 'ITM-004');
  assert.equal(latest.New_Item_Name, '光学采集板 V2');

  // 重复启用名称、缺少变更说明均拒绝
  assert.throws(() => g.createItemRevision_(db, {
    Old_Item_ID: 'ITM-001', New_Item_Name: '光学采集板 V2', Interchangeability: 'NONE',
    Effective_Date: '2027-01-05', Change_Summary: '重复', Operator_ID: '王佳磊'
  }), /重复/);
  assert.throws(() => g.createItemRevision_(db, {
    Old_Item_ID: 'ITM-001', New_Item_Name: '光学采集板 V3', Interchangeability: 'NONE',
    Effective_Date: '2027-01-05', Change_Summary: '   ', Operator_ID: '王佳磊'
  }), /变更说明/);
});

test('P2-02：migrateAllocation57 幂等建表，重复运行零写入，表头冲突拒绝', () => {
  const { g } = setup();
  let calls = 0;
  let sheet = null;
  Object.assign(g, {
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'book-1' }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: () => sheet, getSheets: () => [] }) },
    Sheets: {
      Spreadsheets: {
        batchUpdate: ({ requests }) => {
          calls++;
          const headers = requests[1].updateCells.rows[0].values.map(v => v.userEnteredValue.stringValue);
          sheet = { getLastColumn: () => headers.length, getRange: () => ({ getValues: () => [headers] }), headers };
        }
      }
    }
  });
  const first = g.migrateAllocation57();
  assert.deepEqual(Array.from(first.created), ['Item_Revision']);
  const second = g.migrateAllocation57();
  assert.deepEqual(Array.from(second.created), []);
  assert.equal(calls, 1);
  sheet.headers[0] = 'Wrong';
  assert.throws(() => g.migrateAllocation57(), /表头冲突/);
});

test('P2-02：本地演示 store 执行设计换版与 GAS 一致', async () => {
  const { read } = setup();
  const store = createStore(() => {}, { initialConfig: null });
  store.state.data = structuredClone(read());
  await store.mutate('createItemRevision', {
    Old_Item_ID: 'ITM-001', New_Item_Name: '光学采集板 V2',
    Interchangeability: 'NEW_REPLACES_OLD', Effective_Date: '2027-01-05',
    Change_Summary: '电源滤波升级', Operator_ID: '王佳磊', Copy_Bom: true
  });
  assert.equal(store.state.data.Item_Revision.length, 1);
  const newId = store.state.data.Item_Revision[0].New_Item_ID;
  assert.equal(newId, 'ITM-004');
  assert.equal(store.state.data.BOM_Recipe.filter(b => b.Parent_Item_ID === newId).length, 1);
});

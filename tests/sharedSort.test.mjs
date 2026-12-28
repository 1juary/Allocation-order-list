import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createStore } from '../src/store.js';
import {
  installSharedSort,
  syncSortState,
  queueOrder,
  sharedOrder,
  sortStatusLabel,
  legacySortChanges,
  flushSharedSort
} from '../src/sharedSort.js';
import { readSequence } from '../src/orderSequence.js';
import { rememberRows, lineView, sortedRows } from '../src/rowMove.js';
import { sortBomChildren, saveBomChildPref } from '../src/bomOrder.js';
import { loadPartnerOrder, savePartnerOrder } from '../src/views/partnersView.js';
import { loadBomTreeOrder, saveBomTreeOrder } from '../src/views/masterView.js';
import { bomDocument } from '../src/components/bomPrint.js';
import { bomWorkbook } from '../src/bomWorkbook.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    clear: () => map.clear()
  };
}

function createGas36Server() {
  const ctx = {};
  vm.runInNewContext(readFileSync('gas/Code.gs', 'utf8') + ';this.tables=TABLES;', ctx);
  const db = { requests: [], useApi: true, tables: {}, receipts: [] };
  for (const [k, h] of Object.entries(ctx.tables)) {
    db.tables[k] = ctx.buildMemoryTable_(k, 1, h, [h]);
  }
  const seed = (table, row) => ctx.upsertDbRow_(db, table, row, false);
  seed('Item_Master', { Item_ID: 'ITM-P', Item_Name: '整机父件', Item_Type: 'FG', Unit: '套', Status: 'Active' });
  seed('Item_Master', { Item_ID: 'ITM-A', Item_Name: '子料甲', Item_Type: 'RAW', Unit: 'pcs', Status: 'Active' });
  seed('Item_Master', { Item_ID: 'ITM-B', Item_Name: '子料乙', Item_Type: 'RAW', Unit: 'pcs', Status: 'Active' });
  seed('BOM_Recipe', { Recipe_ID: 'BOM-001', Parent_Item_ID: 'ITM-P', Child_Item_ID: 'ITM-A', Qty_Per_Unit: 1, Supply_Mode: 'COMPANY' });
  seed('BOM_Recipe', { Recipe_ID: 'BOM-002', Parent_Item_ID: 'ITM-P', Child_Item_ID: 'ITM-B', Qty_Per_Unit: 2, Supply_Mode: 'COMPANY' });
  seed('Partner_Master', { Partner_ID: 'PTN-1', Partner_Name: '示例伙伴一', Partner_Type: 'Customer' });
  seed('Partner_Master', { Partner_ID: 'PTN-2', Partner_Name: '示例伙伴二', Partner_Type: 'Supplier' });
  seed('Order_Master', { Order_ID: 'ORD-001', Order_Category: 'SO_FORMAL', Partner_ID: 'PTN-1', Status: 'Open' });
  seed('Order_Master', { Order_ID: 'ORD-002', Order_Category: 'SO_FORMAL', Partner_ID: 'PTN-1', Status: 'Open' });
  seed('Order_Line', { Order_Line_ID: 'LIN-1', Order_ID: 'ORD-001', Item_ID: 'ITM-A', Requested_Qty: 2, Fulfilled_Qty: 0, Line_Status: 'Open' });
  seed('Order_Line', { Order_Line_ID: 'LIN-2', Order_ID: 'ORD-001', Item_ID: 'ITM-B', Requested_Qty: 3, Fulfilled_Qty: 0, Line_Status: 'Open' });
  seed('Order_Line', { Order_Line_ID: 'LIN-3', Order_ID: 'ORD-002', Item_ID: 'ITM-A', Requested_Qty: 1, Fulfilled_Qty: 0, Line_Status: 'Open' });
  seed('Order_Line', { Order_Line_ID: 'LIN-4', Order_ID: 'ORD-002', Item_ID: 'ITM-B', Requested_Qty: 4, Fulfilled_Qty: 0, Line_Status: 'Open' });

  const snapshot = () => ({
    ok: true,
    schemaVersion: '3.6',
    data: JSON.parse(JSON.stringify(ctx.exportDbSnapshot_(db).data))
  });

  const calls = [];
  async function callGas(_cfg, action, payload) {
    calls.push({ action, payload: structuredClone(payload) });
    if (action === 'getBootstrapData' || action === 'getBootstrap') return snapshot();
    if (action === 'saveSortPreferences') {
      try {
        ctx.saveSortPreferences_(db, payload);
      } catch (err) {
        const msg = err?.message || String(err);
        const wrapped = new Error(msg);
        wrapped.code = msg.includes('排序已由其他人更新') ? 'VERSION_CONFLICT' : 'INVALID_INPUT';
        throw wrapped;
      }
      return snapshot();
    }
    throw new Error('unexpected action ' + action);
  }

  return { db, ctx, calls, snapshot, callGas };
}

test('连续拖动本地即时生效，合并为单次 GAS 3.6 请求，第二个浏览器自动继承包含打印与 Excel 顺序', async () => {
  const server = createGas36Server();
  const cfg = { gasUrl: 'https://example.test/exec', spreadsheetId: 'sheet-demo', token: 'tok' };

  // Browser A: multiple rapid drags across orders, lines, BOM, and partners
  const storageA = makeMemoryStorage();
  globalThis.localStorage = storageA;
  const storeA = createStore(() => syncSortState(), {
    initialConfig: cfg,
    localStorage: storageA,
    sessionStorage: makeMemoryStorage(),
    callGas: server.callGas
  });
  installSharedSort(storeA, () => {});
  await storeA.refresh();
  assert.equal(storeA.state.schemaVersion, '3.6');

  // Consecutive drags within < 1s window
  queueOrder('orders', ['ORD-001', 'ORD-002']);
  queueOrder('orders', ['ORD-002', 'ORD-001']);
  rememberRows(cfg, 'lines:ORD-001', ['LIN-2', 'LIN-1']);
  saveBomTreeOrder(['ITM-P']);
  saveBomChildPref('ITM-P', { ids: ['ITM-B', 'ITM-A'], sortKey: 'manual', sortDir: 'asc' });
  savePartnerOrder(['PTN-2', 'PTN-1'], cfg);

  // Immediate local effect before cloud flush
  assert.equal(sortStatusLabel('orders'), '🟠 本地已保存，等待同步');
  assert.deepEqual(readSequence(cfg), ['ORD-002', 'ORD-001']);
  assert.deepEqual(
    Array.from(lineView(storeA.state.data, cfg).Order_Line.filter(l => l.Order_ID === 'ORD-001').map(l => String(l.Order_Line_ID))),
    ['LIN-2', 'LIN-1']
  );
  assert.equal(server.calls.filter(c => c.action === 'saveSortPreferences').length, 0);

  // Flush batch once and verify single batched request + synced green status
  await flushSharedSort();
  const sortCalls = server.calls.filter(c => c.action === 'saveSortPreferences');
  assert.equal(sortCalls.length, 1);
  assert.equal(sortCalls[0].payload.changes.length, 5);
  assert.equal(sortStatusLabel('orders'), '🟢 已同步云端');
  // Original business row order in DB remains untouched
  assert.deepEqual(server.snapshot().data.Order_Master.map(o => o.Order_ID), ['ORD-001', 'ORD-002']);
  assert.deepEqual(server.snapshot().data.Order_Line.slice(0, 2).map(l => l.Order_Line_ID), ['LIN-1', 'LIN-2']);

  // Browser B: clean localStorage, connects to same DB and refreshes
  const storageB = makeMemoryStorage();
  globalThis.localStorage = storageB;
  const storeB = createStore(() => syncSortState(), {
    initialConfig: cfg,
    localStorage: storageB,
    sessionStorage: makeMemoryStorage(),
    callGas: server.callGas
  });
  installSharedSort(storeB, () => {});
  await storeB.refresh();

  assert.equal(sortStatusLabel('orders'), '🟢 已同步云端');
  assert.deepEqual(readSequence(cfg), ['ORD-002', 'ORD-001']);
  assert.deepEqual(loadPartnerOrder(cfg), ['PTN-2', 'PTN-1']);
  assert.deepEqual(loadBomTreeOrder(), ['ITM-P']);
  assert.deepEqual(
    lineView(storeB.state.data, cfg).Order_Line.filter(l => l.Order_ID === 'ORD-001').map(l => l.Order_Line_ID),
    ['LIN-2', 'LIN-1']
  );
  assert.deepEqual(
    sortBomChildren('ITM-P', storeB.state.data.BOM_Recipe).map(r => r.Child_Item_ID),
    ['ITM-B', 'ITM-A']
  );

  // BOM Print & Excel export inherit Browser A's cloud BOM child order in Browser B
  const doc = bomDocument(storeB.state.data, 'ITM-P', 1, true);
  assert.deepEqual(doc.note.rows.map(r => r[6]), ['ITM-B', 'ITM-A']);
  const wbBlob = bomWorkbook(doc.note, null, '2026-12-28');
  assert.ok(wbBlob.size > 0);

  // Resetting order to [] in cloud overrides stale localStorage in Browser A
  queueOrder('orders', []);
  await flushSharedSort();
  globalThis.localStorage = storageA;
  installSharedSort(storeA, () => {});
  await storeA.refresh();
  assert.deepEqual(sharedOrder('orders'), []);
  assert.deepEqual(readSequence(cfg), []);
});

test('两人分别调整不同订单互不冲突；同时调整同一列表触发版本保护且保留本地改动', async () => {
  const server = createGas36Server();
  const cfg = { gasUrl: 'https://example.test/exec', spreadsheetId: 'sheet-demo', token: 'tok' };
  const initialSnap = server.snapshot();

  // User 1 adjusts lines:ORD-001 directly on server
  await server.callGas(cfg, 'saveSortPreferences', {
    changes: [{ key: 'lines:ORD-001', ids: ['LIN-2', 'LIN-1'], version: 0 }]
  });

  // User 2 still holds older bootstrap snapshot, adjusts lines:ORD-002 -> succeeds without conflict!
  const storage2 = makeMemoryStorage();
  globalThis.localStorage = storage2;
  const store2 = createStore(() => syncSortState(), {
    initialConfig: cfg,
    localStorage: storage2,
    sessionStorage: makeMemoryStorage(),
    callGas: server.callGas
  });
  store2.state.schemaVersion = '3.6';
  store2.state.data = structuredClone(initialSnap.data);
  installSharedSort(store2, () => {});

  rememberRows(cfg, 'lines:ORD-002', ['LIN-4', 'LIN-3']);
  await flushSharedSort();
  assert.equal(sortStatusLabel('lines:ORD-002'), '🟢 已同步云端');
  assert.equal(sortStatusLabel('orders'), '🟠 将当前浏览器排序同步到云端');
  assert.deepEqual(
    sortedRows(store2.state.data.Order_Line.filter(l => l.Order_ID === 'ORD-001'), 'lines:ORD-001', l => l.Order_Line_ID, cfg).map(l => l.Order_Line_ID),
    ['LIN-2', 'LIN-1']
  );
  assert.deepEqual(
    sortedRows(store2.state.data.Order_Line.filter(l => l.Order_ID === 'ORD-002'), 'lines:ORD-002', l => l.Order_Line_ID, cfg).map(l => l.Order_Line_ID),
    ['LIN-4', 'LIN-3']
  );

  // Now someone else updates lines:ORD-001 on server to version 2 while store2 still thinks version is 1
  await server.callGas(cfg, 'saveSortPreferences', {
    changes: [{ key: 'lines:ORD-001', ids: ['LIN-1', 'LIN-2'], version: 1 }]
  });

  rememberRows(cfg, 'lines:ORD-001', ['LIN-2', 'LIN-1']);
  await flushSharedSort();
  // Conflict caught: status turns red, local pending order preserved without silently overwriting server
  assert.equal(sortStatusLabel('lines:ORD-001'), '🔴 同步失败，点击重试');
  assert.deepEqual(sharedOrder('lines:ORD-001'), ['LIN-2', 'LIN-1']);
  assert.equal(
    JSON.parse(server.snapshot().data.UI_Sort_Preference.find(r => r.Preference_ID === 'lines:ORD-001').Sort_Order_JSON)[0],
    'LIN-1'
  );
});

test('历史浏览器排序迁移仅上传云端尚无记录的列表，绝不覆盖同事已有排序', async () => {
  const server = createGas36Server();
  const cfg = { gasUrl: 'https://example.test/exec', spreadsheetId: 'sheet-demo', token: 'tok' };
  const suffix = JSON.stringify([cfg.gasUrl, cfg.spreadsheetId]);

  // Colleague already saved 'orders' in cloud
  await server.callGas(cfg, 'saveSortPreferences', {
    changes: [{ key: 'orders', ids: ['ORD-002', 'ORD-001'], version: 0 }]
  });

  // Current browser has legacy localStorage for BOTH 'orders' and 'partners' + invalid stale ID
  const storage = makeMemoryStorage();
  storage.setItem('allocation_orders_v1:' + suffix, JSON.stringify(['ORD-001', 'ORD-002']));
  storage.setItem('allocation_partner_order_v1:' + suffix, JSON.stringify(['PTN-2', 'PTN-999', 'PTN-1']));
  globalThis.localStorage = storage;

  const store = createStore(() => syncSortState(), {
    initialConfig: cfg,
    localStorage: storage,
    sessionStorage: makeMemoryStorage(),
    callGas: server.callGas
  });
  installSharedSort(store, () => {});
  await store.refresh();

  const changes = legacySortChanges();
  assert.deepEqual(changes, [
    { key: 'partners', ids: ['PTN-2', 'PTN-1'], version: 0 }
  ]);
});

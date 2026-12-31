import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStore } from '../src/store.js';

function memoryStorage() {
  const map = new Map();
  return { getItem: k => map.has(k) ? map.get(k) : null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}

test('订单视图维度、业务类型、状态、搜索和筛选在离开或刷新后保留，行展开恢复风险自动默认', () => {
  const local = memoryStorage(), session = memoryStorage();
  const first = createStore(null, { initialConfig: null, localStorage: local, sessionStorage: session });
  Object.assign(first.state.filters, {
    orderDimension: 'flat', orderCategory: 'SO_FORMAL', orderStatus: 'ALL', orderQuery: '物料 D',
    orderView: 'table', orderPlace: '实验室', expandedOrders: ['ORD-202612-002'], expandedCompanies: ['PRT-001'], expandedPoRows: ['CPO-002'],
    shipping: { buyer: '客户 X', receiver: '周工' }
  });
  first.state.scope = 'Project-Beta';
  first.persistUiState();

  const reopened = createStore(null, { initialConfig: null, localStorage: local, sessionStorage: memoryStorage() });
  assert.equal(reopened.state.scope, 'Project-Beta');
  for (const [key, value] of Object.entries({ orderDimension: 'flat', orderCategory: 'SO_FORMAL', orderStatus: 'ALL', orderQuery: '物料 D', orderView: 'table', orderPlace: '实验室' })) assert.equal(reopened.state.filters[key], value, key);
  assert.equal(reopened.state.filters.expandedOrders, undefined);
  assert.deepEqual(Array.from(reopened.state.filters.expandedCompanies), []);
  assert.deepEqual(Array.from(reopened.state.filters.expandedPoRows), []);
  assert.deepEqual(reopened.state.filters.shipping, { buyer: '客户 X', receiver: '周工' });
});

test('切换展示维度不清空业务类型与呈现方式；搜索输入在防抖刷新前先保存', () => {
  const app = readFileSync('src/app.js', 'utf8');
  assert.match(app, /store\.state\.filters\.orderDimension=next;renderShell\(\);return;/);
  assert.doesNotMatch(app, /dimensionBtn\)\{[^}]*orderCategory='ALL'/);
  const apply = app.slice(app.indexOf('function applySearchInput'), app.indexOf('document.addEventListener(\'compositionstart\''));
  assert.ok(apply.indexOf('store.persistUiState()') < apply.indexOf('setTimeout'));
  assert.match(app, /pagehide[^\n]*persistUiState/);
});

test('风险自动展开态下，手动切换单个订单会继承其余自动展开项再覆盖当前项', () => {
  const app = readFileSync('src/app.js', 'utf8');
  assert.match(app, /Array\.isArray\(store\.state\.filters\.expandedOrders\)[\s\S]*?data-toggle-order-expand\]\[aria-expanded="true"\]/);
  assert.ok(app.includes('expandedOrders=undefined'));
  assert.ok(app.includes('expandedOrders:undefined'));
});

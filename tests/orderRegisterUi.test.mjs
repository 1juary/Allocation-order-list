import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createMockData } from '../src/mock.js';
import { renderOrdersView } from '../src/views/ordersView.js';
import { orderReadiness } from '../src/orderReadiness.js';

test('现代订单台账把物料、短 PO、交付进度、交期和主动作拆成清晰六列', () => {
  const data = createMockData();
  data.Customer_PO.find(p => p.PO_ID === 'CPO-001').PO_No = 'C0N2026120215442900003';
  const html = renderOrdersView(data, { scope: 'ALL', filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table' } });
  assert.ok(html.includes('data-modern-register="1"'));
  for (const label of ['单据 / 往来对象', '订单内容', '库存 / 齐套', '交付进度', '计划交期', '操作']) assert.ok(html.includes(label), label);
  assert.ok(html.includes('class="order-sku-summary"'));
  assert.ok(html.includes('title="物料 D · 光学采集子板 · 已校准 × 6'));
  assert.equal(html.includes('class="order-note-line"'), false);
  assert.ok(html.includes('class="order-readiness '));
  assert.ok(html.includes('class="order-due-tag is-overdue mono"'));
  assert.ok(html.includes('class="order-modern-meter"'));
  assert.equal(html.includes('class="pill-bar order-types"'), false);
  assert.ok(html.includes('id="order-category-filter"'));
});

test('超长关联 PO 在主表缩短并保留完整复制值，商务信息移入操作菜单', () => {
  const data = createMockData();
  data.Customer_PO.find(p => p.PO_ID === 'CPO-001').PO_No = 'C0N2026120215442900003';
  const html = renderOrdersView(data, { scope: 'ALL', filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table' } });
  assert.ok(html.includes('C0N…0003'));
  assert.ok(html.includes('data-copy-text="C0N2026120215442900003"'));
  assert.ok(html.includes('data-copy-label="完整单号"'));
  assert.ok(html.includes('class="order-menu-meta"'));
  assert.equal(html.includes('class="orders-col-comm"'), false);
});

test('订单更多菜单中的业务操作覆盖公共隐藏规则，保持可见且可点击', () => {
  const css = readFileSync('styles/order-register.css', 'utf8');
  assert.ok(css.includes('.order-menu .row-action-btn { opacity: 1 !important; pointer-events: auto !important; }'));
  assert.ok(css.includes("content: '商务状态'"));
});

test('父行库存齐套按业务方向汇总，只有真实缺口使用警示语义', () => {
  const items = { A: { Item_Name: '模组', Unit: '台' }, B: { Item_Name: '线束', Unit: 'pcs' } };
  const outbound = { Order_Category: 'SO_FORMAL', Status: 'Open' };
  const lineA = { Item_ID: 'A', Requested_Qty: 2, Fulfilled_Qty: 0, Line_Status: 'Open' };
  assert.deepEqual(orderReadiness(outbound, [lineA], () => 1, items).label, '缺 1 台');
  assert.equal(orderReadiness(outbound, [lineA], () => 1, items).tone, 'short');
  assert.equal(orderReadiness(outbound, [lineA], () => 3, items).label, '齐套');
  assert.equal(orderReadiness(outbound, [lineA], () => 3, items).tone, 'neutral');
  const lineB = { Item_ID: 'B', Requested_qty: 4, Requested_Qty: 4, Fulfilled_Qty: 0, Line_Status: 'Open' };
  assert.equal(orderReadiness(outbound, [lineA, lineB], () => 0, items).label, '缺 2 项');
  assert.equal(orderReadiness({ Order_Category: 'PO_SUPPLIER', Status: 'Open' }, [lineB], () => 0, items).label, '待收 4 pcs');
  assert.equal(orderReadiness({ Order_Category: 'PRODUCTION', Status: 'Open' }, [lineA], () => 3, items).label, '可领');
  assert.equal(orderReadiness({ Order_Category: 'INTERNAL', Status: 'Open' }, [lineA], () => 3, items).label, '可调');
  assert.equal(orderReadiness({ Order_Category: 'SO_FORMAL', Status: 'Done' }, [lineA], () => 0, items).label, '—');
});

test('默认不展开：单项无箭头，2～3 项可展开，4 项以上交给详情抽屉', () => {
  const base = createMockData();
  const state = { scope: 'ALL', filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table', expandedOrders: ['ORD-202612-001', 'ORD-202612-003'] } };
  const html = renderOrdersView(base, state);
  assert.equal(html.includes('data-toggle-order-expand="ORD-202612-001"'), false);
  assert.ok(html.includes('data-toggle-order-expand="ORD-202612-003"'));
  const many = structuredClone(base);
  const source = many.Order_Line.find(line => line.Order_ID === 'ORD-202612-001');
  for (let i = 0; i < 3; i += 1) many.Order_Line.push({ ...source, Order_Line_ID: 'OL-EXTRA-' + i });
  const large = renderOrdersView(many, state);
  assert.equal(large.includes('data-toggle-order-expand="ORD-202612-001"'), false);
});

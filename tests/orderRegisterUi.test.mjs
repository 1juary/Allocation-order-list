import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createMockData } from '../src/mock.js';
import { renderOrdersView } from '../src/views/ordersView.js';

test('现代订单台账把物料、短 PO、交付进度、交期和主动作拆成清晰六列', () => {
  const data = createMockData();
  data.Customer_PO.find(p => p.PO_ID === 'CPO-001').PO_No = 'C0N2026120215442900003';
  const html = renderOrdersView(data, { scope: 'ALL', filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table' } });
  assert.ok(html.includes('data-modern-register="1"'));
  for (const label of ['单据 / 往来对象', '订单内容', '关联 PO / 单据', '交付进度', '计划交期', '操作']) assert.ok(html.includes(label), label);
  assert.ok(html.includes('class="order-sku-summary"'));
  assert.ok(html.includes('物料 D · 光学采集子板 × 6'));
  assert.ok(html.includes('class="order-note-line"'));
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

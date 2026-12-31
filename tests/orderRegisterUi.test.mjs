import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createMockData } from '../src/mock.js';
import { renderOrdersView } from '../src/views/ordersView.js';
import { orderReadiness } from '../src/orderReadiness.js';
import { businessDate } from '../src/dispatch.js';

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

test('行内展开权限：单项无箭头，所有 2 项及以上订单都可手动展开（含 8 项明细）', () => {
  const base = createMockData();
  const state = { scope: 'ALL', filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table', expandedOrders: ['ORD-202612-001', 'ORD-202612-003'] } };
  const html = renderOrdersView(base, state);
  assert.equal(html.includes('data-toggle-order-expand="ORD-202612-001"'), false);
  assert.ok(html.includes('data-toggle-order-expand="ORD-202612-003"'));
  assert.equal((html.match(/class="order-expand-spacer"/g) || []).length, 4, '每个无箭头订单保留同宽展开槽');
  assert.equal((html.match(/class="order-expand-btn"/g) || []).length, 1, '只有多物料订单渲染可点击箭头');
  const many = structuredClone(base);
  const source = many.Order_Line.find(line => line.Order_ID === 'ORD-202612-001');
  for (let i = 0; i < 7; i += 1) many.Order_Line.push({ ...source, Order_Line_ID: 'OL-EXTRA-' + i });
  const large = renderOrdersView(many, state);
  assert.match(large, /data-toggle-order-expand="ORD-202612-001" aria-expanded="true"/);
  assert.equal((large.match(/data-movable="lines:ORD-202612-001"/g) || []).length, 8);

  const collapsedLarge = renderOrdersView(many, { ...state, filters: { ...state.filters, expandedOrders: ['ORD-202612-003'] } });
  assert.match(collapsedLarge, /data-toggle-order-expand="ORD-202612-001" aria-expanded="false"/);
  assert.equal(collapsedLarge.includes('data-movable="lines:ORD-202612-001"'), false);
});

test('有无展开箭头的订单首列使用相同 28px 操作槽，订单文字起始位置一致', () => {
  const css = readFileSync('styles/order-register.css', 'utf8');
  const button = css.match(/\.modern-register \.orders-table \.order-expand-btn \{([\s\S]*?)\}/)?.[1] || '';
  const spacer = css.match(/\.modern-register \.orders-table \.order-expand-spacer \{([\s\S]*?)\}/)?.[1] || '';
  assert.match(button, /width:\s*28px/);
  assert.match(spacer, /width:\s*28px/);
  assert.match(spacer, /flex:\s*none/);
  assert.match(spacer, /display:\s*inline-block/);
});

test('看板卡片对多物料订单提供独立展开箭头，单项卡片不显示；展开后列出全部明细', () => {
  const data = createMockData();
  const filters = { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'board', expandedOrders: [] };
  const collapsed = renderOrdersView(data, { scope: 'ALL', filters });
  assert.match(collapsed, /class="order-card-disclosure" data-toggle-order-expand="ORD-202612-003" aria-expanded="false"/);
  assert.equal(collapsed.includes('data-toggle-order-expand="ORD-202612-002"'), false);
  assert.equal(collapsed.includes('class="order-card-details"'), false);
  const expanded = renderOrdersView(data, { scope: 'ALL', filters: { ...filters, expandedOrders: ['ORD-202612-003'] } });
  assert.match(expanded, /class="order-card-disclosure" data-toggle-order-expand="ORD-202612-003" aria-expanded="true"/);
  assert.equal((expanded.match(/class="order-card-line"/g) || []).length, 2);
  assert.ok(expanded.includes('物料 B · 核心传感模组'));
  assert.ok(expanded.includes('物料 C · 接口主控板 V2'));
});

test('展开子表收为四列：物料、库存、进度、操作，库存与进度分别对齐父列', () => {
  const data = createMockData();
  const html = renderOrdersView(data, {
    scope: 'ALL',
    filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table', expandedOrders: ['ORD-202612-003'] }
  });
  const header = html.match(/<div class="line-columns">([\s\S]*?)<\/div>/)?.[1] || '';
  assert.equal((header.match(/class="line-col-/g) || []).length, 4);
  assert.ok(header.includes('class="line-col-main"'));
  assert.ok(header.includes('class="line-col-progress"'));
  assert.ok(header.includes('class="line-col-stock"'));
  assert.ok(header.includes('class="line-col-action"'));
  const order = ['line-col-main', 'line-col-stock', 'line-col-progress', 'line-col-action'].map(name => header.indexOf(name));
  assert.ok(order.every((index, i) => index >= 0 && (i === 0 || index > order[i - 1])));
  assert.equal(header.includes('计划交期'), false);
  assert.equal(header.includes('交期状态'), false);

  const css = readFileSync('styles/order-register.css', 'utf8');
  assert.ok(css.includes('grid-template-columns: 50% 14% 15% 21%'));
  assert.ok(css.includes('.modern-register .order-expand-panel .line-main { grid-column: 1;'));
  assert.ok(css.includes('.modern-register .order-expand-panel .line-stock { grid-column: 2;'));
  assert.ok(css.includes('.modern-register .order-expand-panel .fulfill-meter { grid-column: 3;'));
  assert.ok(css.includes('.modern-register .order-expand-panel .line-action { grid-column: 4;'));
});

test('分批交期只贴在交期不同的物料下，继承主单交期的子行不再重复显示日期', () => {
  const data = createMockData();
  const html = renderOrdersView(data, {
    scope: 'ALL',
    filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table', expandedOrders: ['ORD-202612-003'] }
  });
  const schedules = html.match(/class="line-batch-schedule"/g) || [];
  assert.equal(schedules.length, 1);
  const schedule = html.match(/<div class="line-batch-schedule">[\s\S]*?<\/div>/)?.[0] || '';
  assert.ok(schedule.includes('2026-12-05'));
  assert.ok(schedule.includes('已完成'));
  assert.ok(html.includes('class="fulfill-item is-line-closed"'));
});

test('父行移除重复的左侧日期并把交付对象降为纯文字，业务时间保留在悬停说明中', () => {
  const data = createMockData();
  data.Order_Master.find(order => order.Order_ID === 'ORD-202612-002').PO_ID = 'CPO-001';
  const html = renderOrdersView(data, {
    scope: 'ALL',
    filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table' }
  });
  const metas = [...html.matchAll(/<div class="order-who-meta">([\s\S]*?)<\/div>/g)].map(match => match[1]);
  assert.ok(metas.length >= 5);
  assert.ok(metas.every(meta => !meta.includes('class="mono muted"')));
  assert.ok(html.includes('最近流水 2026-12-12'));
  assert.equal(html.includes('业务时间 2026-12-12'), false);
  assert.ok(html.includes('class="order-delivery-to"'));
  assert.ok(html.includes('交付 伙伴 Z（方案联调方）'));

  const css = readFileSync('styles/order-register.css', 'utf8');
  assert.ok(css.includes('.order-delivery-to { padding: 0; border-radius: 0; background: transparent; color: var(--ink-muted, #7c8796);'));
});

test('已完结父行与已完成子行整体降权，真实缺口使用淡红胶囊', () => {
  const data = createMockData();
  data.Order_Line.find(line => line.Order_Line_ID === 'OL-002').Requested_Qty = 50;
  const html = renderOrdersView(data, {
    scope: 'ALL',
    filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table', expandedOrders: ['ORD-202612-003'] }
  });
  assert.ok(html.includes('class="order-readiness short"'));
  assert.ok(html.includes('缺 40 pcs'));
  assert.match(html, /class="clickable-row modern-order-row[^"]*is-closed/);

  const css = readFileSync('styles/order-register.css', 'utf8');
  assert.ok(css.includes('.modern-register .orders-table tbody tr.is-closed > td { background: #fcfcfd; color: var(--ink-muted); }'));
  assert.ok(css.includes('.modern-register .orders-table tr.is-closed .order-sku-lead { color: #64748b; font-weight: 500; }'));
  assert.ok(css.includes('.modern-register .orders-table tr.is-closed .order-modern-meter i.is-done { background: #a9d3b8; }'));
  assert.ok(css.includes('.modern-register .order-expand-panel .fulfill-item.is-line-closed .fulfill-fill.is-done { background: #a9d3b8; }'));
  assert.ok(css.includes('.order-readiness.short { padding: 2px 8px; border-radius: 6px; background: #fff1f0; color: #c5221f; font-weight: 700; }'));
});

test('订单与契约号明文分层：订单、正式 PO、临时 TMP、外部单号各自带标签', () => {
  const formalData = createMockData();
  formalData.Customer_PO.find(po => po.PO_ID === 'CPO-001').PO_No = 'C0N2026120215442900003';
  const state = { scope: 'ALL', filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table' } };
  const formalHtml = renderOrdersView(formalData, state);
  assert.ok(formalHtml.includes('class="order-id-group"'));
  assert.ok(formalHtml.includes('<span class="order-id-label">订单</span>'));
  assert.ok(formalHtml.includes('class="order-ref-kind is-po">正式 PO</span>'));
  assert.ok(formalHtml.includes('aria-label="正式 PO · C0N2026120215442900003"'));
  assert.ok(formalHtml.includes('class="order-ref-kind is-external">外部单号</span>'));

  const tempData = createMockData();
  tempData.Order_Master.find(order => order.Order_ID === 'ORD-202612-002').PO_ID = 'CPO-003';
  const tempHtml = renderOrdersView(tempData, state);
  assert.ok(tempHtml.includes('class="order-ref-kind is-tmp">临时 TMP</span>'));
  assert.ok(tempHtml.includes('aria-label="临时 TMP · TMP-2612-01"'));
  assert.equal(tempHtml.includes('aria-label="PO · TMP-2612-01"'), false);
  assert.ok(tempHtml.includes('aria-label="复制完整临时 TMP TMP-2612-01"'));

  const css = readFileSync('styles/order-register.css', 'utf8');
  assert.ok(css.includes('.order-primary-line { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; min-width: 0; }'));
  assert.ok(css.includes('.order-id-group { display: inline-flex; align-items: center; flex: none; gap: 5px; }'));
  assert.ok(css.includes('.order-ref-inline { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }'));
  assert.ok(css.includes('.modern-register .orders-table tr.is-closed .order-id-label { background: #f1f3f6; color: #8793a3; }'));
});

test('展开明细与上下相邻订单之间保留留白，窄屏改为内嵌圆角面板', () => {
  const css = readFileSync('styles/order-register.css', 'utf8');
  assert.ok(css.includes('.modern-register .order-expand-row > td { padding: 0 0 12px !important; background: #fff !important; border-bottom: 0; }'));
  assert.ok(css.includes('.modern-register .order-expand-panel { background: #f7f9fc; border-top: 1px solid #e4edf6; border-bottom: 1px solid #dce7f2; box-shadow: inset 3px 0 #8eafd5; }'));
  assert.ok(css.includes('.modern-register .order-expand-panel .line-columns > span { min-width: 0; padding: 7px 10px 5px; white-space: nowrap; }'));
  assert.ok(css.includes('.modern-register .orders-table .order-expand-row > td { display: block; padding: 0 8px 4px !important; border: 0; background: transparent !important; }'));
  assert.ok(css.includes('.modern-register .orders-table .order-expand-row .order-expand-panel { border: 1px solid #dfe8f2; border-radius: 8px; overflow: hidden; }'));
});

test('默认仅自动展开有缺料、逾期或今日到期的活跃 2～3 项订单，已完结默认收起', () => {
  const state = (extra = {}) => ({ scope: 'ALL', filters: { orderDimension: 'flat', orderCategory: 'ALL', orderStatus: 'ALL', orderQuery: '', orderView: 'table', ...extra } });
  const base = createMockData();
  const autoHtml = renderOrdersView(base, state());
  assert.match(autoHtml, /data-toggle-order-expand="ORD-202612-003" aria-expanded="true"/);
  assert.equal((autoHtml.match(/class="order-expand-row"/g) || []).length, 1);

  const allCollapsed = renderOrdersView(base, state({ expandedOrders: [] }));
  assert.match(allCollapsed, /data-toggle-order-expand="ORD-202612-003" aria-expanded="false"/);
  assert.equal(allCollapsed.includes('class="order-expand-row"'), false);

  const closed = structuredClone(base);
  closed.Order_Line.push({ ...closed.Order_Line.find(line => line.Order_ID === 'ORD-202612-001'), Order_Line_ID: 'OL-001-B', Planned_Date: '2020-01-01' });
  const closedHtml = renderOrdersView(closed, state());
  assert.match(closedHtml, /data-toggle-order-expand="ORD-202612-001" aria-expanded="false"/);
  assert.match(renderOrdersView(closed, state({ expandedOrders: ['ORD-202612-001'] })), /data-toggle-order-expand="ORD-202612-001" aria-expanded="true"/);

  const calm = structuredClone(base);
  const calmLine = calm.Order_Line.find(line => line.Order_ID === 'ORD-202612-002');
  calmLine.Planned_Date = '2099-12-31';
  calm.Order_Line.push({ ...calmLine, Order_Line_ID: 'OL-002-B' });
  const calmHtml = renderOrdersView(calm, state());
  assert.match(calmHtml, /data-toggle-order-expand="ORD-202612-002" aria-expanded="false"/);

  const shortage = structuredClone(calm);
  Object.assign(shortage.Order_Line.find(line => line.Order_Line_ID === 'OL-002-B'), { Requested_Qty: 50, Fulfilled_Qty: 0, Line_Status: 'Open' });
  assert.match(renderOrdersView(shortage, state()), /data-toggle-order-expand="ORD-202612-002" aria-expanded="true"/);

  const dueToday = structuredClone(calm);
  for (const line of dueToday.Order_Line.filter(item => item.Order_ID === 'ORD-202612-002')) line.Planned_Date = businessDate();
  assert.match(renderOrdersView(dueToday, state()), /data-toggle-order-expand="ORD-202612-002" aria-expanded="true"/);
});

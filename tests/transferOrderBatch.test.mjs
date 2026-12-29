import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockData } from '../src/mock.js';
import { renderActionDrawer } from '../src/components/actionDrawer.js';
import { renderOrdersView } from '../src/views/ordersView.js';
import { renderInspectorContent } from '../src/components/inspectorDrawer.js';
import { openInternalOrderLines, checkTransfer } from '../src/transfer.js';

function makeMultiLineInternalData() {
  const data = createMockData();
  const itemA = data.Item_Master[0];
  const itemB = data.Item_Master[1];
  const itemC = data.Item_Master[2];

  data.Order_Master.push({
    Order_ID: 'ORD-INT-99',
    Order_Category: 'INTERNAL',
    Project_ID: itemA.Project_Code || 'Demo',
    Partner_ID: '个人借用仓',
    Our_DRI: '测试工程师甲',
    Purpose_Background: '研发多板卡整套领用验证',
    Status: 'Partial'
  });
  data.Order_Line.push(
    {
      Order_Line_ID: 'LIN-INT-1',
      Order_ID: 'ORD-INT-99',
      Item_ID: itemA.Item_ID,
      Spec_Variant: '',
      Requested_Qty: 5,
      Fulfilled_Qty: 2, // 剩余待调拨上限 = 3
      Planned_Date: '2026-12-30',
      Line_Status: 'Partial'
    },
    {
      Order_Line_ID: 'LIN-INT-2',
      Order_ID: 'ORD-INT-99',
      Item_ID: itemB.Item_ID,
      Spec_Variant: '',
      Requested_Qty: 4,
      Fulfilled_Qty: 0, // 剩余待调拨上限 = 4
      Planned_Date: '2026-12-30',
      Line_Status: 'Open'
    },
    {
      Order_Line_ID: 'LIN-INT-3',
      Order_ID: 'ORD-INT-99',
      Item_ID: itemC.Item_ID,
      Spec_Variant: '',
      Requested_Qty: 2,
      Fulfilled_Qty: 2, // 已调拨完成，不应进入待调拨批次
      Planned_Date: '2026-12-30',
      Line_Status: 'Done'
    }
  );
  // 补足主仓现货
  data.Inventory_Ledger.push(
    { Ledger_ID: 'LED-T1', Txn_Date: '2026-12-20', Movement_Type: '101_PO_IN', Item_ID: itemA.Item_ID, Lot_Spec_Tag: '', Qty_Delta: 20, Location_Holder: '主仓库' },
    { Ledger_ID: 'LED-T2', Txn_Date: '2026-12-20', Movement_Type: '101_PO_IN', Item_ID: itemB.Item_ID, Lot_Spec_Tag: '', Qty_Delta: 20, Location_Holder: '主仓库' }
  );
  return { data, itemA, itemB, itemC };
}

test('多物料内部领用单在订单列表与详情抽屉均提供「批量调拨」入口，展开子行提供单行「调拨」按钮', () => {
  const { data } = makeMultiLineInternalData();
  const ordersHtml = renderOrdersView(data, {
    scope: 'ALL',
    filters: {
      orderCategory: 'INTERNAL',
      orderStatus: 'ACTIVE',
      expandedOrders: ['ORD-INT-99']
    }
  });
  assert.match(ordersHtml, /data-exec-order-move="ORD-INT-99"[^>]*>批量调拨\(2\)</);
  assert.match(ordersHtml, /data-exec-move="LIN-INT-1"[^>]*>调拨</);
  assert.match(ordersHtml, /data-exec-move="LIN-INT-2"[^>]*>调拨</);

  const insp = renderInspectorContent(data, 'order', 'ORD-INT-99');
  assert.match(insp.html, /data-exec-order-move="ORD-INT-99"[^>]*>整单批量调拨 \(2\)</);
});

test('整单关联内部领用单时自动带出全部待调拨物料、共用去向与领用人，并锁定每行待调拨余量上限', () => {
  const { data, itemA, itemB } = makeMultiLineInternalData();
  const lines = openInternalOrderLines(data, 'ORD-INT-99');
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map(x => [x.Ref_Order_Line_ID, x.Max_Qty]), [
    ['LIN-INT-1', 3],
    ['LIN-INT-2', 4]
  ]);

  const html = renderActionDrawer('transfer', data, { Ref_Order_ID: 'ORD-INT-99' });
  // 顶部按整单选中 ORD-INT-99
  assert.match(html, /id="tr-order-select"[\s\S]*?<option value="ORD-INT-99"[^>]*selected/);
  // 自动带出主仓库 -> 个人借用仓、领用人及用途备注
  assert.match(html, /name="From_Location"[\s\S]*?<option value="主仓库" selected>/);
  assert.match(html, /name="To_Location"[\s\S]*?<option value="个人借用仓" selected>/);
  assert.match(html, /id="tr-holder-person" value="测试工程师甲"/);
  assert.match(html, /研发多板卡整套领用验证/);
  // 首行自动带入待调拨余量 3，且原生 max="3" data-order-max="3"
  assert.match(html, new RegExp(`<option value="${itemA.Item_ID}" selected>`));
  assert.match(html, /上限 3/);
  assert.match(html, /id="tr-qty"[^>]*max="3" data-order-max="3" value="3"/);
  assert.match(html, /class="tr-extra-row tr-primary-row"/);
  // 其余待调拨行序列化进入 data-extra-transfer 供抽屉挂载自动展开，且包含 Max_Qty: 4
  assert.match(html, new RegExp(`data-extra-transfer="[^"]*${itemB.Item_ID}[^"]*&quot;Max_Qty&quot;:4`));
});

test('单行「调拨」点入仅预填当前明细并锁定该行待调拨上限，同时校验超额调拨立即拦截', () => {
  const { data, itemA, itemB } = makeMultiLineInternalData();
  const singleHtml = renderActionDrawer('transfer', data, {
    Ref_Order_ID: 'ORD-INT-99',
    Ref_Order_Line_ID: 'LIN-INT-1'
  });
  assert.match(singleHtml, /id="tr-qty"[^>]*max="3" data-order-max="3" value="3"/);
  assert.match(singleHtml, /data-extra-transfer=""/);

  // 批量调拨在待调拨余量内通过校验（共用同一套个人借用期限）
  const basePayload = {
    Movement_Type: '202_INTERNAL_MOVE',
    Txn_Date: '2026-12-29',
    From_Location: '主仓库',
    To_Location: '个人借用仓',
    Holder_Person: '测试工程师甲',
    Loan_Type: 'TEMPORARY',
    Expected_Return_Date: '2027-01-05',
    Ref_Order_ID: 'ORD-INT-99'
  };
  assert.doesNotThrow(() => checkTransfer(data, basePayload, [
    { Item_ID: itemA.Item_ID, Lot_Spec_Tag: '', Qty: 3, Ref_Order_ID: 'ORD-INT-99', Ref_Order_Line_ID: 'LIN-INT-1' },
    { Item_ID: itemB.Item_ID, Lot_Spec_Tag: '', Qty: 4, Ref_Order_ID: 'ORD-INT-99', Ref_Order_Line_ID: 'LIN-INT-2' }
  ]));

  // 任一行超过订单剩余待调拨数量立即明确提示该行上限并拦截
  assert.throws(() => checkTransfer(data, basePayload, [
    { Item_ID: itemA.Item_ID, Lot_Spec_Tag: '', Qty: 4, Ref_Order_ID: 'ORD-INT-99', Ref_Order_Line_ID: 'LIN-INT-1' },
    { Item_ID: itemB.Item_ID, Lot_Spec_Tag: '', Qty: 4, Ref_Order_ID: 'ORD-INT-99', Ref_Order_Line_ID: 'LIN-INT-2' }
  ]), /调拨数量 \(4\) 超过订单待调拨余量 \(3\)/);

  // 首行自带 #tr-remove-primary「移除」按钮，点击后隐藏首行目标物料栏，仅提交剩余追加行
  assert.match(singleHtml, /id="tr-remove-primary"[^>]*>移除</);
  assert.throws(() => checkTransfer(data, basePayload, []), /请至少保留或添加一项调拨物料/);
});

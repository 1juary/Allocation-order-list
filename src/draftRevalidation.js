// A stored draft is only an intention. Orders, remaining quantities and item
// identities may have changed since it was written, so restore against the
// current snapshot before showing a green inventory preview.
export function validateOutboundDraft(data, snapshot) {
  const conflicts = [];
  const orders = new Map((data?.Order_Master || []).map(order => [order.Order_ID, order]));
  const lines = new Map((data?.Order_Line || []).map(line => [line.Order_Line_ID, line]));
  const items = new Map((data?.Item_Master || []).map(item => [item.Item_ID, item]));
  for (const [rowIndex, row] of (snapshot?.rows || []).entries()) {
    const orderId = String(row.Ref_Order_ID || '').trim();
    if (!orderId) continue;
    const originalQty = Number(row.Qty || 0);
    const itemName = items.get(row.Item_ID)?.Item_Name || row.Item_ID || '物料';
    const base = { rowIndex, orderId, lineId: row.Ref_Order_Line_ID || '', itemId: row.Item_ID || '', itemName, originalQty };
    const order = orders.get(orderId);
    if (!order) {
      conflicts.push({ ...base, code: 'ORDER_NOT_FOUND', currentRemaining: 0, message: `原订单 ${orderId} 已不存在，草稿中的 ${itemName} × ${originalQty} 无法恢复关联` });
      continue;
    }
    if (['Done', 'Cancelled'].includes(order.Status)) {
      conflicts.push({ ...base, code: 'ORDER_CLOSED', currentRemaining: 0, message: `${orderId} 当前${order.Status === 'Done' ? '已发齐' : '已取消'}：草稿原值 ${itemName} × ${originalQty}，当前可发 0` });
      continue;
    }
    const line = lines.get(row.Ref_Order_Line_ID);
    if (!line || line.Order_ID !== orderId) {
      conflicts.push({ ...base, code: 'LINE_NOT_FOUND', currentRemaining: 0, message: `${orderId} 的原明细已不存在：草稿原值 ${itemName} × ${originalQty}，请重新选择订单` });
      continue;
    }
    if (line.Item_ID !== row.Item_ID) {
      conflicts.push({ ...base, code: 'ITEM_CHANGED', currentRemaining: 0, message: `${orderId} 的原明细物料已变化：草稿为 ${itemName}，当前为 ${items.get(line.Item_ID)?.Item_Name || line.Item_ID}` });
      continue;
    }
    if (['Done', 'Cancelled'].includes(line.Line_Status)) {
      conflicts.push({ ...base, code: 'LINE_CLOSED', currentRemaining: 0, message: `${orderId} 的该行已${line.Line_Status === 'Done' ? '发齐' : '取消'}：草稿原值 ${itemName} × ${originalQty}，当前可发 0` });
      continue;
    }
    const currentRemaining = Math.max(0, Number(line.Requested_Qty || 0) - Number(line.Fulfilled_Qty || 0));
    if (currentRemaining <= 0) {
      conflicts.push({ ...base, code: 'ALREADY_FULFILLED', currentRemaining: 0, message: `${orderId} · ${itemName} 已无待发量：草稿原值 ${originalQty}，当前可发 0` });
      continue;
    }
    if (originalQty < 1 || originalQty > currentRemaining) {
      conflicts.push({ ...base, code: 'EXCEEDS_REMAINING', currentRemaining, message: `${orderId} · ${itemName} 原草稿 ${originalQty} 超过当前待发 ${currentRemaining}，请改小或移除` });
    }
  }
  return conflicts;
}

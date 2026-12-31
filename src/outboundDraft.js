// Keep an outbound parcel draft stable while the user adds or removes orders.
// Rows are grouped by order, never by material: one order can contain the same
// material on several lines or batches, and each edited row must survive.
export function rememberOutboundRows(cache, rows) {
  const grouped = new Map();
  for (const row of rows) {
    const orderId = String(row.Ref_Order_ID || '').trim();
    if (!orderId) continue;
    if (!grouped.has(orderId)) grouped.set(orderId, []);
    grouped.get(orderId).push({ ...row });
  }
  for (const [orderId, orderRows] of grouped) cache.set(orderId, orderRows);
  return cache;
}

export function composeOutboundRows(cache, selectedIds, defaultRowsFor) {
  return [...new Set(selectedIds.filter(Boolean))].flatMap(orderId => {
    if (!cache.has(orderId)) cache.set(orderId, defaultRowsFor(orderId).map(row => ({ ...row })));
    return cache.get(orderId).map(row => ({ ...row }));
  });
}

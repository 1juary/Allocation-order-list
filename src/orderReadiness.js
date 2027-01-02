const INBOUND = new Set(['PO_SUPPLIER', 'PO_ADHOC']);
const STOCK_DEMAND = new Set(['SO_FORMAL', 'RD_SAMPLE', 'PRODUCTION', 'INTERNAL']);
const num = value => {
  const parsed = Number(String(value ?? '').replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Summarize whether the open lines of one order can be acted on now.
 * Specific lines own their reservations. Flexible lines share the remaining balance.
 */
export function orderReadiness(order, lines, availableForItem, itemsById = {}, allocationForLine=()=>null) {
  if (!order || ['Done', 'Cancelled'].includes(order.Status)) return { tone: 'none', label: '—', title: '' };
  const open = (lines || []).filter(line => !['Done', 'Cancelled'].includes(line.Line_Status) && num(line.Requested_Qty) - num(line.Fulfilled_Qty) > 0);
  if (!open.length) return { tone: 'none', label: '—', title: '' };
  const category = order.Order_Category;
  if (INBOUND.has(category)) {
    const rows = open.map(line => ({ name: itemsById[line.Item_ID]?.Item_Name || line.Item_ID, qty: num(line.Requested_Qty) - num(line.Fulfilled_Qty), unit: itemsById[line.Item_ID]?.Unit || '件' }));
    const units = new Set(rows.map(row => row.unit));
    const label = units.size === 1 ? `待收 ${rows.reduce((sum, row) => sum + row.qty, 0)} ${rows[0].unit}` : `待收 ${rows.length} 项`;
    return { tone: 'neutral', label, title: rows.map(row => `${row.name} 待收 ${row.qty} ${row.unit}`).join('；') };
  }
  if (!STOCK_DEMAND.has(category)) {
    return { tone: 'neutral', label: `待跟进 ${open.length} 项`, title: open.map(line => itemsById[line.Item_ID]?.Item_Name || line.Item_ID).join('、') };
  }
  const grouped = new Map();
  const missing = [];
  for(const line of open){
    const a=allocationForLine(line);
    if(a?.mode==='PENDING')return {tone:'short',label:'待确认',title:'请先确认订单配置'};
    if(a?.variant!==undefined){
      if(a.need>a.reserved)missing.push({itemId:a.item,name:itemsById[a.item]?.Item_Name||a.item,qty:a.need-a.reserved,unit:itemsById[a.item]?.Unit||'件'});
    }else grouped.set(line.Item_ID,(grouped.get(line.Item_ID)||0)+num(line.Requested_Qty)-num(line.Fulfilled_Qty));
  }
  for (const [itemId, qty] of grouped) {
    const available = Math.max(0, num(availableForItem(itemId)));
    if (available < qty) missing.push({ itemId, name: itemsById[itemId]?.Item_Name || itemId, qty: qty - available, unit: itemsById[itemId]?.Unit || '件' });
  }
  if (missing.length) {
    return {
      tone: 'short', label: missing.length === 1 ? `缺 ${missing[0].qty} ${missing[0].unit}` : `缺 ${missing.length} 项`,
      title: missing.map(row => `${row.name} 缺 ${row.qty} ${row.unit}`).join('；')
    };
  }
  const ready = category === 'PRODUCTION' ? '可领' : category === 'INTERNAL' ? '可调' : '齐套';
  return { tone: 'neutral', label: ready, title: '主仓可用量可覆盖本单剩余需求，已扣除其他订单的配置预留' };
}

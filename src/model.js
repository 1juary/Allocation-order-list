export const MOVEMENT_LABELS = {
  '101_PO_IN': { label: '采购入库', color: 'green' },
  '102_FREE_IN': { label: '零采/送样入库', color: 'green' },
  '103_RETURN_IN': { label: '客户退回入库', color: 'blue' },
  '201_DIRECT_OUT': { label: '发货出库', color: 'blue' },
  '202_INTERNAL_MOVE': { label: '内部调拨', color: 'amber' },
  '301_ASSY_CONSUME': { label: '组装耗料', color: 'purple' },
  '302_ASSY_PRODUCE': { label: '组装成品入库', color: 'purple' },
  '401_ADJUST': { label: '盘点修正', color: 'gray' }
};

export const ORDER_CATEGORY_LABELS = {
  SO_FORMAL: { label: '正式客户订单', color: 'blue' },
  RD_SAMPLE: { label: '研发寄送需求', color: 'purple' },
  PO_SUPPLIER: { label: '供应商采购单', color: 'amber' },
  INTERNAL: { label: '内部领用', color: 'gray' }
};

export const ITEM_TYPE_LABELS = {
  FG: '成品',
  SEMI: '半成品/模组',
  RAW: '原材料/散料',
  DEV_KIT: '开发板/治具'
};

export function buildIndex(data) {
  const itemsById = Object.fromEntries((data.Item_Master || []).map(i => [i.Item_ID, i]));
  const partnersById = Object.fromEntries((data.Partner_Master || []).map(p => [p.Partner_ID, p]));
  const contactsById = Object.fromEntries((data.Contact_Master || []).map(c => [c.Contact_ID, c]));
  const shipmentsById = Object.fromEntries((data.Shipment_Header || []).map(s => [s.Shipment_ID, s]));
  const ordersById = Object.fromEntries((data.Order_Master || []).map(o => [o.Order_ID, o]));
  return { itemsById, partnersById, contactsById, shipmentsById, ordersById };
}

/**
 * 从 Inventory_Ledger 实时聚合库存（按 Item_ID + Lot_Spec_Tag + Location_Holder）
 */
export function computeStockSummary(data) {
  const map = new Map();
  const { itemsById } = buildIndex(data);

  for (const row of (data.Inventory_Ledger || [])) {
    const tag = row.Lot_Spec_Tag || '标准版';
    const loc = row.Location_Holder || '主仓库';
    const key = `${row.Item_ID}__${tag}__${loc}`;
    const prev = map.get(key) || {
      Item_ID: row.Item_ID,
      item: itemsById[row.Item_ID] || { Item_Name: row.Item_ID, Part_Number: '', Unit: 'pcs', Is_Key_Focus: false, Safety_Stock: 0 },
      Lot_Spec_Tag: tag,
      Location_Holder: loc,
      Qty: 0,
      Last_Txn_Date: ''
    };
    prev.Qty += Number(row.Qty_Delta || 0);
    if (row.Txn_Date && row.Txn_Date > prev.Last_Txn_Date) prev.Last_Txn_Date = row.Txn_Date;
    map.set(key, prev);
  }

  return Array.from(map.values()).sort((a, b) => {
    const ka = a.item.Is_Key_Focus ? 0 : 1;
    const kb = b.item.Is_Key_Focus ? 0 : 1;
    if (ka !== kb) return ka - kb;
    return (a.item.Item_Name || '').localeCompare(b.item.Item_Name || '', 'zh-CN');
  });
}

/**
 * 计算按物料聚合的总库存（用于安全库存预警）
 */
export function computeItemTotals(stockSummary) {
  const totals = new Map();
  for (const s of stockSummary) {
    totals.set(s.Item_ID, (totals.get(s.Item_ID) || 0) + s.Qty);
  }
  return totals;
}

export function computeKpis(data) {
  const stockSummary = computeStockSummary(data);
  const itemTotals = computeItemTotals(stockSummary);
  const keyItems = (data.Item_Master || []).filter(i => i.Is_Key_Focus);
  const lowStockCount = keyItems.filter(i => (itemTotals.get(i.Item_ID) || 0) <= Number(i.Safety_Stock || 0)).length;

  const orders = data.Order_Master || [];
  const openDemandCount = orders.filter(o =>
    (o.Order_Category === 'SO_FORMAL' || o.Order_Category === 'RD_SAMPLE') &&
    (o.Status === 'Open' || o.Status === 'Partial')
  ).length;

  const openPoCount = orders.filter(o =>
    o.Order_Category === 'PO_SUPPLIER' &&
    (o.Status === 'Open' || o.Status === 'Partial')
  ).length;

  const pendingPaymentAmount = orders
    .filter(o => o.Order_Category === 'SO_FORMAL' && !o.Actual_Payment_Date && Number(o.Payment_Amount || 0) > 0)
    .reduce((sum, o) => sum + Number(o.Payment_Amount || 0), 0);

  return { lowStockCount, openDemandCount, openPoCount, pendingPaymentAmount, stockSummary, itemTotals };
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

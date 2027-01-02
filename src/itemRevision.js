// Embedded unchanged in Code.gs. Design revision creates a new Item_ID without altering historical records.
function planItemRevision(data, p) {
  const oldId = String(p.Old_Item_ID || '').trim();
  const oldItem = (data.Item_Master || []).find(r => r.Item_ID === oldId);
  if (!oldItem || oldItem.Item_Type === 'KIT' || String(oldItem.Is_Archived).toLowerCase() === 'true') {
    throw Error('请选择有效的原实物料号');
  }
  const newName = String(p.New_Item_Name || '').trim();
  if (!newName) throw Error('请填写新版本物料名称');
  const norm = newName.toLowerCase();
  const dup = (data.Item_Master || []).find(r =>
    String(r.Status || 'Active') === 'Active' &&
    String(r.Is_Archived).toLowerCase() !== 'true' &&
    String(r.Item_Name || '').trim().toLowerCase() === norm
  );
  if (dup) throw Error('新物料名称与现有启用物料重复：' + dup.Item_ID);

  const interchange = String(p.Interchangeability || 'NONE').trim();
  if (!['NONE', 'NEW_REPLACES_OLD', 'BOTH'].includes(interchange)) {
    throw Error('请选择有效的互换结论');
  }
  const summary = String(p.Change_Summary || '').trim();
  if (!summary) throw Error('请填写图纸/结构/电气变更说明');
  const effectiveDate = String(p.Effective_Date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) throw Error('请填写有效的生效日期（YYYY-MM-DD）');
  const operator = String(p.Operator_ID || '').trim();
  if (!operator) throw Error('请填写经办人');

  const copyBom = Boolean(p.Copy_Bom);
  const bomChildren = copyBom
    ? (data.BOM_Recipe || []).filter(r => r.Parent_Item_ID === oldId && String(r.Is_Archived).toLowerCase() !== 'true')
    : [];

  return {
    oldItem,
    newItem: {
      Item_Name: newName,
      Drawing_Number: String(p.New_Drawing_Number ?? oldItem.Drawing_Number ?? '').trim(),
      Alias_Name: String(p.New_Alias_Name ?? oldItem.Alias_Name ?? '').trim(),
      Item_Type: oldItem.Item_Type || 'RAW',
      Category: oldItem.Category || '',
      Unit: oldItem.Unit || 'pcs',
      Project_Scope: oldItem.Project_Scope || '',
      Status: 'Active',
      Notes: String(p.New_Notes || `由 ${oldId} 设计换版升级：${summary}`).trim()
    },
    revision: {
      Old_Item_ID: oldId,
      Interchangeability: interchange,
      Effective_Date: effectiveDate,
      Change_Summary: summary,
      Operator_ID: operator
    },
    bomChildren: bomChildren.map(r => ({
      Child_Item_ID: r.Child_Item_ID,
      Qty_Per_Unit: Number(r.Qty_Per_Unit || 1),
      Supply_Mode: r.Supply_Mode || 'COMPANY',
      Is_Optional: Boolean(r.Is_Optional === true || String(r.Is_Optional).toLowerCase() === 'true'),
      Notes: r.Notes || ''
    })),
    deprecateOld: Boolean(p.Deprecate_Old)
  };
}

export { planItemRevision };

export const INTERCHANGE_LABELS = {
  NONE: '不可互换（新旧彻底隔离）',
  NEW_REPLACES_OLD: '单向替代（新可代旧，旧不可代新）',
  BOTH: '双向可互换'
};

export function revisionImpact(data, itemId) {
  const parents = (data.BOM_Recipe || [])
    .filter(r => r.Child_Item_ID === itemId && String(r.Is_Archived).toLowerCase() !== 'true')
    .map(r => {
      const p = (data.Item_Master || []).find(i => i.Item_ID === r.Parent_Item_ID);
      return {
        Parent_Item_ID: r.Parent_Item_ID,
        Parent_Name: p?.Item_Name || r.Parent_Item_ID,
        Qty_Per_Unit: Number(r.Qty_Per_Unit || 1)
      };
    });
  const ownBomCount = (data.BOM_Recipe || []).filter(
    r => r.Parent_Item_ID === itemId && String(r.Is_Archived).toLowerCase() !== 'true'
  ).length;
  const stockQty = (data.Inventory_Ledger || [])
    .filter(r => r.Item_ID === itemId)
    .reduce((n, r) => n + Number(r.Qty_Delta || 0), 0);
  const openOrders = (data.Order_Line || []).filter(l => {
    if (l.Item_ID !== itemId || ['Done', 'Cancelled'].includes(l.Line_Status)) return false;
    const o = (data.Order_Master || []).find(x => x.Order_ID === l.Order_ID);
    return o && !o.Is_Archived && !['Done', 'Cancelled'].includes(o.Status) &&
      Number(l.Requested_Qty || 0) > Number(l.Fulfilled_Qty || 0);
  }).length;
  return { parents, ownBomCount, stockQty, openOrders };
}

export function latestRevisionFor(data, itemId) {
  const list = (data.Item_Revision || []).filter(r => r.Old_Item_ID === itemId);
  if (!list.length) return null;
  const latest = list[list.length - 1];
  const nextItem = (data.Item_Master || []).find(i => i.Item_ID === latest.New_Item_ID);
  return { ...latest, New_Item_Name: nextItem?.Item_Name || latest.New_Item_ID };
}

// Turn a chosen production output and planned unit count into the company-
// supplied mandatory material plan. Optional and supplier-owned parts are not
// auto-issued. The same comparison is used for live hints and submit warning.
export function productionPlanRequirements(data, outputItemId, units) {
  if (!outputItemId || !Number.isSafeInteger(Number(units)) || Number(units) < 1) return [];
  return (data?.BOM_Recipe || [])
    .filter(row => row.Parent_Item_ID === outputItemId
      && (row.Supply_Mode || 'COMPANY') === 'COMPANY'
      && !(row.Is_Optional === true || String(row.Is_Optional || '').toLowerCase() === 'true'))
    .map(row => ({ Item_ID: row.Child_Item_ID, Qty: Number(row.Qty_Per_Unit || 1) * Number(units) }));
}

export function compareProductionPlan(required, planned) {
  const requiredMap = required instanceof Map ? required : new Map(required.map(row => [row.Item_ID, Number(row.Qty)]));
  const plannedMap = planned instanceof Map ? planned : new Map(Object.entries(planned || {}).map(([id,qty]) => [id,Number(qty)]));
  const missing = [...requiredMap].filter(([id,qty]) => (plannedMap.get(id) || 0) < qty).map(([id,qty]) => ({ Item_ID:id, required:qty, planned:plannedMap.get(id) || 0 }));
  const over = [...plannedMap].filter(([id,qty]) => requiredMap.has(id) && qty > requiredMap.get(id)).map(([id,qty]) => ({ Item_ID:id, required:requiredMap.get(id), planned:qty }));
  const extra = [...plannedMap.keys()].filter(id => !requiredMap.has(id));
  return { missing, over, extra, balanced: !missing.length && !over.length && !extra.length };
}

// Keep this pure planner identical to the embedded GAS copy (checked by tests).
export function planSubcontract(data, p, batch) {
  const {Inventory_Ledger: ledger, Order_Master, Order_Line, BOM_Recipe} = data;
  const line = Order_Line.find(l => l.Order_Line_ID === p.line);
  const order = line && Order_Master.find(o => o.Order_ID === line.Order_ID);
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  check(order && order.Order_Category === 'SUBCONTRACT' && order.Partner_ID, '请选择有效委外订单和加工商');
  const partner = order.Partner_ID;
  const qty = Number(p.qty);
  check(Number.isSafeInteger(qty) && qty > 0, '数量必须为正整数');
  const rows = [];
  const related = ledger.filter(r => r.Ref_Order_Line_ID === p.line && r.Custodian_Partner_ID === partner);
  const sum = list => list.reduce((n,r) => n + Number(r.Qty_Delta), 0);
  const location = p.location || '主仓库';
  const clean = v => { const s = String(v ?? '').trim(); return s === '标准版' ? '' : s; };
  check(!location.startsWith('委外仓·'), '请选择本地库位');
  function add(type, item, delta, tag, external, source = '') {
    rows.push({Movement_Type:type, Item_ID:item, Qty_Delta:delta, Lot_Spec_Tag:tag,
      Location_Holder:external ? '委外仓·' + partner : location,
      Custodian_Partner_ID:external ? partner : '', Related_Ledger_ID:source,
      Ref_Order_ID:order.Order_ID, Ref_Order_Line_ID:p.line, Assembly_Batch_ID:batch,
      Notes:p.notes || '', Txn_Date:p.date});
  }
  // Allocate actual sent lots FIFO, splitting across dispatches when necessary.
  function use(item, amount, type) {
    for (const src of related) {
      if (src.Item_ID !== item || src.Movement_Type !== '501_SUB_SEND' || !amount) continue;
      const left = Number(src.Qty_Delta) + sum(related.concat(rows).filter(r =>
        r.Custodian_Partner_ID && r.Related_Ledger_ID === src.Ledger_ID));
      const n = Math.min(amount, left);
      if (n <= 0) continue;
      add(type,item,-n,clean(src.Stock_Key??src.Lot_Spec_Tag),true,src.Ledger_ID);
      if (type === '504_SUB_RETURN') add(type,item,n,clean(src.Stock_Key??src.Lot_Spec_Tag),false,src.Ledger_ID);
      amount -= n;
    }
    check(!amount, item + ' 本单委外余料不足，缺少 ' + amount);
  }
  if (p.op === 'return' || p.op === 'loss') {
    check(p.op !== 'loss' || String(p.notes || '').trim(), '请填写损耗原因');
    use(p.item, qty, p.op === 'return' ? '504_SUB_RETURN' : '505_SUB_LOSS');
  } else {
    check(!['Cancelled','Done'].includes(order.Status) && !['Cancelled','Done'].includes(line.Line_Status), '单据已关闭');
    const snapshot = data.Subcontract_BOM?.find(r=>r.Order_Line_ID===p.line);
    const recipe = snapshot ? JSON.parse(snapshot.Recipe_JSON) : BOM_Recipe.filter(r => r.Parent_Item_ID === line.Item_ID);
    if (snapshot) check(snapshot.Item_ID === line.Item_ID,'委外单与冻结配方不匹配');
    check(recipe.length && recipe.every(r => ['COMPANY','SUPPLIER'].includes(r.Supply_Mode || 'COMPANY')), '请检查成品 BOM 及供料方式');
    const parts = recipe.filter(r => r.Supply_Mode !== 'SUPPLIER' && String(r.Is_Optional).toLowerCase() !== 'true');
    if (p.op === 'send') {
      check(parts.some(r => r.Child_Item_ID === p.item), '只能发出本单我司必选子件');
      const tag = clean(p.tag);
      const balance = sum(ledger.filter(r => !r.Custodian_Partner_ID && r.Item_ID === p.item &&
        (r.Location_Holder || '主仓库') === location && clean(r.Stock_Key??r.Lot_Spec_Tag) === tag));
      check(balance >= qty, '本地所选规格库存不足，可用 ' + balance);
      add('501_SUB_SEND',p.item,-qty,tag,false);
      add('501_SUB_SEND',p.item,qty,tag,true);
    } else {
      check(p.op === 'receive' && qty + Number(line.Fulfilled_Qty || 0) <= Number(line.Requested_Qty), '收货超过订单余量');
      for (const r of parts) {
        const n = Number(r.Qty_Per_Unit) * qty;
        check(Number.isSafeInteger(n) && n > 0, 'BOM 用量异常');
        use(r.Child_Item_ID,n,'502_SUB_CONSUME');
      }
      add('503_SUB_RECEIVE',line.Item_ID,qty,'',false);
    }
  }
  return rows;
}

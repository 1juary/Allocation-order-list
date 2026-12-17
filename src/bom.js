// Pure functions mirrored in GAS for validation under the script lock.
export function validateRecipe(parent, rows, all) {
  const seen = new Set();
  const parents = new Map();
  for (const r of all) {
    if (!parents.has(r.Child_Item_ID)) parents.set(r.Child_Item_ID, []);
    parents.get(r.Child_Item_ID).push(r.Parent_Item_ID);
  }
  const blocked = new Set([parent]);
  for (const id of blocked) for (const p of parents.get(id) || []) blocked.add(p);
  for (const r of rows) {
    const child = r.Child_Item_ID;
    if (!child) throw Error('请选择子料或移除空行');
    if (parent === child) throw Error('BOM 子料不能引用父项物料自身');
    if (seen.has(child)) throw Error('同一父项不能重复添加相同子料，请合并用量');
    if (blocked.has(child)) throw Error(child + ' 会形成循环引用，请更换子料');
    if (!Number.isSafeInteger(Number(r.Qty_Per_Unit)) || Number(r.Qty_Per_Unit)<1) throw Error('单套用量必须是正整数');
    if (!['COMPANY','SUPPLIER'].includes(r.Supply_Mode || 'COMPANY')) throw Error('未知供料方式');
    seen.add(child);
  }
}

export function recipeLines(data,parent) {
  return data.BOM_Recipe.filter(b=>b.Parent_Item_ID===parent).map(b=>({
    Recipe_ID:b.Recipe_ID,Child_Item_ID:b.Child_Item_ID,Qty_Per_Unit:Number(b.Qty_Per_Unit),
    Is_Optional:String(b.Is_Optional).toLowerCase()==='true',Supply_Mode:b.Supply_Mode||'COMPANY',Notes:b.Notes||''
  }));
}

export function copyRecipe(data,source,parent) {
  const rows=recipeLines(data,source).map(({Recipe_ID,...r})=>r);
  validateRecipe(parent,rows,data.BOM_Recipe);
  return rows;
}

export function changes(before,after) {
  const result=[];
  const find=(list,id)=>list.find(r=>r.Child_Item_ID===id);
  for(const row of after) {
    const prev=find(before,row.Child_Item_ID);
    if(!prev) result.push({kind:'新增',row});
    else if(['Qty_Per_Unit','Is_Optional','Supply_Mode','Notes'].some(k=>prev[k]!==row[k]))
      result.push({kind:'修改',row,prev});
  }
  for(const row of before) if(!find(after,row.Child_Item_ID)) result.push({kind:'移除',row});
  return result;
}

export function kitCount(rows,inventory) {
  const required=rows.filter(r=>!r.Is_Optional && r.Supply_Mode!=='SUPPLIER');
  if(!required.length || required.some(r=>!r.Child_Item_ID || !(r.Qty_Per_Unit>0))) return null;
  return Math.min(...required.map(r=>Math.floor(Math.max(0,inventory.get(r.Child_Item_ID)?.localQty||0)/r.Qty_Per_Unit)));
}

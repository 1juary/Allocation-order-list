// A matching kit suggests consumption only. It never becomes the stocked output.
export function finishRecipe(data,lines,output){
  const recipes=new Map(), ids=new Set(lines.map(x=>x.line.Item_ID));
  for(const r of data.BOM_Recipe||[]){
    if(r.Supply_Mode==='SUPPLIER'||String(r.Is_Optional).toLowerCase()==='true')continue;
    if(!recipes.has(r.Parent_Item_ID))recipes.set(r.Parent_Item_ID,new Map());
    const parts=recipes.get(r.Parent_Item_ID);
    parts.set(r.Child_Item_ID,(parts.get(r.Child_Item_ID)||0)+Number(r.Qty_Per_Unit));
  }
  const kits=data.Item_Master.filter(i=>{
    const parts=recipes.get(i.Item_ID);
    return i.Item_Type==='KIT'&&i.Status!=='Deprecated'&&parts?.size===ids.size&&[...ids].every(k=>parts.has(k));
  });
  const kit=kits.length===1?kits[0]:null;
  const own=recipes.get(output);
  const parts=own||recipes.get(kit?.Item_ID)||new Map();
  const stock=new Map();
  for(const x of lines)stock.set(x.line.Item_ID,(stock.get(x.line.Item_ID)||0)+x.left);
  let max=Infinity;
  for(const [id,n] of parts){
    if(!Number.isSafeInteger(n)||n<=0)return {parts:new Map(),max:0};
    max=Math.min(max,Math.floor((stock.get(id)||0)/n));
  }
  return {parts,max:parts.size?max:0,kit:own?null:kit};
}

export function allocateFinish(parts,qty,batches){
  const need=new Map([...parts].map(([id,n])=>[id,n*qty]));
  const rows=batches.map(({id,stock})=>{
    const n=need.get(id)||0,used=Math.min(stock,n);
    need.set(id,n-used);
    return {used,left:stock-used};
  });
  return {rows,missing:[...need].filter(([,n])=>n>0)};
}

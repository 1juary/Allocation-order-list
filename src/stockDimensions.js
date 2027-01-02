// The same functions are embedded in Code.gs. Keys are never persisted in Lot_Spec_Tag.
function stockDimensions(data){
  const rows=data.Inventory_Ledger||[], byKey=new Map(), byLedger=new Map();
  const index=(name,id)=>new Map((data[name]||[]).map(r=>[r[id],r]));
  const variants=index('Item_Variant','Variant_ID'), sources=index('Item_Approved_Source','Source_ID');
  const lots=index('Lot_Master','Lot_ID'), partners=index('Partner_Master','Partner_ID');
  for(const link of data.Lot_Ledger_Link||[]){
    if(String(link.Enabled).toLowerCase()==='false')continue;
    if(byLedger.has(link.Ledger_ID))throw Error('同一流水有多笔有效批次关联，请先核对 '+link.Ledger_ID);
    byLedger.set(link.Ledger_ID,link);
  }
  for(const r of rows){
    const link=byLedger.get(r.Ledger_ID);
    if(!link){
      r.Receipt_Note='';
      r.Stock_Key='历史未分类';
      r.Stock_Label='历史未分类';
      continue;
    }
    const v=link.Variant_ID||'', s=link.Source_ID||'', b=link.Lot_ID||'';
    const variant=variants.get(v), source=sources.get(s), lot=lots.get(b);
    if(link.Item_ID!==r.Item_ID||Number(link.Qty)!==Math.abs(Number(r.Qty_Delta))||
       (v&&variant?.Item_ID!==r.Item_ID)||(s&&source?.Item_ID!==r.Item_ID)||
       (b&&(lot?.Item_ID!==r.Item_ID||lot.Source_ID&&lot.Source_ID!==s)))
      throw Error('库存流水与批次关联不一致，请核对 '+r.Ledger_ID);
    const key=stockSelection(link);
    if(key&&!byKey.has(key)){
      const supplier=source?[partners.get(source.Partner_ID)?.Partner_Name||('供应商 '+(source.Partner_ID||'')),source.Manufacturer,source.Vendor_Part].filter(Boolean).join(' / '):'';
      const label=[variant?[variant.Name,variant.Parameter].filter(Boolean).join(' '):'无配置',
        supplier,lot&&'批号 '+lot.Vendor_Lot,lot?.Vendor_Date&&(lot.Vendor_Date_Type==='PRODUCTION'?'生产 ':'送货 ')+lot.Vendor_Date].filter(Boolean).join(' · ');
      byKey.set(key,{Item_ID:r.Item_ID,Variant_ID:v,Source_ID:s,Lot_ID:b,label});
    }
    r.Stock_Key=key;
    r.Stock_Label=byKey.get(key)?.label||'无配置';
    r.Receipt_Note=link.Original_Tag||'';
  }
  return byKey;
}

// A stock selection is an exact tuple. Blank and historical are different pools.
function stockSelection(r){
  const v=r.Variant_ID||'',s=r.Source_ID||'',b=r.Lot_ID||'';
  const tuple=v||s||b?JSON.stringify([r.Item_ID,v,s,b]):'';
  const key=String(r.Stock_Key??r.Lot_Spec_Tag??'').trim();
  if(tuple&&key&&tuple!==key)throw Error('选择的库存记录和配置、来源或批次不一致');
  return tuple||key;
}

function stockPosition(r){
  const place=String(r.Location_Holder||'主仓库').trim();
  return JSON.stringify([r.Item_ID,place,r.Stock_Key??String(r.Lot_Spec_Tag||'').trim(),
    place==='个人借用仓'?String(r.Holder_Person||'').trim():'',r.Custodian_Partner_ID||'']);
}

function stockBalances(rows){
  const balance=new Map();
  for(const r of rows){
    const key=stockPosition(r);
    balance.set(key,(balance.get(key)||0)+Number(r.Qty_Delta));
  }
  return balance;
}

function applyStockDelta(balance,row){
  const key=stockPosition(row), before=balance.get(key)??0;
  if(row.Movement_Type==='401_ADJUST'&&row.Business_Type!=='REVERSAL'&&(row.Stock_Key??row.Lot_Spec_Tag)&&!(before>0))
    throw Error('盘点只能选择本仓有余额的库存记录');
  const n=before+Number(row.Qty_Delta);
  if(!Number.isFinite(n)||n<0&&row.Qty_Delta<0)throw Error('当前仓位对应批次库存不足：'+row.Item_ID);
  balance.set(key,n);
}

function stockPosting(row,dimensions){
  const key=String(row.Stock_Key??row.Lot_Spec_Tag??'').trim();
  if(key==='历史未分类')return null;
  const d=dimensions.get(key);
  if(key&&(!d||d.Item_ID!==row.Item_ID))throw Error('库存记录无效，请重新选择本料号的配置、来源和批次');
  return {Link_ID:'LL-'+row.Ledger_ID,Ledger_ID:row.Ledger_ID,Item_ID:row.Item_ID,
    Variant_ID:d?.Variant_ID||'',Source_ID:d?.Source_ID||'',Lot_ID:d?.Lot_ID||'',
    Qty:Math.abs(Number(row.Qty_Delta)),Quality:'',Receipt_Date:'',Original_Tag:'',Enabled:true,Void_Reason:''};
}
export {stockSelection,stockDimensions,stockPosition,stockPosting,stockBalances,applyStockDelta};

export function stockLabel(data,key){
  return key?.startsWith('["')?(data.Inventory_Ledger||[]).find(r=>r.Stock_Key===key)?.Stock_Label||'库存记录已变化':key||'无配置';
}

export function stockDescription(row){
  return [row.Stock_Label,row.Lot_Spec_Tag&&'原备注 '+row.Lot_Spec_Tag,
    row.Receipt_Note&&'入库备注 '+row.Receipt_Note].filter(Boolean).join(' · ');
}

// Raw snapshots (imports and offline reports) enter through the same projection as bootstrap.
export function ensureStockDimensions(data){
  if(data?.Lot_Ledger_Link&&data.Inventory_Ledger?.some(r=>r.Stock_Key===undefined))
    stockDimensions(data);
}

// Read the original form snapshot, not the newest snapshot at submit time.
export function guardsFor(data,action,payload){
  if(action==='saveSortPreferences')return []; // Each list has its own version.
  if(action==='savePhotos')return []; // Album baseline is checked by savePhotos_.
  const ids=new Set();
  function collect(value){
    if(typeof value==='string')ids.add(value);
    else if(value&&typeof value==='object')Object.values(value).forEach(collect);
  }
  collect(payload);
  const guards=[];
  const items=new Set();
  for(const row of data.Order_Line||[]){
    if(ids.has(row.Order_ID)||ids.has(row.Order_Line_ID))items.add(row.Item_ID);
  }
  for(const row of data.BOM_Recipe||[]){
    if(ids.has(row.Parent_Item_ID))items.add(row.Child_Item_ID);
  }
  for(const row of data.Inventory_Ledger||[])if(ids.has(row.Ledger_ID))items.add(row.Item_ID);
  for(const [name,key] of Object.entries({
    Item_Master:'Item_ID',Partner_Master:'Partner_ID',Contact_Master:'Contact_ID',
    Order_Master:'Order_ID',Shipment_Header:'Shipment_ID',Order_Line:'Order_Line_ID',
    Inventory_Ledger:'Ledger_ID',BOM_Recipe:'Recipe_ID'
  })){
    for(const row of data[name]||[]){
      const id=row[key];
      if(!id||(!ids.has(id)&&!(name==='Order_Line'&&ids.has(row.Order_ID))))continue;
      if(name==='Item_Master')items.add(id);
      guards.push([name,id,'Record_Version' in row?Number(row.Record_Version||1):row]);
    }
  }
  if(action.startsWith('record')||action==='disposeScrap'||action==='reverseLedgerEntry'){
    const rows=data.Inventory_Ledger||[];
    for(const item of items){
      const matches=rows.filter(r=>r.Item_ID===item);
      guards.push(['stock',item,[matches.length,matches.at(-1)?.Ledger_ID||'']]);
    }
  }
  return guards;
}

// Only a confirmed response may update the live snapshot. Queue independent edits
// in click order and retain the same envelope for uncertain network retries.
export function createWriteLane(send){
  let tail=Promise.resolve();
  const pending=new Map(),uncertain=new Map();
  function run(action,payload,id,source,start){
    const key=action+JSON.stringify(payload)+(action==='saveLotCatalog'?id:'');
    if(pending.has(key))return pending.get(key);
    const prior=uncertain.get(key);
    const request=prior||{id,body:{...structuredClone(payload),_guards:guardsFor(source,action,payload)}};
    const end=start();
    const job=tail.then(async()=>{
      try{
        let result;
        for(let attempt=0;attempt<2;attempt++){
          try{result=await send(action,request.body,request.id);break}
          catch(e){
            if(e.code&&e.code!=='BUSY'&&e.code!=='SERVICE_ERROR')throw e;
            if(attempt){uncertain.set(key,request);throw e}
            await new Promise(resolve=>setTimeout(resolve,450));
          }
        }
        uncertain.delete(key);
        end(null,result);
        return {ok:true,live:true,requestId:request.id,result,deduplicated:!!result.deduplicated};
      }catch(e){
        if(e.code&&e.code!=='BUSY'&&e.code!=='SERVICE_ERROR')uncertain.delete(key);
        end(e);
        throw e;
      }finally{pending.delete(key)}
    });
    pending.set(key,job);
    tail=job.catch(()=>{});
    return job;
  }
  return {run,reset:()=>uncertain.clear()};
}

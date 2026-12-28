// One preference per list. Never use a business row index as an identifier.
let store,notify,storageKey,source,scheduled,busy=false,error='',durable=true,bound=false;
let remote=new Map(),pending=new Map();
const supported=key=>/^(orders|partners|bom-roots|bom-table|(?:lines|bom-children):[\w.-]+)$/.test(key);
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const version=key=>Number(remote.get(key)?.version||0);
const enabled=()=>Boolean(store?.state.mode==='live'&&Number(store.state.schemaVersion)>=3.6);
export function sharedOrder(key){
  return enabled()?(pending.get(key)||remote.get(key))?.ids:undefined;
}
export function sharedRows(local){
  if(!enabled())return local;
  const result={...local};
  for(const map of [remote,pending])for(const [key,row] of map){
    if(row.ids.length)result[key]=row.ids;else delete result[key];
  }
  return result;
}
export function confirmReset(){
  return !enabled()||(typeof confirm==='function'?confirm('恢复默认顺序将影响连接此数据库的所有人，确定继续？'):true);
}
export function legacySortChanges(){
  if(!store?.state?.data)return [];
  const {config:c={},data:d}=store.state;
  const suffix=JSON.stringify([c?.gasUrl,c?.spreadsheetId]);
  const rows=read('allocation_row_positions_v1:'+suffix,{});
  const all={...rows,orders:read('allocation_orders_v1:'+suffix,[]),
    partners:read('allocation_partner_order_v1:'+suffix,read('allocation_partner_order_v1',[])),
    'bom-roots':read('allocation_bom_tree_order_v1',rows['bom-roots']||[])};
  for(const [id,pref] of Object.entries(read('allocation_bom_child_order_v1',{})))all['bom-children:'+id]=pref?.ids;
  const allowed=new Map();
  function allow(key,id){
    if(!allowed.has(key))allowed.set(key,new Set());
    allowed.get(key).add(id);
  }
  for(const r of d.Order_Master||[])allow('orders',r.Order_ID);
  for(const r of d.Order_Line||[])allow('lines:'+r.Order_ID,r.Order_Line_ID);
  for(const r of d.Partner_Master||[])allow('partners',r.Partner_ID);
  for(const r of d.BOM_Recipe||[]){
    allow('bom-roots',r.Parent_Item_ID);
    allow('bom-table',r.Recipe_ID);
    allow('bom-children:'+r.Parent_Item_ID,r.Child_Item_ID);
  }
  const changes=[];
  for(const [key,list] of Object.entries(all)){
    if(!supported(key)||!Array.isArray(list)||remote.has(key)||pending.has(key))continue;
    const ids=[...new Set(list.filter(id=>allowed.get(key)?.has(id)))];
    if(ids.length)changes.push({key,ids,version:0});
  }
  return changes;
}
function persist(){
  try{
    if(pending.size)localStorage.setItem(storageKey,JSON.stringify([...pending]));
    else if(storageKey)localStorage.removeItem(storageKey);
    durable=true;
  }catch{durable=false}
}
function schedule(){
  clearTimeout(scheduled);
  scheduled=setTimeout(flush,1000);
}
export function queueOrder(key,ids){
  if(!enabled()||!supported(key))return;
  pending.set(key,{key,ids:[...new Set(ids||[])],version:pending.get(key)?.version??version(key)});
  persist();
  if(!error)schedule();
  paint();
}
export function sortStatusLabel(scopeKey='orders'){
  if(!enabled())return '仅本浏览器';
  if(busy)return '🔵 正在同步';
  if(error)return '🔴 同步失败，点击重试';
  if(pending.size)return durable?'🟠 本地已保存，等待同步':'🟠 待同步，请勿关闭';
  if(scopeKey&&!sharedOrder(scopeKey))return '🟠 将当前浏览器排序同步到云端';
  return remote.size?'🟢 已同步云端':'🟠 将当前浏览器排序同步到云端';
}
function toolbarStatusLabel(){
  if(busy)return '🔵 正在同步';
  if(error)return '🔴 同步失败，点击重试';
  if(pending.size)return durable?'🟠 本地已保存，等待同步':'🟠 待同步，请勿关闭';
  const unmigrated=legacySortChanges().length;
  if(unmigrated)return '🟠 将当前浏览器排序同步到云端';
  return remote.size?'🟢 共享排序 · 已同步':'共享排序';
}
function paint(){
  if(typeof document==='undefined')return;
  document.querySelectorAll('[data-sort-status]').forEach(b=>{
    b.textContent=sortStatusLabel(b.dataset.sortStatus||'orders');
  });
  const b=document.querySelector('#shared-sort');
  if(b){
    b.hidden=!enabled()||(!['orders','bom','partners'].includes(store.state.route)&&!pending.size&&!error);
    b.textContent=toolbarStatusLabel();
    b.disabled=busy;
  }
}
export function syncSortState(){
  if(!store)return;
  const s=store.state,c=s.config;
  const next=s.mode==='live'&&c?'allocation_sort_pending:'+JSON.stringify([c.gasUrl,c.spreadsheetId]):'';
  if(next!==storageKey){
    clearTimeout(scheduled);storageKey=next;source=null;remote=new Map();error='';
    try{pending=new Map(next?read(next,[]):[])}catch{pending=new Map()}
  }
  if(enabled()&&source!==s.data.UI_Sort_Preference){
    source=s.data.UI_Sort_Preference;
    remote=new Map();
    for(const r of source||[]){
      try{
        const ids=JSON.parse(r.Sort_Order_JSON);
        if(Array.isArray(ids)&&ids.every(id=>typeof id==='string'))remote.set(r.Preference_ID,{ids,version:r.Record_Version});
      }catch{ /* A malformed preference must not block the business views. */ }
    }
    if(pending.size&&!busy&&!error)schedule();
  }
  paint();
}
export async function flushSharedSort(){
  return flush();
}
async function flush(){
  if(!enabled()||busy||!pending.size||error)return;
  const batch=[...pending.values()],key=storageKey;
  busy=true;paint();
  try{
    await store.mutate('saveSortPreferences',{changes:batch},'同步共享排序',{optimistic:false});
    if(key!==storageKey)return;
    syncSortState();
    for(const row of batch){
      if(pending.get(row.key)===row)pending.delete(row.key);
      else if(pending.has(row.key))pending.get(row.key).version=row.version+1;
    }
    persist();
    notify?.('排序已同步云端，其他设备刷新后可见','success');
  }catch(e){
    if(key===storageKey){
      error=e.message||'同步失败';
      notify?.(error+'。点击排序状态重试或核对。','error');
    }
  }finally{
    busy=false;
    if(!error&&pending.size)schedule();
    paint();
  }
}
async function handleSortActionClick(e){
  if(!e.target?.closest?.('#shared-sort,[data-sort-status]')||!enabled()||busy)return;
  if(error){
    try{if(!(await store.refresh())?.ok)return notify?.('刷新失败，请重试','error')}catch{return}
    syncSortState();
    if(store.state.lastError)return notify?.('刷新失败，请检查连接后重试','error');
    for(const [key,row] of pending){
      if(row.version===version(key))continue;
      const useCloud=JSON.stringify(row.ids)===JSON.stringify(remote.get(key)?.ids)||
        (typeof confirm==='function'?confirm(key+' 的云端顺序已变化。确定采用云端顺序并放弃本次本地更改？取消将保留待处理状态。'):true);
      if(useCloud){
        pending.delete(key);
      }else{
        persist();store.notify?.();return;
      }
    }
    persist();error='';store.notify?.();await flush();return;
  }
  if(pending.size){await flush();return;}
  const changes=legacySortChanges();
  if(!changes.length)return notify?.('🟢 全员共享排序已同步。拖动后约 1 秒自动保存，其他浏览器刷新后可见。');
  if(typeof confirm==='function'&&!confirm('将当前浏览器的 '+changes.length+' 份历史排序同步到云端？仅上传尚无云端记录的列表，不会覆盖同事已有排序。'))return;
  for(const row of changes)pending.set(row.key,row);
  persist();await flush();
}
export function installSharedSort(app,toast){
  clearTimeout(scheduled);
  store=app;notify=toast;storageKey=undefined;source=null;busy=false;error='';
  remote=new Map();pending=new Map();
  syncSortState();
  if(bound||typeof window==='undefined'||typeof document==='undefined')return;
  bound=true;
  window.addEventListener('online',()=>{if(pending.size&&!busy){error='';schedule()}});
  document.addEventListener('click',handleSortActionClick);
}
export function sortCaption(scopeKey='orders'){
  if(!enabled())return '仅本浏览器';
  const safeScope=String(scopeKey||'orders').replace(/"/g,'&quot;');
  return `<button type="button" class="sort-sync-pill" data-sort-status="${safeScope}">${sortStatusLabel(scopeKey)}</button>`;
}

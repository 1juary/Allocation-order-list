import {sharedRows,queueOrder} from './sharedSort.js';
import {icon} from './icons.js';
import {escapeHtml} from './model.js';
import {saveBomChildPref} from './bomOrder.js?v=sort36';

export const grip=(label='移动此行')=>`<button type="button" draggable="true" class="move-grip" aria-label="${escapeHtml(label)}" title="拖动排序，也可按 ↑ ↓ 移动">${icon('grip')}</button>`;
const storageKey=cfg=>'allocation_row_positions_v1:'+JSON.stringify(cfg?[cfg.gasUrl,cfg.spreadsheetId]:['demo']);
function read(cfg){return sharedRows(localRows(cfg))}
function localRows(cfg){
  try{return JSON.parse(localStorage.getItem(storageKey(cfg)))||{}}catch{return {}}
}
export function rememberRows(cfg,key,ids){
  const all=localRows(cfg);
  queueOrder(key,ids);
  if(ids&&ids.length)all[key]=ids;
  else delete all[key];
  if(key==='bom-roots'){
    try{
      if(ids&&ids.length)localStorage.setItem('allocation_bom_tree_order_v1',JSON.stringify(ids));
      else localStorage.removeItem('allocation_bom_tree_order_v1');
    }catch{}
  }else if(key.startsWith('bom-children:')){
    saveBomChildPref(key.slice(13),ids&&ids.length?{ids,sortKey:'manual',sortDir:'asc'}:null);
  }
  try{localStorage.setItem(storageKey(cfg),JSON.stringify(all));return true}catch{return false}
}
export function localRowOrder(cfg,key){
  const list=read(cfg)[key];
  return Array.isArray(list)?list:[];
}
export function sortedRows(rows,key,id,cfg){
  const order=read(cfg)[key];
  if(!Array.isArray(order))return rows;
  const rank=new Map(order.map((x,i)=>[x,i]));
  return [...rows].sort((a,b)=>(rank.get(id(a))??order.length)-(rank.get(id(b))??order.length));
}

// Reorder only slots of the same document, without changing the server snapshot.
export function lineView(data,cfg){
  const preferences=read(cfg),groups=new Map();
  for(const [key,ids] of Object.entries(preferences)){
    if(key.startsWith('lines:')&&Array.isArray(ids))
      groups.set(key.slice(6),{rank:new Map(ids.map((id,i)=>[id,i])),indexes:[]});
  }
  if(!groups.size)return data;
  const lines=data.Order_Line||[];
  lines.forEach((l,i)=>groups.get(l.Order_ID)?.indexes.push(i));
  let result;
  for(const {rank,indexes} of groups.values()){
    const rows=indexes.map(i=>lines[i]).sort((a,b)=>(rank.get(a.Order_Line_ID)??rank.size)-(rank.get(b.Order_Line_ID)??rank.size));
    indexes.forEach((i,n)=>{
      if(rows[n]!==lines[i]){result||=lines.slice();result[i]=rows[n]}
    });
  }
  return result?{...data,Order_Line:result}:data;
}

export function hasLineOrder(cfg,data,ids){
  const selected=new Set(ids),preferences=read(cfg);
  return data.Order_Line.some(l=>selected.has(l.Order_Line_ID)&&preferences['lines:'+l.Order_ID]);
}

export function bindMoves(store,render,toast){
  let source,marker;
  const rowOf=el=>el.closest?.('[data-movable]');
  const siblings=row=>siblingsFrom(row.parentElement);
  function clear(){
    marker?.removeAttribute('data-row-drop');
    marker=null;
  }
  function end(){
    clear();source?.classList.remove('moving-line');source=null;
  }
  function move(row,target,after){
    if(!row?.isConnected||!target||row===target||row.parentElement!==target.parentElement)return;
    const parent=row.parentElement;
    const before=siblings(row),from=before.indexOf(row);
    parent.insertBefore(row,after?target.nextSibling:target);
    const rows=siblings(row),to=rows.indexOf(row);
    if(from===to)return;
    const key=row.dataset.movable;
    if(key){
      const ids=rows.map(r=>r.dataset.moveId);
      const visible=new Set(ids);
      const saved=read(store.state.config)[key]||[];
      let i=0;
      const merged=[...new Set([...saved,...ids])].map(x=>visible.has(x)?ids[i++]:x);
      if(!rememberRows(store.state.config,key,merged))toast('浏览器无法保存排序','error');
      render();
    }else{
      if(parent.id==='ord-lines-wrap')parent.dataset.moved='true';
      parent.dispatchEvent(new CustomEvent('rowsmoved',{bubbles:true,detail:{from,to,rows}}));
    }
    siblingsFrom(parent)[to]?.querySelector('.move-grip')?.focus({preventScroll:true});
  }
  function siblingsFrom(parent){return [...parent.children].filter(el=>el.hasAttribute('data-movable'))}
  document.addEventListener('click',e=>{
    if(e.target.closest('.move-grip')){e.preventDefault();e.stopPropagation()}
  },true);
  document.addEventListener('keydown',e=>{
    if(!e.target.matches('.move-grip')||!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    const row=rowOf(e.target),all=siblings(row),down=e.key==='ArrowDown';
    move(row,all[all.indexOf(row)+(down?1:-1)],down);
    document.activeElement?.scrollIntoView?.({block:'nearest'});
  },true);
  document.addEventListener('dragstart',e=>{
    if(!e.target.closest?.('.move-grip'))return;
    source=rowOf(e.target);
    if(!source)return;
    e.stopPropagation();
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('text/plain','');
    source.classList.add('moving-line');
  },true);
  const below=(e,row)=>{const box=row.getBoundingClientRect();return e.clientY>=box.top+box.height/2};
  document.addEventListener('dragover',e=>{
    if(!source)return;
    const row=rowOf(e.target);
    if(!row||row===source||row.parentElement!==source.parentElement){clear();return}
    e.preventDefault();e.stopPropagation();
    e.dataTransfer.dropEffect='move';
    if(row!==marker)clear();
    marker=row;row.dataset.rowDrop=below(e,row)?'after':'before';
  },true);
  document.addEventListener('drop',e=>{
    if(!source)return;
    e.preventDefault();e.stopPropagation();
    const row=rowOf(e.target),old=source;end();
    if(row)move(old,row,below(e,row));
  },true);
  document.addEventListener('dragend',end,true);
}

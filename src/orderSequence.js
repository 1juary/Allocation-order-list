import {sharedOrder,queueOrder,confirmReset} from './sharedSort.js';
const key=cfg=>'allocation_orders_v1:'+(cfg?JSON.stringify([cfg.gasUrl,cfg.spreadsheetId]):'demo');

export function readSequence(cfg){
  const cloud=sharedOrder('orders');if(cloud)return cloud;
  try{
    const ids=JSON.parse(localStorage.getItem(key(cfg)));
    return Array.isArray(ids)?[...new Set(ids.filter(id=>typeof id==='string'))]:[];
  }catch{return []}
}

// Filtered-out orders keep their slots.
export function reorder(saved,visible,id,target,after){
  const moving=visible.filter(x=>x!==id);
  if(!visible.includes(id)||!moving.includes(target))return saved;
  moving.splice(moving.indexOf(target)+Number(after),0,id);
  const shown=new Set(visible);
  let i=0;
  return [...new Set([...saved,...visible])].map(x=>shown.has(x)?moving[i++]:x);
}

export function bindOrderSequence(store,render,toast){
  const rows=id=>{
    const cards=[...document.querySelectorAll('.order-card-wrap')];
    if(!cards.length)return [...document.querySelectorAll('.orders-table tbody tr[data-inspect-kind="order"]')];
    const lane=cards.find(el=>el.dataset.inspectId===id)?.parentElement;
    return cards.filter(el=>el.parentElement===lane);
  };
  const idOf=row=>row.dataset.inspectId;
  let drag='',mark;
  function clear(){
    mark?.removeAttribute('data-drop');
    mark=null;
  }
  function reset(){
    clear();
    document.querySelector('.moving-order')?.classList.remove('moving-order');
    drag='';
  }
  function save(ids){
    try{
      if(ids.length)localStorage.setItem(key(store.state.config),JSON.stringify(ids));
      else localStorage.removeItem(key(store.state.config));
    }catch{toast('浏览器无法保存排序，请检查本地存储设置','error');return}
    queueOrder('orders',ids);
    Object.assign(store.state.filters,{orderSortField:'smart',orderSortDir:'asc'});
    render();
  }
  function move(id,target,after){
    const all=new Set(store.state.data.Order_Master.map(o=>o.Order_ID));
    const saved=readSequence(store.state.config).filter(x=>all.has(x));
    const visible=rows(id).map(idOf);
    if(!visible.includes(id)||!visible.includes(target)||id===target)return;
    save(reorder(saved,visible,id,target,after));
  }
  document.addEventListener('click',e=>{
    if(e.target.closest('[data-reset-sequence]')&&confirmReset())save([]);
  });
  document.addEventListener('keydown',e=>{
    const handle=e.target.closest('[data-order-grip]');
    if(!handle||!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    const id=handle.dataset.orderGrip,visible=rows(id).map(idOf),down=e.key==='ArrowDown';
    const target=visible[visible.indexOf(id)+(down?1:-1)];
    if(target){
      move(id,target,down);
      rows(id).find(r=>idOf(r)===id)?.querySelector('[data-order-grip]').focus();
    }
  });
  document.addEventListener('dragstart',e=>{
    const handle=e.target.closest('[data-order-grip]');
    if(!handle)return;
    drag=handle.dataset.orderGrip;
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('text/plain',drag);
    handle.closest('tr,.order-card-wrap').classList.add('moving-order');
  });
  function locate(e){
    const row=e.target.closest('.orders-table tbody tr,.order-card-wrap');
    if(!row||row.matches('.order-card-wrap')&&!rows(drag).includes(row))return null;
    const sub=row.classList.contains('order-expand-row');
    const parent=sub?row.previousElementSibling:row;
    if(!parent?.dataset.inspectId||idOf(parent)===drag)return null;
    const box=row.getBoundingClientRect();
    const after=sub||e.clientY>=box.top+box.height/2;
    const end=parent.nextElementSibling;
    return {target:idOf(parent),after,edge:after&&end?.classList.contains('order-expand-row')?end:parent};
  }
  document.addEventListener('dragover',e=>{
    if(!drag)return;
    const hit=locate(e);
    if(!hit){clear();return}
    e.preventDefault();
    e.dataTransfer.dropEffect='move';
    if(mark!==hit.edge)clear();
    mark=hit.edge;
    mark.dataset.drop=hit.after?'after':'before';
  });
  document.addEventListener('drop',e=>{
    if(!drag)return;
    e.preventDefault();
    const hit=locate(e),id=drag;
    reset();
    if(hit)move(id,hit.target,hit.after);
  });
  document.addEventListener('dragend',reset);
}

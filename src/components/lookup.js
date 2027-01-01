import {holderStock} from '../shipping.js';
import {showChoices,ensureChoice,choiceContent,materialChoice} from '../ui/choices.js';
import {recent,remember} from '../assist.js';
import {inStockLots, matches, itemText, optionRows, suggestions} from '../search.js?v=order32a';
import {escapeHtml as h} from '../model.js?v=order32a';

// Delegation also covers rows inserted after a form opens. Keep the original
// select as the only source of submitted IDs, validation and change events.
export function installLookups(getState,{history=true}={}) {
  document.addEventListener('click',e=>{
    const multi=e.target.closest('[data-pick-many]');
    if(multi)pickMany(multi,getState().data);
  });
  if (!HTMLElement.prototype.showPopover) return;
  const selector='select[data-lookup],input[data-suggest]';
  let current;
  const popup=document.createElement('div');
  popup.popover='manual';
  popup.className='lookup-popup';
  popup.innerHTML='<input type="search" autocomplete="off" aria-label="筛选可选项" placeholder="输入关键词筛选"><div role="listbox" id="lookup-results" aria-label="候选项"></div><small aria-live="polite"></small>';
  const search=popup.firstElementChild, list=search.nextElementSibling, hint=popup.lastElementChild;
  const eligible=el=>el?.matches?.(selector)&&!el.matches(':disabled,[readonly]');
  function close(restore=false){
    if(!current)return;
    const {field,editor}=current;
    current=null;
    observer.disconnect();
    for(const key of ['role','aria-expanded','aria-controls','aria-activedescendant','aria-autocomplete'])editor.removeAttribute(key);
    popup.hidePopover();
    popup.remove();
    showChoices(list,[],null);
    if(restore && field.isConnected)field.focus({preventScroll:true});
  }
  const observer=new MutationObserver(()=>{
    if(current&&(!current.field.isConnected||current.field.disabled||!current.field.getClientRects().length))close();
  });
  function position(){
    if(!current)return;
    const rect=current.field.getBoundingClientRect();
    const vp=window.visualViewport;
    const top=vp?.offsetTop||0, left=vp?.offsetLeft||0;
    const w=vp?.width||innerWidth, bottom=top+(vp?.height||innerHeight);
    const width=Math.min(w-16,Math.max(rect.width,current.field.dataset.lookup==='item'?460:340));
    const up=bottom-rect.bottom<240&&rect.top-top>bottom-rect.bottom;
    Object.assign(popup.style,{width:width+'px',left:Math.max(left+8,Math.min(rect.left,left+w-width-8))+'px',
      maxHeight:Math.max(100,Math.min(390,(up?rect.top-top:bottom-rect.bottom)-14))+'px'});
    popup.style.top=(up?Math.max(top+6,rect.top-popup.offsetHeight-4):rect.bottom+4)+'px';
  }
  function highlight(i){
    const s=current;
    list.children[s.active]?.classList.remove('is-current');
    s.active=i;
    if(i>=0)ensureChoice(list,i);
    const row=list.children[i];
    if(row){
      row.classList.add('is-current');
      s.editor.setAttribute('aria-activedescendant',row.id);
      if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop;
      if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight;
    }else s.editor.removeAttribute('aria-activedescendant');
  }
  function render(query=''){
    const s=current;
    s.visible=s.rows.filter(r=>matches(r.text,query));
    const selected=r=>s.strict?r.index===s.field.selectedIndex:r.value===s.field.value;
    const kind=s.field.dataset.lookup;
    showChoices(list,s.visible,(r,i)=>{
      const id=kind==='item'?r.value:s.lineItems?.get(r.value);
      return `<div role="option" id="lookup-opt-${i}" data-choice-index="${i}" aria-posinset="${i+1}" aria-setsize="${s.visible.length}" aria-selected="${selected(r)}">${choiceContent(id,r.label,r.detail)}</div>`;
    });
    hint.textContent=s.visible.length?s.visible.length+' 项 · ↑ ↓ 选择 · Enter 确认 · Esc 收起':
      s.deduct?(s.itemId?`${s.deductLoc}当前无匹配可用批次，请核对物料或调出仓位`:'请先选择物料'):
      s.strict?'没有匹配项，请换个关键词':s.page?'无候选项，仍可自由检索':'无历史选项，可直接填写新值';
    list.scrollTop=0;
    position();
    highlight(s.strict&&s.visible.length?(query?0:Math.max(0,s.visible.findIndex(selected))):-1);
  }
  function open(field, initial=''){
    close();
    const {data:source,scope}=getState();
    const holder=field.form?.querySelector('[data-out-holder] select:enabled');
    const data=holder?holderStock(source,holder.value):source;
    const strict=field.tagName==='SELECT', page=field.type==='search';
    const row=field.closest('.bom-edit-row');
    const itemId=field.dataset.itemId||row?.querySelector('.ol-item,.pi-item,.comp-item')?.value||
      (!row&&field.form?.querySelector('#assy-parent-id,#tr-item-id,select[name=item],select[name=output]')?.value)||'';
    const form=field.form;
    const isDeductTag=field.dataset.suggest==='tag'&&field.dataset.tagDeduct==='1'&&
      !form?.querySelector('[name="Auto_Zero_In"]')?.checked&&
      !(form?.dataset.action==='recordTransferOrAdjust'&&form?.querySelector('#tr-type')?.value==='401_ADJUST');
    if(isDeductTag&&form?.id==='action-drawer-form'){
      const warehouse=form.querySelector('[name="From_Location"]:enabled,[name="Location_Holder"]:enabled');
      if(!warehouse?.value)return;
    }
    const deductLoc=isDeductTag
      ? (String(form?.querySelector('[name="From_Location"]:not(:disabled),[name="Location_Holder"]:not(:disabled),[name="location"]:not(:disabled)')?.value||'').trim()||'主仓库')
      : '';
    const rows=strict?optionRows(field.dataset.lookup,field.options,data):
      suggestions(field.dataset.suggest||field.id,data,itemId,scope,
        field.dataset.partner||field.form?.querySelector('#out-partner-id')?.value,
        {deduct:isDeductTag,location:deductLoc,dimension:getState().filters?.orderDimension,category:getState().filters?.orderCategory});
    if(history&&strict&&['item','partner','contact'].includes(field.dataset.lookup)){
      const ids=recent(field.dataset.lookup);
      const rank=r=>!r.value?-1:ids.includes(r.value)?ids.indexOf(r.value):ids.length;
      rows.sort((a,b)=>rank(a)-rank(b));
    }
    if(!strict&&!rows.length&&!(isDeductTag&&itemId&&!inStockLots(data,itemId,deductLoc).length))return;
    const editor=strict?search:field;
    current={field,editor,rows,strict,page,deduct:isDeductTag,deductLoc,itemId,active:-1};
    if(field.dataset.lookup==='line')current.lineItems=new Map(data.Order_Line.map(l=>[l.Order_Line_ID,l.Item_ID]));
    search.hidden=!strict;
    search.value=initial;
    search.placeholder=({item:'搜名称、料号、图号、别名或项目',order:'搜订单、PO、伙伴或物料',contact:'搜姓名、电话、公司或地址',partner:'搜公司、分类或负责人',line:'搜单号、规格或物料'})[field.dataset.lookup]||'输入关键词筛选';
    editor.setAttribute('role','combobox');
    editor.setAttribute('aria-autocomplete','list');
    editor.setAttribute('aria-controls',list.id);
    editor.setAttribute('aria-expanded','true');
    (field.closest('dialog')||document.body).append(popup);
    popup.showPopover();
    render(initial);
    if(strict)search.focus({preventScroll:true});
    observer.observe(field.closest('dialog')||document.getElementById('app-main'),{childList:true,subtree:true});
  }
  function choose(i){
    const {visible,strict,field}=current;
    const row=visible[i];
    if(!row)return;
    close(true);
    if(strict){
      const opt=field.options[row.index];
      if(!opt||opt.value!==row.value||opt.matches(':disabled')||field.selectedIndex===row.index)return;
      field.selectedIndex=row.index;
      if(history)remember(field.dataset.lookup,row.value);
    }else{
      field.value=row.value;
      field.removeAttribute('data-auto-default');
    }
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.dispatchEvent(new Event('change',{bubbles:true}));
  }
  popup.addEventListener('mousedown',e=>{if(e.target!==search)e.preventDefault()});
  popup.addEventListener('click',e=>{
    const opt=e.target.closest('[data-choice-index]');
    if(current&&opt)choose(+opt.dataset.choiceIndex);
  });
  document.addEventListener('pointerdown',e=>{
    if(popup.contains(e.target))return;
    if(current&&current.field!==e.target)close();
    if(e.button===0&&eligible(e.target)&&e.target.tagName==='SELECT'){
      e.preventDefault();
      open(e.target);
    }
  },true);
  document.addEventListener('click',e=>{
    if(!eligible(e.target))return;
    if(e.target.tagName==='SELECT'){
      e.preventDefault();
      if(!current)open(e.target);
    }else if(current?.field!==e.target)open(e.target);
    else render();
  },true);
  document.addEventListener('input',e=>{
    if(e.target===current?.editor)render(e.target.value);
    else if(e.isTrusted&&eligible(e.target)&&e.target.tagName==='INPUT')open(e.target,e.target.value);
    if(eligible(e.target))e.target.removeAttribute('data-auto-default');
  });
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.keyCode===229)return;
    if(current&&e.target===current.editor){
      if(e.key==='Tab'){close(true);return}
      if(!['Escape','ArrowDown','ArrowUp','Enter'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      const {active,visible}=current;
      if(e.key==='Escape')close(true);
      else if(e.key==='Enter')active<0?close(true):choose(active);
      else if(visible.length)highlight(active<0?(e.key==='ArrowDown'?0:visible.length-1):(active+(e.key==='ArrowDown'?1:-1)+visible.length)%visible.length);
    }else if(eligible(e.target)&&!e.ctrlKey&&!e.metaKey){
      const select=e.target.tagName==='SELECT';
      if(e.key==='ArrowDown'||(select&&(['ArrowUp','Enter',' '].includes(e.key)||e.key.length===1))){
        e.preventDefault();open(e.target,e.key.trim().length===1?e.key:'');
        if(current&&!select&&current.visible.length)highlight(0);
      }
    }
  },true);
  document.addEventListener('focusin',e=>{if(current&&e.target!==current.field&&!popup.contains(e.target))close()});
  document.addEventListener('close',e=>{if(e.target.contains(popup))close()},true);
  document.addEventListener('scroll',e=>{if(current&&!popup.contains(e.target))position()},true);
  window.addEventListener('resize',position);
  window.visualViewport?.addEventListener('resize',position);
}

// Reuse the form's existing row factory so required fields, dates and default
// quantities follow the single-add path. Never overwrite linked or filled rows.
function pickMany(button,data) {
  const form=button.form;
  const add=form.querySelector({'.tr-item':'#tr-add','.ol-item':'#btn-add-order-line','.ib-child':'#btn-add-item-bom-row',
    '.prod-material':'[data-add-extra]', '.pi-item':'#btn-add-parcel-row','.comp-item':'#btn-add-assy-row'}[button.dataset.pickMany]);
  const selector=button.dataset.pickMany;
  const present=()=>Array.from(form.querySelectorAll(selector));
  const existing=new Set(present().map(s=>s.value));
  const bom=selector==='.ib-child';
  const blocked=bom?form.dataset.editItemId:selector==='.comp-item'?form.querySelector('#assy-parent-id')?.value:'';
  const allowed = selector==='.ol-item' ? new Set([...(present()[0]?.options||[])].filter(o=>!o.hidden&&!o.disabled).map(o=>o.value)) : null;
  const items=data.Item_Master.filter(i=>(!allowed||allowed.has(i.Item_ID))&&i.Item_ID!==blocked&&(!bom||!existing.has(i.Item_ID))&&
    i.Status!=='Deprecated'&&(bom||i.Item_Type!=='KIT'));
  const dlg=document.createElement('dialog');
  dlg.className='multi-pick';
  dlg.setAttribute('aria-label','批量选择物料');
  dlg.innerHTML=`<header><strong>批量选择物料</strong><button type="button" data-cancel>取消</button></header>
    <input type="search" aria-label="筛选物料" placeholder="名称、料号、图号、别名或项目" autocomplete="off">
    <div class="multi-list"></div>
    <footer><button type="button" data-clear>清空选择</button><button type="button" class="primary" data-confirm disabled>添加所选 (0)</button></footer>`;
  const box=dlg.querySelector('input'), list=dlg.querySelector('.multi-list'), confirm=dlg.querySelector('[data-confirm]');
  const chosen=new Set();
  function count(){
    confirm.disabled=!chosen.size;
    confirm.textContent='添加所选 ('+chosen.size+')';
  }
  function draw(){
    showChoices(list,items.filter(i=>matches(itemText(i),box.value)),i=>
      `<label><input type="checkbox" value="${h(i.Item_ID)}" ${chosen.has(i.Item_ID)?'checked':''}>
      <span>${materialChoice(i,existing.has(i.Item_ID)?'已在明细中':'')}</span></label>`,
      '<p class="ui-empty">没有匹配的可添加物料</p>');
    count();
  }
  list.onchange=e=>{if(e.target.checked)chosen.add(e.target.value);else chosen.delete(e.target.value);count()};
  box.oninput=draw;
  bindListKeys(box,list,'input[type=checkbox]');
  dlg.querySelector('[data-clear]').onclick=()=>{chosen.clear();draw()};
  dlg.querySelector('[data-cancel]').onclick=()=>dlg.close();
  confirm.onclick=()=>{
    const blanks=present().filter(s=>!s.value&&!s.disabled&&!s.closest('[data-ref-line]:not([data-ref-line=""]),[data-line-id]:not([data-line-id=""]),[data-recipe-id]:not([data-recipe-id=""])'));
    for(const id of chosen){
      let field=blanks.shift();
      if(!field){add.click();field=present().at(-1)}
      if(!field||field.value)break;
      field.value=id;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
    dlg.close();
  };
  dlg.onclose=()=>dlg.remove();
  document.body.append(dlg);
  draw();
  dlg.showModal();
  box.focus();
}

export function bindListKeys(input,container,selector){
  input.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229||!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
    e.preventDefault();
    let rows=[...container.querySelectorAll(selector)];
    if(!rows.length)return;
    const i=rows.findIndex(r=>r.classList.contains('is-current'));
    if(e.key==='Enter'){rows[Math.max(0,i)].click();return}
    if((i===rows.length-1&&e.key==='ArrowDown')||(i<=0&&e.key==='ArrowUp')){
      ensureChoice(container,e.key==='ArrowUp'?-1:i+1);
      rows=[...container.querySelectorAll(selector)];
    }
    const next=i<0?(e.key==='ArrowDown'?0:rows.length-1):(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
    rows.forEach((r,n)=>r.classList.toggle('is-current',n===next));
    rows[next].scrollIntoView({block:'nearest'});
  };
}

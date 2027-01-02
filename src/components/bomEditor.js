import {helpDot} from './helpDot.js?v=drawer61';
import {confirmReset} from '../sharedSort.js';
import {showChoices,materialChoice} from '../ui/choices.js';
import {thumb} from '../photos.js';
import {placePicker,placeQty,placeName} from '../warehouse.js?v=scrap52';
import {bindListKeys} from './lookup.js?v=ui1';
import {matches,itemText} from '../search.js';
import { icon } from '../icons.js';
import {escapeHtml as h,computeInventoryModel,ITEM_TYPE_META} from '../model.js';
import {changes,copyRecipe,kitCount,recipeLines,validateRecipe} from '../bom.js';
import {compareBomRows,getBomChildPref,saveBomChildPref,sortBomChildren} from '../bomOrder.js?v=sort36';


export function openRecipeEditor(store, open, toast, initial='', focusId='', removeLine=false) {
  const data=structuredClone(store.state.data);
  const inv=computeInventoryModel(data).byItemMap;
  const catalog=data.Item_Master;
  const byId=new Map(catalog.map(i=>[i.Item_ID,i]));
  const label=id=>byId.get(id)?.Item_Name || id;
  const code=id=>[id,byId.get(id)?.Drawing_Number].filter(Boolean).join(' · ');
  const describe=r=>[r.Qty_Per_Unit+' '+(byId.get(r.Child_Item_ID)?.Unit||'pcs'),r.Supply_Mode==='SUPPLIER'?'供应商自备':'我司供料',r.Is_Optional?'可选':'必选',r.Notes].filter(Boolean).join(' · ');
  const counts=new Map();
  for(const b of data.BOM_Recipe)counts.set(b.Parent_Item_ID,(counts.get(b.Parent_Item_ID)||0)+1);
  const kitParents=catalog.filter(i=>counts.has(i.Item_ID));
  let parent=initial, before=recipeLines(data,parent), rows=sortBomChildren(parent,structuredClone(before)), picker=null,review=false, multiSel=new Set();
  let activePref=getBomChildPref(parent);
  const persistOrder=(sortKey='manual',sortDir='asc')=>{
    if(!parent)return;
    activePref=rows.length?{ids:rows.map(r=>r.Child_Item_ID),sortKey,sortDir}:null;
    if(!dirty())saveBomChildPref(parent,activePref);
    store.notify();
  };
  const dirty=()=>changes(before,rows).length>0;
  open('BOM','配置 BOM',`<form id="bom-kit" class="form-stack">
    <div class="recipe-guide">
      <ol aria-label="配置进度"><li>选择父件</li><li>配置子料</li><li>确认变更</li></ol><span data-guide-help></span>
      ${placePicker(data,'bom','主仓库')}
    </div>
    <div class="recipe-instruction" role="status"></div>
    <div class="kit-top"><button type="button" data-pick="parent"></button>
    <div style="display:flex;gap:0.4rem;flex-wrap:wrap;align-items:center;">
      ${kitParents.length ? `<span class="kit-select-wrap">${icon('kit')}<select data-lookup="item" id="bom-quick-kit" aria-label="快捷导入材料包" class="kit-select">
        <option value="">快捷选材料包追加...</option>
        ${kitParents.map(k=>`<option value="${h(k.Item_ID)}">${k.Item_Type==='KIT'?'[材料包] ':''}${h(k.Item_Name)} (${counts.get(k.Item_ID)}项)</option>`).join('')}
      </select></span><button type="button" class="sm" id="btn-bom-quick-import">追加导入</button>` : ''}
      <button type="button" data-pick="copy">复制其他 BOM</button>
    </div></div>
    <section class="kit-picker" hidden>
      <div><input type="search" aria-label="搜索物料" placeholder="搜索名称、料号、图号、项目或别名"><button type="button" class="primary sm" id="btn-kit-multi-confirm" hidden>确认添加 (0)</button><button type="button" data-dismiss>返回</button></div>
      <div class="parent-filters" hidden>
        <label>物料形态<select data-parent-type><option value="">全部形态</option>
          ${Object.entries(ITEM_TYPE_META).map(([type,meta])=>`<option value="${type}">${h(meta.label)}</option>`).join('')}
        </select></label>
        <label><input type="checkbox" data-show-retired>显示已停用</label>
      </div>
      <div class="recipe-results"  aria-live="polite"></div>
      <div class="kit-options"></div>
    </section>
    <div class="kit-content">
      <div class="kit-grid kit-head"></div>
      <div class="kit-lines"></div>
      <div style="display:flex;gap:0.45rem;align-items:center;flex-wrap:wrap;">
        <button type="button" data-pick="add">${icon('plus')} 添加子物料（支持多选）</button>
        <button type="button" class="ghost-btn sm" id="btn-bom-clear-all" style="color:var(--terracotta);">${icon('trash')} 清空全部子料</button>
      </div>
      <div class="kit-count"></div>
    </div>
    <div class="kit-review" hidden></div>
    <output aria-live="polite"></output>
    <div class="dialog-actions"><span class="muted spacer">${helpDot('不改变库存及已冻结的委外用料')}</span>
      <button type="button" data-back>取消</button><button type="submit" class="primary">预览变更</button>
    </div>
  </form>`,(body,dlg)=>{
    const form=body.querySelector('form'), q=s=>form.querySelector(s);
    const panel=q('.kit-picker'),search=q('input[type=search]'),out=q('output');
    const submit=q('[type=submit]');
    let place='主仓库';
    q('[data-warehouse]').onchange=e=>{place=e.target.value;summary();if(picker!==null)filter()};
    const typeFilter=q('[data-parent-type]'),showRetired=q('[data-show-retired]');
    typeFilter.onchange=showRetired.onchange=()=>filter();
    function guide(){
      const choosing=picker==='parent',step=choosing?1:review?3:2;
      form.dataset.step=step;
      q('.parent-filters').hidden=!choosing;
      q('.kit-top').hidden=choosing;
      q('[data-dismiss]').hidden=!parent||choosing;
      submit.hidden=picker!==null;
      q('[data-back]').textContent=review?'返回修改':picker!==null&&parent?'返回配方':'取消';
      form.querySelectorAll('.recipe-guide li').forEach((el,i)=>{
        if(i+1===step)el.setAttribute('aria-current','step');
        else el.removeAttribute('aria-current');
      });
      const message=choosing
        ? (parent?'当前父件为「'+label(parent)+'」。点击下方卡片切换父件。':'要为哪个物料配置 BOM？点击下方一张卡片选择父件。')
        :review?'核对「'+label(parent)+'」的变更，确认保存后生效。'
        :picker==='copy'?'选择来源配方，复制后将替换当前草稿。'
        :picker==='add'?'勾选所需子料，再点击「确认添加」。'
        :picker!==null?'从下方选择物料。'
        :'为下方父件添加或调整子料，填写每套用量后预览变更。';
      const prominent=review||picker==='copy';
      q('.recipe-instruction').hidden=!prominent&&!choosing;
      q('.recipe-instruction').textContent=prominent?message:choosing?(parent?'当前父件 · '+label(parent):'请选择父件'):'';
      q('[data-guide-help]').innerHTML=prominent?'':helpDot(message);
    }
    function filter(keep=false){
      const existing=new Set(rows.map(r=>r.Child_Item_ID));
      const term=search.value.trim().toLowerCase();
      const isMulti=picker==='add';
      const confirmBtn=q('#btn-kit-multi-confirm');
      if(confirmBtn){confirmBtn.hidden=!isMulti;confirmBtn.disabled=multiSel.size===0;confirmBtn.textContent=`确认添加 (${multiSel.size})`}
      const type=typeFilter.value,includeRetired=showRetired.checked;
      const items=catalog.filter(i=>{
        if(picker==='parent'&&((type&&i.Item_Type!==type)||(!includeRetired&&i.Status==='Deprecated')))return false;
        const id=i.Item_ID;
        if((picker==='copy'||picker==='importKit') && (id===parent||!counts.has(id)))return false;
        if(!['copy','importKit','parent'].includes(picker) && (id===parent || existing.has(id) || i.Status==='Deprecated'))return false;
        return matches(itemText(i),term);
      });
      q('.recipe-results').textContent=(picker==='parent'?'可选父件':'匹配物料')+'（'+items.length+'）';
      showChoices(q('.kit-options'),items,i=>{
        const picked=isMulti && multiSel.has(i.Item_ID);
        const count=(picker==='copy'||picker==='importKit') && counts.get(i.Item_ID);
        const recipe=picker==='parent'?`<small class="recipe-state">${counts.has(i.Item_ID)?'已有配方 · '+counts.get(i.Item_ID)+' 项子料':'新建配方'}</small>`:'';
        const extra=count?`含 ${count} 项子料`:`${placeName(place)} ${placeQty(inv.get(i.Item_ID),place)}`;
        return `<button type="button" data-choice="${h(i.Item_ID)}" ${isMulti?`aria-pressed="${picked}"`:''}>${materialChoice(i,extra,picked?icon('check'):'')}${recipe}</button>`;
      },'<p class="ui-empty">没有匹配的可选物料</p>',keep);
    }
    function pick(key){
      picker=key;multiSel.clear();panel.hidden=false;search.value='';
      q('.kit-content').hidden=true;submit.disabled=true;
      search.placeholder=({parent:'搜索父件名称、料号、图号或项目',copy:'选择已有配方的来源物料（将替换当前草稿）',importKit:'选择材料包 / 套件（将其子料批量追加导入当前配方）',add:'多选子料 · 点击可勾选多个，点右侧「确认添加」批量加入'})[key]||'搜索子料 · 名称、料号、图号或别名';
      guide();filter();search.focus();
    }
    function summary(){
      const count=rows.filter(r=>!r.Is_Optional).length;
      const n=kitCount(rows,inv);
      q('.kit-count').textContent=rows.length+' 项子料 · '+count+' 必选 · '+(rows.length-count)+' 可选　｜　主仓必选件可齐套 '+(n===null?'—':n+' 套');
      submit.disabled=!parent || !dirty() || picker!==null;
      rows.forEach((r,i)=>{
        const stock=q('[data-index="'+i+'"] .kit-stock');
        stock.textContent=r.Supply_Mode==='SUPPLIER'?'自备':String(placeQty(inv.get(r.Child_Item_ID),place));
        stock.classList.toggle('late',place==='主仓库'&&!r.Is_Optional && r.Supply_Mode!=='SUPPLIER' && Number(stock.textContent)<r.Qty_Per_Unit);
      });
    }
    function draw(){
      picker=null;review=false;panel.hidden=true;out.textContent='';
      q('.kit-content').hidden=!parent;q('.kit-review').hidden=true;
      q('.kit-top').inert=false;q('[data-back]').textContent='取消';submit.textContent='预览变更';
      guide();
      q('[data-pick=parent]').innerHTML=parent?`${thumb(parent)}<strong>${h(label(parent))}</strong><small style="display:inline-flex;align-items:center;gap:0.2rem;">${h(code(parent))} · ${h(byId.get(parent)?.Project_Code)}　切换父件 ${icon('chevronDown')}</small>`:`<span style="display:inline-flex;align-items:center;gap:0.25rem;">选择父项成品 / 模组 ${icon('chevronDown')}</span>`;
      q('[data-pick=copy]').disabled=!parent;
      const qkSel=q('#bom-quick-kit'), qkBtn=q('#btn-bom-quick-import');
      if(qkSel)qkSel.disabled=!parent;
      if(qkBtn)qkBtn.disabled=!parent;
      const clrBtn=q('#btn-bom-clear-all');
      if(clrBtn)clrBtn.disabled=!rows.length;
      const sortArrow=k=>activePref?.sortKey===k?(activePref.sortDir==='desc'?' ↓':' ↑'):' ↕';
      const sortBtn=(k,txt)=>`<button type="button" class="kit-sort-btn ${activePref?.sortKey===k?'is-sorted':''}" data-bom-sort="${k}" title="点击按${txt}${activePref?.sortKey===k&&activePref.sortDir==='asc'?'降序':'升序'}排列">${txt}<span class="sort-ind">${sortArrow(k)}</span></button>`;
      q('.kit-head').innerHTML=`
        <span style="display:inline-flex;align-items:center;gap:0.35rem;padding-left:22px;">${sortBtn('name','子物料')}<span class="muted">/</span>${sortBtn('id','料号·图号')}</span>
        <span>${sortBtn('qty','单套用量')}</span>
        <span>${sortBtn('supply','供料方式')}</span>
        <span>${sortBtn('opt','属性')}</span>
        <span>${sortBtn('notes','备注')}</span>
        <span style="text-align:center;">${sortBtn('stock','仓位库存')}</span>
        <span style="text-align:right;">${activePref?`<button type="button" class="kit-sort-reset" id="btn-bom-reset-sort" title="恢复数据库原始顺序">重置</button>`:''}</span>
      `;
      q('.kit-lines').innerHTML=rows.map((r,i)=>`<div class="kit-grid" data-index="${i}">
        <div class="kit-child-cell">
          <span class="kit-drag-handle" title="按住上下拖动调整顺序" aria-hidden="true">${icon('grip')}</span>
          <button class="kit-child" type="button" data-pick="${i}">${thumb(r.Child_Item_ID)}<strong>${h(label(r.Child_Item_ID))}</strong><small style="display:inline-flex;align-items:center;gap:0.2rem;">${h(code(r.Child_Item_ID))} ${icon('chevronDown')}</small></button>
        </div>
        <input aria-label="单套用量" type="number" min="1" step="1" required value="${h(r.Qty_Per_Unit)}" data-key="Qty_Per_Unit">
        <select aria-label="供料方式" data-key="Supply_Mode"><option value="COMPANY">我司供料</option><option value="SUPPLIER" ${r.Supply_Mode==='SUPPLIER'?'selected':''}>供应商自备</option></select>
        <select aria-label="属性" data-key="Is_Optional"><option value="0">必选</option><option value="1" ${r.Is_Optional?'selected':''}>可选</option></select>
        <input aria-label="备注" placeholder="${h(byId.get(r.Child_Item_ID)?.Notes||'备注（默认取物料备注）')}" title="${h(byId.get(r.Child_Item_ID)?.Notes||'默认引用 Item_Master 备注')}" value="${h(r.Notes)}" data-key="Notes">
        <span class="kit-stock mono"></span><button type="button" data-remove="${i}" title="移除子料">移除</button>
      </div>`).join('')||'<p class="muted">配方为空，可添加多项子料或复制其他 BOM。</p>';
      summary();
    }
    form.oninput=e=>{
      const el=e.target;
      if(el===search){filter();return}
      const k=el.dataset.key;if(!k)return;
      rows[Number(el.closest('[data-index]').dataset.index)][k]=k==='Qty_Per_Unit'?Number(el.value):k==='Is_Optional'?el.value==='1':el.value;
      out.textContent='';summary();
    };
    bindListKeys(search,q('.kit-options'),'[data-choice]');
    function cancel(e){
      if(!dlg.contains(form)){unbind();return}
      if(form.inert){e.preventDefault();return}
      if(parent && (picker!==null || review)){e.preventDefault();draw();return}
      if(dirty() && !confirm('放弃尚未保存的配方修改？'))e.preventDefault();
    }
    const unbind=()=>dlg.removeEventListener('cancel',cancel);
    dlg.addEventListener('cancel',cancel);dlg.addEventListener('close',unbind,{once:true});
    form.onclick=e=>{
      const btn=e.target.closest('button');if(!btn||btn.type==='submit')return;
      const {pick:key,choice,remove}=btn.dataset;
      out.textContent='';
      if(key!=null)return pick(key);
      if(btn.hasAttribute('data-dismiss'))return draw();
      if(btn.hasAttribute('data-back')){
        if(parent && (review || picker!==null))return draw();
        if(!dirty()||confirm('放弃尚未保存的配方修改？'))dlg.close();
        return;
      }
      if(remove!=null){rows.splice(Number(remove),1);if(activePref)persistOrder(activePref.sortKey,activePref.sortDir);draw();return}
      if(btn.dataset.bomSort){
        if(rows.length<=1)return;
        const k=btn.dataset.bomSort;
        const nextDir=(activePref?.sortKey===k&&activePref.sortDir==='asc')?'desc':'asc';
        rows.sort((a,b)=>compareBomRows(a,b,k,nextDir,{byId,inv,place}));
        persistOrder(k,nextDir);
        draw();
        return;
      }
      if(btn.id==='btn-bom-reset-sort'){
        if(!confirmReset())return;
        activePref=null;
        saveBomChildPref(parent,null);
        const byChild=new Map(rows.map(r=>[r.Child_Item_ID,r]));
        const ordered=[];
        for(const b of before){
          if(byChild.has(b.Child_Item_ID)){ordered.push(byChild.get(b.Child_Item_ID));byChild.delete(b.Child_Item_ID)}
        }
        for(const r of byChild.values())ordered.push(r);
        rows=ordered;
        store.notify();
        draw();
        return;
      }
      if(btn.id==='btn-bom-clear-all'){
        if(!rows.length)return;
        rows=[];
        draw();
        return;
      }
      if(btn.id==='btn-bom-quick-import'){
        const kitId=q('#bom-quick-kit')?.value||'';
        if(!kitId){out.textContent='请先在下拉框中选择一个材料包';return}
        if(kitId===parent){out.textContent='不能导入父项自身';return}
        try{
          const kitLines=copyRecipe(data,kitId,parent);
          const next=rows.slice();
          let added=0;
          for(const kl of kitLines){
            if(kl.Child_Item_ID===parent)continue;
            if(!next.some(r=>r.Child_Item_ID===kl.Child_Item_ID)){next.push(kl);added+=1}
          }
          validateRecipe(parent,next,data.BOM_Recipe);
          rows=next;
          draw();
          if(added===0)out.textContent='该材料包中的子料已全部存在于当前配方中';
        }catch(err){out.textContent=err.message}
        return;
      }
      if(btn.id==='btn-kit-multi-confirm'){
        if(!multiSel.size)return;
        try{
          const next=rows.slice();
          for(const id of multiSel){
            if(!next.some(r=>r.Child_Item_ID===id)){
              next.push({Child_Item_ID:id,Qty_Per_Unit:1,Is_Optional:false,Supply_Mode:'COMPANY',Notes:''});
            }
          }
          validateRecipe(parent,next,data.BOM_Recipe);
          rows=next;
          draw();
        }catch(err){out.textContent=err.message}
        return;
      }
      if(!choice)return;
      try{
        if(picker==='parent'){
          if(choice===parent)return draw();
          if(dirty()&&!confirm('切换父项将放弃当前修改，继续？'))return;
          parent=choice;before=recipeLines(data,parent);activePref=getBomChildPref(parent);rows=sortBomChildren(parent,structuredClone(before));
        }else if(picker==='copy'){
          const copied=copyRecipe(data,choice,parent);
          if(rows.length&&!confirm('用「'+label(choice)+'」的配方替换当前草稿？保存前不会写入。'))return;
          rows=copied;
        }else if(picker==='importKit'){
          const kitLines=copyRecipe(data,choice,parent);
          const next=rows.slice();
          let added=0;
          for(const kl of kitLines){
            if(kl.Child_Item_ID===parent)continue;
            if(!next.some(r=>r.Child_Item_ID===kl.Child_Item_ID)){
              next.push(kl);
              added+=1;
            }
          }
          validateRecipe(parent,next,data.BOM_Recipe);
          rows=next;
          if(added===0)out.textContent='该材料包中的子料已全部存在于当前配方中';
        }else if(picker==='add'){
          if(multiSel.has(choice))multiSel.delete(choice);
          else multiSel.add(choice);
          filter(true);
          return;
        }else{
          const next=rows.slice();
          next[Number(picker)]={...next[Number(picker)],Child_Item_ID:choice};
          validateRecipe(parent,next,data.BOM_Recipe);
          rows=next;
        }
        draw();
      }catch(err){out.textContent=err.message}
    };
    const linesWrap=q('.kit-lines');
    let dragIdx=-1;
    linesWrap.addEventListener('mousedown',e=>{
      const rowEl=e.target.closest('.kit-grid[data-index]');
      if(!rowEl)return;
      if(e.target.closest('.kit-drag-handle'))rowEl.setAttribute('draggable','true');
      else rowEl.removeAttribute('draggable');
    });
    linesWrap.addEventListener('dragstart',e=>{
      const rowEl=e.target.closest('.kit-grid[data-index]');
      if(!rowEl||rowEl.getAttribute('draggable')!=='true'){e.preventDefault();return}
      dragIdx=Number(rowEl.dataset.index);
      rowEl.classList.add('is-dragging');
      if(e.dataTransfer){e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(dragIdx))}
    });
    linesWrap.addEventListener('dragend',()=>{
      dragIdx=-1;
      linesWrap.querySelectorAll('.kit-grid').forEach(el=>{
        el.removeAttribute('draggable');
        el.classList.remove('is-dragging','is-drag-over');
      });
    });
    linesWrap.addEventListener('dragover',e=>{
      if(dragIdx<0)return;
      const targetRow=e.target.closest('.kit-grid[data-index]');
      if(!targetRow||Number(targetRow.dataset.index)===dragIdx)return;
      e.preventDefault();
      if(e.dataTransfer)e.dataTransfer.dropEffect='move';
      linesWrap.querySelectorAll('.kit-grid.is-drag-over').forEach(el=>{if(el!==targetRow)el.classList.remove('is-drag-over')});
      targetRow.classList.add('is-drag-over');
    });
    linesWrap.addEventListener('dragleave',e=>{
      const targetRow=e.target.closest('.kit-grid[data-index]');
      if(targetRow&&!targetRow.contains(e.relatedTarget))targetRow.classList.remove('is-drag-over');
    });
    linesWrap.addEventListener('drop',e=>{
      if(dragIdx<0)return;
      const targetRow=e.target.closest('.kit-grid[data-index]');
      linesWrap.querySelectorAll('.kit-grid.is-drag-over').forEach(el=>el.classList.remove('is-drag-over'));
      if(!targetRow)return;
      e.preventDefault();
      const targetIdx=Number(targetRow.dataset.index);
      if(targetIdx===dragIdx||targetIdx<0||targetIdx>=rows.length)return;
      const [moved]=rows.splice(dragIdx,1);
      rows.splice(targetIdx,0,moved);
      dragIdx=-1;
      persistOrder('manual','asc');
      draw();
    });

    form.onsubmit=async e=>{
      e.preventDefault();
      if(form.inert||picker!==null||!dirty())return;
      try{
        validateRecipe(parent,rows,data.BOM_Recipe);
        if(!review){
          review=true;guide();q('.kit-content').hidden=true;q('.kit-top').inert=true;
          const box=q('.kit-review');box.hidden=false;
          box.innerHTML='<h3>确认配方变更</h3>'+changes(before,rows).map(({kind,row,prev})=>
            `<p><b>${kind} · ${h(label(row.Child_Item_ID))}</b><br>${prev?h(describe(prev))+' → ':''}${h(describe(row))}</p>`).join('');
          q('[data-back]').textContent='返回修改';submit.textContent=rows.length?'保存整套 BOM':'确认清空配方';
          body.scrollTop=0;return;
        }
        form.inert=true;submit.textContent='正在保存…';
        const item=byId.get(parent);
        await store.mutate('saveItem',{item:{...item},syncBom:true,bomBaseline:before,bomLines:rows},'更新整套配方',{optimistic:false});
        if(activePref)saveBomChildPref(parent,rows.length?{...activePref,ids:rows.map(r=>r.Child_Item_ID)}:null);
        if(dlg.contains(form))dlg.close();
        toast(label(parent)+' · 已保存 '+rows.length+' 项子料','success');
      }catch(err){out.textContent=err.message;form.inert=false;submit.textContent='重新保存'}
    };
    draw();
    if(!parent)pick('parent');
    if(removeLine){
      rows=rows.filter(r=>r.Recipe_ID!==focusId);
      draw();
      form.requestSubmit(submit);
    } else if(focusId)q('[data-index="'+rows.findIndex(r=>r.Recipe_ID===focusId)+'"] input')?.focus();
  });
}

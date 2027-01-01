import {pendingReceipts} from '../receiving.js';
import {cleanLotTag,escapeHtml as h} from '../model.js?v=order32a';

// Use the drawer snapshot so progress on screen and the write guards refer to the same data.
export function bindReceiptLinks(form,data,toast){
  const wrap=form.querySelector('#parcel-lines-wrap'), header=form.querySelector('#in-order-select');
  const partner=form.elements.Partner_ID, type=form.elements.Movement_Type;
  const rows=()=>Array.from(wrap.querySelectorAll('.parcel-item-row'));
  const candidates=pendingReceipts(data);
  const byLine=new Map(candidates.map(x=>[x.line.Order_Line_ID,x]));
  const byItem=new Map();
  for(const x of candidates){
    if(!byItem.has(x.line.Item_ID))byItem.set(x.line.Item_ID,[]);
    byItem.get(x.line.Item_ID).push(x);
  }
  const clear=row=>{row.dataset.refOrder='';row.dataset.refLine=''};
  function draw(){
    const all=rows(), sums=new Map();
    for(const row of all){
      const id=row.dataset.refLine;
      if(id)sums.set(id,(sums.get(id)||0)+Number(row.querySelector('.pi-qty').value));
    }
    header.value=all.find(r=>r.dataset.refOrder)?.dataset.refOrder||'';
    form.dataset.inboundOrder=header.value;
    const callout=form.querySelector('.preregister-adhoc span');
    if(callout)callout.textContent=header.value
      ? '已关联单据，请按实际到货数量登记。供应商采购用 101，零采预登记用 102。'
      : type.value==='103_RETURN_IN'?'退回入库不核销采购单。':'无单零采已到货可直接登记 102，未到货可先预登记。';
    for(const row of all){
      const item=row.querySelector('.pi-item').value, ref=row.dataset.refLine;
      const tag=cleanLotTag(row.querySelector('.pi-tag').value);
      let box=row.querySelector('.receipt-links');
      if(!box){box=document.createElement('div');box.className='receipt-links';row.append(box)}
      const choices=(byItem.get(item)||[]).filter(x=>!header.value||x.order.Order_ID===header.value);
      const linked=byLine.get(ref);
      box.hidden=!ref&&(!choices.length||type.value==='103_RETURN_IN');
      if(box.hidden){
        box.innerHTML='';
        if(!ref&&header.value&&item){box.hidden=false;box.dataset.linked='false';box.textContent='此行未关联采购明细，仅增加库存'}
        continue;
      }
      if(ref&&!linked){
        box.innerHTML='<b>采购明细已变化，请刷新核对</b><button type="button" data-unlink>解除关联</button>';
        continue;
      }
      const options=linked?[linked]:choices;
      const content=options.map(x=>{
        const {line,order,received,remaining,supplier}=x;
        const qty=sums.get(line.Order_Line_ID)||0;
        const extra=[order.External_Order_No,line.Order_Line_ID,line.Spec_Variant,line.Planned_Date].filter(Boolean).join(' · ');
        const warning=linked&&qty>remaining?'超出待收 '+(qty-remaining):
          linked&&type.value==='103_RETURN_IN'?'退回入库不能关联采购单':
          linked&&order.Partner_ID&&order.Partner_ID!==partner.value?'来料方不匹配':
          tag&&cleanLotTag(line.Spec_Variant)&&tag!==cleanLotTag(line.Spec_Variant)?'批次与订单规格不同，请核对':'';
        return `<div class="receipt-card">
          <div><strong>${h(order.Order_ID)} · ${h(supplier)}</strong>
          <small>${h(extra)}</small>
          <span>已收 ${received} / ${Number(line.Requested_Qty)} · 待收 ${remaining}${linked?' · 本次合计 '+qty+' · 收后待收 '+Math.max(0,remaining-qty):''}</span>
          ${warning?`<b>${h(warning)}</b>`:''}</div>
          ${linked?'<button type="button" class="sm" data-unlink>解除关联</button>':
          `<button type="button" class="sm" data-link-po="${h(line.Order_Line_ID)}">关联此行</button>`}</div>`;
      }).join('');
      box.dataset.linked=String(!!linked);
      if(linked){
        box.innerHTML='已关联采购明细'+content;
        continue;
      }
      // Keep the signal mounted across quantity edits and unrelated row changes.
      const key=JSON.stringify(choices.map(x=>x.line.Order_Line_ID));
      let list=box.querySelector('.receipt-options');
      if(!list||box.dataset.matches!==key){
        box.dataset.matches=key;
        box.innerHTML=`<span class="receipt-match"><i aria-hidden="true"></i>待收采购明细（${choices.length}）</span> · 不关联仅增加库存`+
          (choices.length>2?'<details><summary>查看匹配订单</summary><div class="receipt-options"></div></details>':'<div class="receipt-options"></div>');
        list=box.querySelector('.receipt-options');
      }
      if(list.dataset.tag!==tag){
        list.dataset.tag=tag;
        list.innerHTML=content;
      }
    }
  }
  wrap.addEventListener('click',e=>{
    const btn=e.target.closest('[data-link-po],[data-unlink]');
    if(!btn)return;
    const row=btn.closest('.parcel-item-row'), x=byLine.get(btn.dataset.linkPo);
    if(!x)clear(row);
    else{
      if(x.order.Partner_ID&&partner.value&&partner.value!==x.order.Partner_ID){
        toast('来料方不同，请先核对或清空已选来料方','error');return;
      }
      row.dataset.refOrder=x.order.Order_ID;
      row.dataset.refLine=x.line.Order_Line_ID;
      if(x.order.Partner_ID)partner.value=x.order.Partner_ID;
      const tag=row.querySelector('.pi-tag');
      if(!tag.value.trim())tag.value=cleanLotTag(x.line.Spec_Variant);
      type.value=x.order.Order_Category==='PO_ADHOC'?'102_FREE_IN':'101_PO_IN';
    }
    draw();
  });
  form.addEventListener('change',e=>{
    if(e.target===type&&type.value==='103_RETURN_IN'){
      const linked=rows().filter(row=>row.dataset.refLine||row.dataset.refOrder);
      if(linked.length){
        linked.forEach(clear);
        toast('已解除采购核销关联并切换为退回入库；本次只增加退回库存，不占用采购待收数量','info');
      }
    }
    if(e.target===type && header.value && type.value!=='103_RETURN_IN'){
      const linked=rows().find(row=>row.dataset.refLine);
      const order=byLine.get(linked?.dataset.refLine)?.order;
      const expected=order?.Order_Category==='PO_ADHOC'?'102_FREE_IN':'101_PO_IN';
      if(order && type.value!==expected){
        type.value=expected;
        toast('移动类型与已关联订单不一致。若需独立入库，请先解除关联。','info');
      }
    }
    if(e.target===header){
      if(!header.value)rows().forEach(clear);
      else type.value=byLine.get(rows()[0]?.dataset.refLine)?.order.Order_Category==='PO_ADHOC'?'102_FREE_IN':'101_PO_IN';
    }
    if(e.target.matches('.pi-item')){
      const row=e.target.closest('.parcel-item-row');
      const changed=row.dataset.currentItem&&row.dataset.currentItem!==e.target.value;
      row.dataset.currentItem=e.target.value;
      const tag=row.querySelector('.pi-tag');
      const cleared=changed&&tag.value;
      if(cleared)tag.value='';
      if(row.dataset.refLine&&byLine.get(row.dataset.refLine)?.line.Item_ID!==e.target.value){
        clear(row);
        toast('物料已变更，已解除该行采购关联，请核对批次和来料方','info');
      }else if(cleared)toast('已清空上一物料的批次，请核对新批次','info');
    }
    if(e.target.matches('.pi-item,#in-order-select,#in-partner-id,[name=Movement_Type]'))draw();
  });
  form.addEventListener('input',e=>{if(e.target.matches('.pi-qty,.pi-tag'))draw()});
  form._refreshReceiptLinks = draw;
  new MutationObserver(draw).observe(wrap,{childList:true});
  // The existing “按订单填入可执行量” button updates quantities programmatically.
  form.addEventListener('click',e=>{if(e.target.closest('[data-fill-remaining]'))draw()});
  if(byLine.get(rows()[0]?.dataset.refLine)?.order.Order_Category==='PO_ADHOC')type.value='102_FREE_IN';
  draw();
}

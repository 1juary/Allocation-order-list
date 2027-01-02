import {stockLabel} from './stockDimensions.js?v=reserve56';
import {checkScrapRoute} from './warehouse.js?v=scrap52';
import {materialLine} from './components/materialLine.js?v=drawer62';
import {loanFields,resolveLoan,loans} from './loans.js?v=reserve56';
import {cleanLotTag,escapeHtml,parseNum} from './model.js?v=reserve56';
import {availableLots,resolveDeductLotTag,validateBatchDeductions} from './search.js?v=reserve56';
import {holderStock} from './shipping.js?v=reserve56';
import {renderHandoverSheet} from './components/handoverNote.js?v=batch37';
import {printSheet} from './components/deliveryNoteModal.js?v=reserve56';
import {syncStockLotSelect} from './stockLots.js?v=reserve56';

export function transferItems(form,p){
  const rows=[];
  for(const row of form.querySelectorAll('.tr-extra-row:not([hidden])')){
    const idx=rows.length;
    const source=idx===0?(p.Loan_Source_Ledger_ID||p.source_0):p['source_'+idx];
    if(row.classList.contains('tr-primary-row')){
      rows.push({
        Loan_Source_Ledger_ID:source,
        Item_ID:p.Item_ID, Lot_Spec_Tag:p.Lot_Spec_Tag||'', Qty:Number(p.Qty),
        Ref_Order_ID:p.Ref_Order_ID||'', Ref_Order_Line_ID:p.Ref_Order_Line_ID||'',
        _isPrimary:true
      });
      continue;
    }
    const sel=row.querySelector('select[data-lookup]');
    const opt=sel?.selectedOptions?.[0];
    const lotSel=row.querySelector('.tr-lot');
    rows.push({
      Loan_Source_Ledger_ID:source,
      Item_ID:opt?.dataset.itemId||opt?.value||'',
      Qty:Number(row.querySelector('input[type="number"]').value),
      Lot_Spec_Tag:lotSel?.selectedOptions?.[0]?.dataset.tag ?? '',
      Ref_Order_ID:row.dataset.refOrder||opt?.dataset.orderId||'',
      Ref_Order_Line_ID:row.dataset.refLine||(opt?.dataset.orderId?opt.value:''),
      _rowEl:row
    });
  }
  return rows;
}

export function checkTransfer(data,p,items){
  checkScrapRoute(data,p,items);
  if(!Array.isArray(items)||!items.length)throw Error('请至少保留或添加一项调拨物料');
  if(!p.From_Location||!p.To_Location||p.From_Location===p.To_Location)throw Error('请选择不同的调出和调入仓位');
  if([p.From_Location,p.To_Location].includes('个人借用仓')&&!p.Holder_Person?.trim())throw Error('请指定实际保管人');
  if(p.To_Location==='个人借用仓'&&'Loan_Type' in p)loanFields(p);
  const used=new Set(),allocated=new Map();
  const bySource=p.From_Location==='个人借用仓'?new Map(loans(data).map(r=>[r.Ledger_ID,r])):null;
  const expectedOrder=p.Ref_Order_ID||items[0]?.Ref_Order_ID||'';
  for(const [i,r] of items.entries()){
    if(!r.Item_ID||!Number.isSafeInteger(r.Qty)||r.Qty<=0)throw Error('请核对第 '+(i+1)+' 行物料及数量');
    if(p.From_Location==='个人借用仓'&&('Loan_Source_Ledger_ID' in p||r.Loan_Source_Ledger_ID)){
      const id=r.Loan_Source_Ledger_ID;
      if(!id)throw Error('请选择原借出流水');
      allocated.set(id,(allocated.get(id)||0)+r.Qty);
      resolveLoan([bySource.get(id)].filter(Boolean),{...p,...r,Qty:allocated.get(id)});
    }
    if((r.Ref_Order_ID||'')!==expectedOrder)throw Error('一次只能调拨同一领用单的明细');
    if(r.Ref_Order_ID){
      const line=data.Order_Line.find(l=>l.Order_Line_ID===r.Ref_Order_Line_ID);
      const pending=line?Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0):0;
      if(!line||line.Order_ID!==r.Ref_Order_ID||line.Item_ID!==r.Item_ID||used.has(line.Order_Line_ID)||
         ['Done','Cancelled'].includes(line.Line_Status)){
        throw Error('第 '+(i+1)+' 行领用明细不符、重复或已完结');
      }
      if(r.Qty>pending){
        const itName=data.Item_Master.find(x=>x.Item_ID===r.Item_ID)?.Item_Name||r.Item_ID;
        throw Error(`第 ${i+1} 行「${itName}」调拨数量 (${r.Qty}) 超过订单待调拨余量 (${pending})`);
      }
      used.add(line.Order_Line_ID);
    }
  }
  const source=p.From_Location==='个人借用仓'?holderStock(data,p.Holder_Person):data;
  const check=validateBatchDeductions(source,items,p.From_Location);
  if(!check.ok)throw Error('第 '+(check.index+1)+' 行：'+check.message);
}

export function openInternalOrderLines(data,orderId){
  if(!orderId)return [];
  return (data.Order_Line||[]).filter(l=>{
    if(l.Order_ID!==orderId||['Done','Cancelled'].includes(l.Line_Status))return false;
    return parseNum(l.Requested_Qty)-parseNum(l.Fulfilled_Qty)>0;
  }).map(l=>{
    const req=parseNum(l.Requested_Qty);
    const ful=parseNum(l.Fulfilled_Qty);
    const rem=Math.max(1,req-ful);
    return {
      line:l,
      Item_ID:l.Item_ID,
      Lot_Spec_Tag:'',
      Qty:rem,
      Max_Qty:rem,
      Requested_Qty:req,
      Fulfilled_Qty:ful,
      Ref_Order_ID:orderId,
      Ref_Order_Line_ID:l.Order_Line_ID
    };
  });
}

export function bindTransfer(form,store,toast,open){
  const q=s=>form.querySelector(s),type=q('#tr-type'),orderSel=q('#tr-order-select'),list=q('.tr-extra');
  const primaryRow=q('.tr-primary-row'),removePrimaryBtn=q('#tr-remove-primary');
  const add=q('#tr-add'),loadRestBtn=q('#tr-load-rest'),from=form.elements.From_Location,holder=form.elements.Holder_Person;
  const material=q('#tr-item-id'),firstTag=q('#tr-tag'),firstQty=q('#tr-qty');
  const refOrderIn=q('#tr-ref-order'),refLineIn=q('#tr-ref-line');
  const capBadge=q('#tr-qty-cap'),qtyNote=q('#tr-qty-note'),qtyLabel=q('#tr-qty-label');
  const print=q('#tr-print'),data=store.state.data;
  const itemsById=new Map((data.Item_Master||[]).map(i=>[i.Item_ID,i]));

  const extras=()=>list.querySelectorAll(".tr-extra-row:not(.tr-primary-row)");
  function syncConvertTargets(){
    const targetSel=q('#tr-conv-target');
    if(!targetSel)return;
    const itemId=material?.value||'';
    const prev=targetSel.value;
    const variants=(data.Item_Variant||[]).filter(v=>v.Item_ID===itemId&&v.Enabled===true);
    targetSel.innerHTML='<option value="">无配置（标准）</option>'+variants.map(v=>
      `<option value="${escapeHtml(v.Variant_ID)}">${escapeHtml([v.Name,v.Parameter].filter(Boolean).join(' '))}</option>`
    ).join('');
    if([...targetSel.options].some(o=>o.value===prev))targetSel.value=prev;
  }
  function syncPrimaryLot(preferred=''){
    if(!firstTag||primaryRow?.hidden)return;
    const adjusting=type.value==='401_ADJUST';
    const converting=type.value==='403_CONFIG_CONVERT';
    const location=adjusting?form.elements.Location_Holder?.value:converting?form.elements.Convert_Location?.value:from.value;
    if(!location){firstTag.innerHTML='<option value="__CHOOSE_LOC__">请先选择仓位</option>';return}
    const src=location==='个人借用仓'?holderStock(data,holder.value):data;
    syncStockLotSelect(firstTag,src,material.value,location,preferred||firstTag.value||'',{allowBlank:adjusting});
    if(converting)syncConvertTargets();
  }
  q('#tr-conv-loc')?.addEventListener('change',()=>syncPrimaryLot(''));
  function setPrimaryVisible(visible){
    if(!primaryRow)return;
    primaryRow.hidden=!visible;
    for(const el of [material,firstTag,firstQty]){
      if(!el)continue;
      el.disabled=!visible;
    }
    if(material)material.required=visible;
    if(firstQty)firstQty.required=visible;
    if(!visible){
      if(refLineIn)refLineIn.value='';
      if(!orderSel?.value && refOrderIn)refOrderIn.value='';
    }
  }

  function activeOrderLines(){
    return openInternalOrderLines(store.state.data,refOrderIn?.value||orderSel?.value||'');
  }
  function takenLineIds(){
    const set=new Set();
    if((!primaryRow||!primaryRow.hidden)&&refLineIn?.value)set.add(refLineIn.value);
    for(const row of extras()){
      const id=row.dataset.refLine||row.querySelector('[data-lookup="line"]')?.value||'';
      if(id)set.add(id);
    }
    return set;
  }
  function syncFirstRowCap(entry=null){
    const lineEntry=entry||((!primaryRow||!primaryRow.hidden)&&refLineIn?.value?activeOrderLines().find(x=>x.Ref_Order_Line_ID===refLineIn.value):null);
    if(lineEntry){
      firstQty.max=String(lineEntry.Max_Qty);
      firstQty.dataset.orderMax=String(lineEntry.Max_Qty);
      firstQty.title=`待调拨上限 ${lineEntry.Max_Qty}（需求 ${lineEntry.Requested_Qty}${lineEntry.Fulfilled_Qty?` · 已调 ${lineEntry.Fulfilled_Qty}`:''}）`;
      if(capBadge){
        capBadge.hidden=false;
        capBadge.textContent=`上限 ${lineEntry.Max_Qty}`;
        capBadge.title=firstQty.title;
      }
      if(qtyNote)qtyNote.hidden=true;
    }else{
      firstQty.removeAttribute('data-order-max');
      firstQty.removeAttribute('title');
      if(from.value!=='个人借用仓')firstQty.removeAttribute('max');
      if(capBadge){capBadge.hidden=true;capBadge.textContent='';}
      if(qtyNote)qtyNote.hidden=type.value!=='401_ADJUST';
    }
  }
  function tools(){
    const isMove=type.value==='202_INTERNAL_MOVE';
    if(!isMove && primaryRow?.hidden)setPrimaryVisible(true);
    const linkedOrder=Boolean(refOrderIn?.value||orderSel?.value);
    const allLines=linkedOrder?activeOrderLines():[];
    const taken=takenLineIds();
    const remainingLines=allLines.filter(x=>!taken.has(x.Ref_Order_Line_ID));
    q('#tr-more').hidden=print.hidden=!isMove;
    q('[data-pick-many]').hidden=linkedOrder||!isMove;
    const kit=q('#tr-more .aux-kit-bar');
    if(kit)kit.hidden=linkedOrder||!isMove;
    if(qtyLabel)qtyLabel.innerHTML=(isMove?'数量':'变动数量')+' <span class="req-star" aria-hidden="true">*</span>';
    if(qtyNote)qtyNote.hidden=type.value!=='401_ADJUST';
    if(removePrimaryBtn)removePrimaryBtn.hidden=!isMove;
    if(linkedOrder){
      add.textContent=remainingLines.length?`＋ 添加同单明细 (${remainingLines.length})`:'同单明细已全部载入';
      add.disabled=!remainingLines.length;
    }else{
      add.textContent='＋ 添加物料';
      add.disabled=false;
    }
    if(loadRestBtn){
      loadRestBtn.hidden=!linkedOrder||!remainingLines.length;
      if(remainingLines.length)loadRestBtn.textContent=`载入同单其余 ${remainingLines.length} 项待调拨明细`;
    }
    if(material && !primaryRow?.hidden){
      for(const opt of material.options){
        if(!opt.value)continue;
        opt.disabled=Boolean(linkedOrder&&refLineIn?.value&&opt.value!==material.value);
      }
      material.title=material.selectedOptions?.[0]?.textContent||'';
    }
  }
  function lots(row,keep=false){
    const sel=row.querySelector('select[data-lookup]');
    const choice=sel?.selectedOptions?.[0],lot=row.querySelector('.tr-lot');
    const itemId=choice?.dataset.itemId||choice?.value||'';
    const src=from.value==='个人借用仓'?holderStock(store.state.data,holder.value):store.state.data;
    const stock=from.value&&itemId?availableLots(src,itemId,from.value):[];
    const pref=cleanLotTag((keep?lot.selectedOptions[0]?.dataset.tag:undefined)??choice?.dataset.tag??row.dataset.prefTag??'');
    lot.replaceChildren(new Option(!from.value?'请先选调出仓':!itemId?'请先选物料':stock.length?'请选择批次':'当前无可用库存',''));
    for(const [i,l] of stock.entries()){
      const opt=new Option(stockLabel(data,l.tag)+' · 可用 '+l.qty+' '+l.unit,String(i+1));
      opt.dataset.tag=l.tag;lot.add(opt);
      if(l.tag===pref||(!pref&&l.tag==='')||stock.length===1)lot.selectedIndex=i+1;
    }
  }
  function appendExtraRow(pref=null){
    const linkedOrderId=refOrderIn?.value||orderSel?.value||'';
    const row=document.createElement('div');
    row.className='tr-extra-row';
    let sel;
    if(linkedOrderId){
      const taken=takenLineIds();
      const candidates=activeOrderLines().filter(x=>x.Ref_Order_Line_ID===pref?.Ref_Order_Line_ID||!taken.has(x.Ref_Order_Line_ID));
      if(!candidates.length){
        toast('该领用单没有其他待调拨明细','info');
        return null;
      }
      sel=document.createElement('select');
      sel.dataset.lookup='line';
      sel.required=true;
      sel.add(new Option('请选择同单待调拨明细',''));
      for(const c of candidates){
        const it=itemsById.get(c.Item_ID);
        const opt=new Option(`${c.Item_ID} · ${it?.Item_Name||c.Item_ID} · 待调 ${c.Max_Qty}`,c.Ref_Order_Line_ID);
        opt.dataset.orderId=c.Ref_Order_ID;
        opt.dataset.itemId=c.Item_ID;
        opt.dataset.tag=c.Lot_Spec_Tag||'';
        opt.dataset.max=String(c.Max_Qty);
        opt.dataset.req=String(c.Requested_Qty);
        opt.dataset.ful=String(c.Fulfilled_Qty);
        if(pref?.Ref_Order_Line_ID===c.Ref_Order_Line_ID)opt.selected=true;
        sel.add(opt);
      }
      if(pref?.Ref_Order_Line_ID){
        row.dataset.refOrder=linkedOrderId;
        row.dataset.refLine=pref.Ref_Order_Line_ID;
      }
    }else{
      sel=material.cloneNode(true);
      sel.removeAttribute('id');sel.removeAttribute('name');
      for(const o of sel.options)o.disabled=false;
      sel.disabled=false;sel.required=true;sel.value=pref?.Item_ID||'';
      sel.classList.add('tr-item');
    }
    if(pref?.Lot_Spec_Tag)row.dataset.prefTag=pref.Lot_Spec_Tag;
    const initMax=pref?.Max_Qty||sel.selectedOptions?.[0]?.dataset.max||'';
    const initVal=pref?.Qty??initMax??'';
    const capText=initMax?`上限 ${initMax}`:'';
    row.dataset.materialLine='';
    row.dataset.movable='';
    row.innerHTML=materialLine({
      item:'<span data-item-slot></span>',
      lot:'<select class="tr-lot" aria-label="批次" required></select>',
      quantity:`<input aria-label="数量" type="number" min="1" step="1" ${initMax?`max="${escapeHtml(String(initMax))}" data-order-max="${escapeHtml(String(initMax))}"`:''} ${initVal!==''?`value="${escapeHtml(String(initVal))}"`:''} required placeholder="数量">`,
      remove:'<button type="button" class="line-remove" title="移除此行" data-remove-tr-row>移除</button>',
      limits:`<small class="mono tr-row-cap" ${capText?'':'hidden'}>${escapeHtml(capText)}</small>`
    });
    sel.setAttribute('aria-label',linkedOrderId?'同单明细':'目标物料');
    sel.classList.toggle('is-placeholder',!sel.value);
    sel.title=sel.selectedOptions?.[0]?.textContent||'';
    row.querySelector('[data-item-slot]').replaceWith(sel);
    const qtyInput=row.querySelector('input[type="number"]');
    const rowCapEl=row.querySelector('.tr-row-cap');
    sel.onchange=()=>{
      sel.classList.toggle('is-placeholder',!sel.value);
      sel.title=sel.selectedOptions?.[0]?.textContent||'';
      const opt=sel.selectedOptions?.[0];
      if(linkedOrderId&&opt?.value){
        row.dataset.refOrder=opt.dataset.orderId||linkedOrderId;
        row.dataset.refLine=opt.value;
        const max=opt.dataset.max||'';
        if(max){
          qtyInput.max=max;
          qtyInput.dataset.orderMax=max;
          if(!qtyInput.value||Number(qtyInput.value)>Number(max))qtyInput.value=max;
          if(rowCapEl){rowCapEl.hidden=false;rowCapEl.textContent=`上限 ${max}`;}
        }
      }else{
        delete row.dataset.refOrder;
        delete row.dataset.refLine;
        qtyInput.removeAttribute('data-order-max');
        if(from.value!=='个人借用仓')qtyInput.removeAttribute('max');
        if(rowCapEl){rowCapEl.hidden=true;rowCapEl.textContent='';}
      }
      lots(row);
      tools();
    };
    row.querySelector('[data-remove-tr-row]').onclick=()=>{
      row.remove();
      tools();
      form.dispatchEvent(new Event('change',{bubbles:true}));
    };
    list.append(row);
    lots(row);
    tools();
    form._syncStockPills?.();
    return row;
  }

  // Clicking 移除 on the primary block hides that target-material block cleanly in place
  if(removePrimaryBtn){
    removePrimaryBtn.onclick=()=>{
      setPrimaryVisible(false);
      if(material){
        for(const o of material.options)o.disabled=false;
        material.value='';
        material.classList.add('is-placeholder');
      }
      if(firstTag)syncPrimaryLot('');
      if(firstQty)firstQty.value='';
      syncFirstRowCap(null);
      tools();
      form.dispatchEvent(new Event('change',{bubbles:true}));
    };
  }

  form._transferKit=(entries)=>{
    if(type.value!=='202_INTERNAL_MOVE'||orderSel.value||refOrderIn.value)return;
    if(!entries.length){
      form._populateTransferOrder('');
    }else{
      for(const [id,qty] of entries){
        if(primaryRow.hidden||!material.value){
          setPrimaryVisible(true);
          material.value=id;
          material.dispatchEvent(new Event('change',{bubbles:true}));
          firstQty.value=qty;
        }else appendExtraRow({Item_ID:id,Qty:qty});
      }
    }
    tools();
    form.dispatchEvent(new Event('change',{bubbles:true}));
  };
  add.onclick=()=>{
    const linkedOrderId=refOrderIn?.value||orderSel?.value||'';
    if(primaryRow?.hidden && !extras().length && !linkedOrderId){
      setPrimaryVisible(true);
      tools();
      material?.focus();
      form.dispatchEvent(new Event('change',{bubbles:true}));
      return;
    }
    appendExtraRow();
  };
  if(loadRestBtn){
    loadRestBtn.onclick=()=>{
      const taken=takenLineIds();
      for(const entry of activeOrderLines()){
        if(!taken.has(entry.Ref_Order_Line_ID))appendExtraRow(entry);
      }
      form.dispatchEvent(new Event('change',{bubbles:true}));
    };
  }

  // Hydrate initial extra rows when opened with a multi-line internal order
  if(form.dataset.extraTransfer){
    try{
      const initialExtras=JSON.parse(form.dataset.extraTransfer);
      if(Array.isArray(initialExtras)){
        for(const r of initialExtras)appendExtraRow(r);
      }
    }catch{}
    delete form.dataset.extraTransfer;
  }
  syncFirstRowCap();
  tools();

  // Used only when restoring an unsubmitted browser draft. Rebuild extra
  // rows through the same factory so lookup, stock, caps and handlers remain
  // identical to a manually entered transfer.
  form._restoreTransferExtras=(records=[])=>{
    for(const row of [...extras()])row.remove();
    let restored=0;
    for(const rec of records){
      let row=null;
      if(rec.Ref_Order_Line_ID){
        const linkedOrderId=refOrderIn?.value||orderSel?.value||'';
        if(!linkedOrderId||!activeOrderLines().some(x=>x.Ref_Order_Line_ID===rec.Ref_Order_Line_ID))continue;
        row=appendExtraRow({Ref_Order_Line_ID:rec.Ref_Order_Line_ID,Item_ID:rec.Item_ID,Lot_Spec_Tag:rec.Lot_Spec_Tag,Qty:rec.Qty});
      }else row=appendExtraRow({Item_ID:rec.Item_ID,Lot_Spec_Tag:rec.Lot_Spec_Tag,Qty:rec.Qty});
      if(!row)continue;
      const itemSel=row.querySelector('.tr-item');
      if(itemSel&&!rec.Ref_Order_Line_ID&&rec.Item_ID){
        itemSel.value=rec.Item_ID;
        itemSel.classList.remove('is-placeholder');
        itemSel.dispatchEvent(new Event('change',{bubbles:true}));
      }
      const qty=row.querySelector('input[type="number"]');
      if(qty)qty.value=rec.Qty??'';
      const lot=row.querySelector('.tr-lot');
      const match=[...lot.options].find(option=>option.dataset.tag===String(rec.Lot_Spec_Tag||''));
      if(match)lot.value=match.value;
      restored++;
    }
    tools();
    form._syncStockPills?.();
    return restored;
  };

  // Expose helper on form so order select change in app.js can populate all open lines cleanly
  form._populateTransferOrder=(orderId)=>{
    list.replaceChildren(primaryRow);
    setPrimaryVisible(true);
    if(!orderId){
      if(refOrderIn)refOrderIn.value='';
      if(refLineIn)refLineIn.value='';
      if(material){
        for(const o of material.options)o.disabled=false;
        material.value='';
        material.classList.add('is-placeholder');
      }
      if(firstTag)syncPrimaryLot('');
      firstQty.value='';
      syncFirstRowCap(null);
      tools();
      return;
    }
    const entries=openInternalOrderLines(store.state.data,orderId);
    if(!entries.length)return;
    const [first,...rest]=entries;
    if(refOrderIn)refOrderIn.value=orderId;
    if(refLineIn)refLineIn.value=first.Ref_Order_Line_ID;
    if(material){
      for(const o of material.options)o.disabled=Boolean(o.value&&o.value!==first.Item_ID);
      material.value=first.Item_ID;
      material.classList.remove('is-placeholder');
    }
    if(firstTag)syncPrimaryLot(first.Lot_Spec_Tag||'');
    firstQty.value=String(first.Qty);
    syncFirstRowCap(first);
    for(const r of rest)appendExtraRow(r);
    tools();
  };

  type.addEventListener('change',e=>{
    if(extras().length){
      type.value='202_INTERNAL_MOVE';e.stopImmediatePropagation();toast('切换盘点前请先移除追加明细或解除领用单关联','info');
    }
    syncPrimaryLot(firstTag?.value||'');
  },true);
  form.addEventListener('change',e=>{
    if([orderSel,type].includes(e.target))tools();
    if([type,form.elements.Location_Holder,from,material,q('[data-return-holder] select')].includes(e.target))syncPrimaryLot(firstTag?.value||'');
    if([from,material,q('[data-return-holder] select')].includes(e.target)||
       (primaryRow?.hidden&&(e.target===form||e.target.matches('.tr-extra select.tr-item'))))
      for(const row of extras())lots(row,true);
  });
  syncPrimaryLot(firstTag?.value||'');

  print.onclick=()=>{
    if(!form.reportValidity())return;
    const p=Object.fromEntries(new FormData(form)),items=transferItems(form,p);
    try{checkTransfer(store.state.data,p,items)}catch(e){return toast(e.message,'error')}
    const rows=items.map(r=>{
      const it=data.Item_Master.find(i=>i.Item_ID===r.Item_ID);
      return {target:p.To_Location,from:p.From_Location,dri:p.Holder_Person,operator:p.Operator_Person,
        project:it?.Project_Code,purpose:[p.Notes||'内部调拨',p.Loan_Purpose,p.Expected_Return_Date?'预计归还 '+p.Expected_Return_Date:p.Loan_Type==='LONG_TERM'?'长期保管':''].filter(Boolean).join(' · '),date:p.Txn_Date,orderId:r.Ref_Order_ID||'—',
        name:it?.Item_Name,part:[r.Item_ID,it?.Drawing_Number].filter(Boolean).join(' · '),spec:stockLabel(data,r.Lot_Spec_Tag),
        qty:r.Qty,unit:it?.Unit||'pcs'};
    });
    open('调拨','调拨单预览 · 打印不扣库存',`<div id="dispatch-editor"><div class="dn-toolbar">
      <button type="button" class="primary" data-print>打印 / PDF</button></div>
      <div class="dn-stage">${renderHandoverSheet(rows,p.Txn_Date)}</div></div>`,body=>{
        body.querySelector('[data-print]').onclick=()=>printSheet(body.querySelector('.dn-stage'));
      });
  };
}

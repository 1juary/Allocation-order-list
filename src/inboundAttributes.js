import {escapeHtml as h} from './model.js?v=reserve56';

const enabled=value=>value!==false&&String(value).toLowerCase()!=='false';

export function inboundPolicy(data,itemId){
  const p=(data.Item_Lot_Policy||[]).find(r=>r.Item_ID===itemId);
  const open=!p||enabled(p.Enabled);
  return {open,Variant:open&&(!p||enabled(p.Variant_Enabled)),Source:open&&(!p||enabled(p.Source_Enabled)),Lot:open&&(!p||enabled(p.Lot_Enabled)),Note:open&&(!p||enabled(p.Note_Enabled))};
}

export function renderInboundAttributes(data,row={}){
  const id=row.Item_ID||'';
  if(!id)return '';
  const policy=inboundPolicy(data,id);
  if(!policy.open)return '';
  const variants=(data.Item_Variant||[]).filter(r=>r.Item_ID===id&&enabled(r.Enabled));
  const sources=(data.Item_Approved_Source||[]).filter(r=>r.Item_ID===id&&enabled(r.Enabled)&&r.Approval==='APPROVED');
  const lots=(data.Lot_Master||[]).filter(r=>r.Item_ID===id&&r.Vendor_Lot&&(!r.Source_ID||sources.some(s=>s.Source_ID===r.Source_ID)));
  const sourceLabel=s=>{
    const partner=(data.Partner_Master||[]).find(p=>p.Partner_ID===s.Partner_ID);
    const supplier=String(partner?.Partner_Name||'').trim()||(s.Partner_ID?`未知供应商（${s.Partner_ID}）`:'未命名供应商');
    const maker=String(s.Manufacturer||'').trim(),part=String(s.Vendor_Part||'').trim();
    return [supplier,maker&&maker!==supplier?maker:'',part].filter(Boolean).join(' · ');
  };
  const fields=[];
  if(policy.Variant){
    const names=[...new Set(variants.map(v=>String(v.Name||'').trim()).filter(Boolean))],singleField=names.length===1;
    const title=singleField?names[0]:'配置（微变体）';
    const optionLabel=v=>singleField?(v.Parameter||v.Name):[v.Name,v.Parameter].filter(Boolean).join(' · ');
    fields.push(`<label class="field ia-field"><span>${h(title)}</span><select class="ia-variant"><option value="">无配置（空）</option>${variants.map(v=>`<option value="${h(v.Variant_ID)}" ${row.Variant_ID===v.Variant_ID?'selected':''}>${h(optionLabel(v))}</option>`).join('')}</select></label>`);
  }
  if(policy.Source)fields.push(`<label class="field ia-field"><span>来源（供应商）</span><select class="ia-source"><option value="">不指定</option>${sources.map(s=>`<option value="${h(s.Source_ID)}" ${row.Source_ID===s.Source_ID?'selected':''}>${h(sourceLabel(s))}</option>`).join('')}</select></label>`);
  if(policy.Lot)fields.push(`<label class="field ia-field"><span>供应商批次（选填）</span><select class="ia-lot"><option value="">不指定批次</option>${lots.map(l=>`<option value="${h(l.Lot_ID)}" ${row.Lot_ID===l.Lot_ID?'selected':''}>${h([l.Vendor_Lot,l.Source_ID&&sourceLabel(sources.find(s=>s.Source_ID===l.Source_ID)),l.Vendor_Date?((l.Vendor_Date_Type==='DELIVERY'?'送货 ':'生产 ')+l.Vendor_Date):''].filter(Boolean).join(' · '))}</option>`).join('')}<option value="__new" ${row.Vendor_Lot?'selected':''}>＋ 登记新的供应商批次</option></select></label>`);
  const newLot=policy.Lot?`<div class="ia-new-lot" ${row.Vendor_Lot?'':'hidden'}><label class="field ia-field"><span>新供应商批号（来自送货单或包装）</span><input class="ia-vendor-lot" maxlength="160" value="${h(row.Vendor_Lot||'')}" placeholder="供应商生产批号或送货批号"></label><label class="field ia-field"><span>供应商日期类型</span><select class="ia-date-type"><option value="">不填写日期</option><option value="PRODUCTION" ${row.Vendor_Date_Type==='PRODUCTION'?'selected':''}>生产日期</option><option value="DELIVERY" ${row.Vendor_Date_Type==='DELIVERY'?'selected':''}>送货日期</option></select></label><label class="field ia-field"><span>供应商日期（非入库日期）</span><input type="date" class="ia-vendor-date" value="${h(row.Vendor_Date||'')}"></label></div>`:'';
  return `${fields.join('')}${newLot}${policy.Note?'':''}`;
}

export function syncInboundAttributes(row,data,reset=false){
  const box=row?.querySelector('.inbound-attrs');
  if(!box)return;
  const id=row.querySelector('.pi-item')?.value||'';
  const tag=row.querySelector('.pi-tag');
  if(tag&&id){const policy=inboundPolicy(data,id);tag.hidden=!policy.open||!policy.Note;tag.placeholder='入库备注（自由文本，选填）'}
  const vals=reset?{}:{Variant_ID:box.querySelector('.ia-variant')?.value||'',Source_ID:box.querySelector('.ia-source')?.value||'',Lot_ID:box.querySelector('.ia-lot')?.value&&box.querySelector('.ia-lot').value!=='__new'?box.querySelector('.ia-lot').value:'',Vendor_Lot:box.querySelector('.ia-vendor-lot')?.value||'',Vendor_Date_Type:box.querySelector('.ia-date-type')?.value||'',Vendor_Date:box.querySelector('.ia-vendor-date')?.value||''};
  box.innerHTML=renderInboundAttributes(data,{Item_ID:id,...vals});
  box.hidden=!box.innerHTML;
}

export function bindInboundAttributes(form,data){
  const change=e=>{
    const row=e.target.closest('.parcel-item-row');if(!row)return;
    if(e.target.classList.contains('pi-item')){syncInboundAttributes(row,data,true);return}
    if(e.target.classList.contains('ia-lot')){
      const wrap=row.querySelector('.ia-new-lot'),isNew=e.target.value==='__new';
      if(wrap){wrap.hidden=!isNew;if(isNew)wrap.querySelector('.ia-vendor-lot')?.focus()}
      const selected=(data.Lot_Master||[]).find(l=>l.Lot_ID===e.target.value),source=row.querySelector('.ia-source');
      if(selected?.Source_ID&&source&&Array.from(source.options).some(o=>o.value===selected.Source_ID))source.value=selected.Source_ID;
    }
  };
  form.addEventListener('change',change);
  form.querySelectorAll('.parcel-item-row').forEach(row=>syncInboundAttributes(row,data,false));
}

export function readInboundAttributes(row){
  const box=row.querySelector('.inbound-attrs');
  if(!box||box.hidden)return {Structured_Receipt:true,Receipt_Note:String(row.querySelector('.pi-tag')?.value||'').trim(),Variant_ID:'',Source_ID:'',Lot_ID:'',Vendor_Lot:'',Vendor_Date_Type:'',Vendor_Date:''};
  const lotValue=box.querySelector('.ia-lot')?.value||'',isNew=lotValue==='__new';
  return {Structured_Receipt:true,Receipt_Note:row.querySelector('.pi-tag')?.hidden?'':String(row.querySelector('.pi-tag')?.value||'').trim(),
    Variant_ID:box.querySelector('.ia-variant')?.value||'',Source_ID:box.querySelector('.ia-source')?.value||'',
    Lot_ID:isNew?'':lotValue,Vendor_Lot:isNew?String(box.querySelector('.ia-vendor-lot')?.value||'').trim():'',
    Vendor_Date_Type:isNew?String(box.querySelector('.ia-date-type')?.value||''):'',Vendor_Date:isNew?String(box.querySelector('.ia-vendor-date')?.value||''):''};
}

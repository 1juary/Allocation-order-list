import {stockLabel} from './stockDimensions.js?v=reserve56';
import {cleanLotTag,escapeHtml} from './model.js?v=reserve56';

export function bindDestination(form,data,enabled){
  const q=s=>form.querySelector(s), box=q('#ship-to'), order=q('#out-order-select');
  const partner=q('#out-partner-id'), contacts=q('[data-contacts]'), warning=q('[data-different]');
  const summary=q('[data-receiver-summary]');
  const receiverGroup=box.closest('.out-receiver-group'), receiverToggle=q('.receiver-edit-toggle');
  const {Ship_To_Company:company,Ship_To_Name:name,Ship_To_Phone:phone,Shipping_Address_Snapshot:address}=form.elements;
  const companyName=id=>data.Partner_Master.find(p=>p.Partner_ID===id)?.Partner_Name||'';
  const values=c=>[c?.Contact_Name,c?.Phone,c?.Shipping_Address].map(v=>String(v??''));
  let contract,original;
  function syncContractHint(){
    const el=q('[data-contract]');if(!el)return;
    if(contract){
      const cross=partner.value!==contract.Partner_ID,editing=receiverGroup?.classList.contains('is-editing-recipient');
      receiverGroup?.classList.toggle('has-cross-receiver',cross);
      el.hidden=!cross&&!editing;
      el.textContent=cross?`下单单位：${companyName(contract.Partner_ID)} · 跨公司代收`:`下单单位：${companyName(contract.Partner_ID)}`;
    }else{
      receiverGroup?.classList.remove('has-cross-receiver');el.hidden=true;
      el.textContent='';
    }
  }
  function warn(){
    if(!contract){warning.hidden=true;return}
    warning.hidden=partner.value===contract.Partner_ID&&contacts.value===(contract.Contact_ID||'');
    warning.querySelector('span').textContent=`实际收货资料与订单不一致。下单单位：${original[0]}，本次实际收货：${company.value||'未选择'}。将按本次选择登记收货快照。`;
  }
  function renderSummary(c,companyOverride=''){
    const unit=String(companyOverride||companyName(c?.Partner_ID)||company.value||'').trim();
    const person=String(c?.Contact_Name||name.value||'').trim()||'待选择';
    const tel=String(c?.Phone||phone.value||'').trim()||'待选择';
    const addr=String(c?.Shipping_Address||address.value||'').trim()||'待选择';
    const cross=receiverGroup?.classList.contains('has-cross-receiver')?'<span class="receiver-cross-badge">跨公司代收</span>':'';
    const copy=tel!=='待选择'?`<button type="button" class="receiver-copy-btn" data-receiver-copy aria-label="复制联系电话" title="复制联系电话"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>`:'';
    const empty=!unit&&[person,tel,addr].every(x=>x==='待选择');
    summary.classList.toggle('is-empty',empty);
    if(empty){summary.textContent='尚未选择收货人';return}
    summary.innerHTML=`${cross}<div class="receiver-summary-line"><strong>${escapeHtml(unit||'待选择')}</strong><span>·</span><b>${escapeHtml(person)}</b><span>·</span><span class="mono">${escapeHtml(tel)}</span>${copy}</div><div class="receiver-summary-address">${escapeHtml(addr)}</div>`;
    summary.querySelector('[data-receiver-copy]')?.addEventListener('click',async e=>{
      try{await navigator.clipboard.writeText(tel);e.currentTarget.innerHTML='<span aria-hidden="true">✓</span>';setTimeout(()=>renderSummary(c,companyOverride),1200)}catch(_){}
    });
  }
  function fill(c,companyOverride=''){
    values(c).forEach((v,i)=>[name,phone,address][i].value=v);
    company.value=companyOverride||companyName(c?.Partner_ID||partner.value);
    receiverGroup?.classList.toggle('has-cross-receiver',Boolean(contract&&partner.value!==contract.Partner_ID));
    syncContractHint();
    renderSummary(c,company.value);
    warn();
  }
  function choose(id){
    const list=data.Contact_Master.filter(c=>(!partner.value||c.Partner_ID===partner.value)&&String(c.Is_Archived).toUpperCase()!=='TRUE');
    const current=id===undefined?(partner.value?list.find(c=>c.Is_Default===true||String(c.Is_Default).toLowerCase()==='true')||list[0]:null):(list.find(c=>c.Contact_ID===id)||null);
    contacts.replaceChildren(new Option(partner.value?'请选择联系人':'从全部通讯录选择联系人',''),...list.map(c=>new Option([partner.value?'':companyName(c.Partner_ID),...values(c)].filter(Boolean).join(' · '),c.Contact_ID)));
    contacts.value=current?.Contact_ID||'';
    fill(current,companyName(partner.value));
  }
  function reset(){
    const wasContract=Boolean(contract);
    contract=enabled&&data.Order_Master.find(o=>o.Order_ID===order.value);
    if(receiverGroup){
      receiverGroup.classList.toggle('is-editing-recipient',!contract);
      if(receiverToggle)receiverToggle.textContent=contract?'修改 / 跨公司收货':'完成修改';
    }
    box.hidden=false;
    q('#partner-label').innerHTML=contract?'收货伙伴（可跨公司）':'收货伙伴<small class="optional">（选填）</small>';
    if(!contract){
      if(wasContract){
        partner.value='';
        contacts.replaceChildren(new Option('从全部通讯录选择联系人',''));
        company.value=name.value=phone.value=address.value='';
      }
      syncContractHint();
      choose('');
      warning.hidden=true;
      return;
    }
    const c=data.Contact_Master.find(x=>x.Partner_ID===contract.Partner_ID&&x.Contact_ID===contract.Contact_ID);
    original=[companyName(contract.Partner_ID),...values(c)];
    syncContractHint();
    partner.value=contract.Partner_ID;
    choose(contract.Contact_ID||'');
  }
  order.addEventListener('change',reset);
  partner.addEventListener('change',()=>choose());
  contacts.onchange=()=>{
    const c=data.Contact_Master.find(x=>x.Contact_ID===contacts.value);
    if(c&&!partner.value)partner.value=c.Partner_ID;
    fill(c||null,companyName(c?.Partner_ID||partner.value));
  };
  receiverToggle?.addEventListener('click',()=>{
    if(!receiverGroup)return;
    const editing=receiverGroup.classList.toggle('is-editing-recipient');
    receiverToggle.textContent=editing?'完成修改':'修改 / 跨公司收货';
    syncContractHint();
    if(editing)partner.focus({preventScroll:true});
  });
  q('[data-restore]').onclick=reset;
  reset();
  return p=>{
    if(!contract){
      p.Partner_ID=partner.value||'';
      p.Contact_ID=contacts.value||'';
      p.Ship_To_Partner_ID=partner.value||'';
      return;
    }
    p.Ship_To_Partner_ID=partner.value||'';
    p.Partner_ID=contract.Partner_ID;
    p.Contact_ID=contract.Contact_ID||'';
  };
}

export function returnBalances(data,item){
  const people=new Map();
  for(const r of data.Inventory_Ledger){
    if(r.Item_ID!==item||r.Location_Holder!=='个人借用仓'||r.Custodian_Partner_ID)continue;
    const who=String(r.Holder_Person||'').trim(), lot=cleanLotTag(r.Stock_Key??r.Lot_Spec_Tag);
    if(!who)continue;
    if(!people.has(who))people.set(who,new Map());
    const lots=people.get(who);
    lots.set(lot,(lots.get(lot)||0)+Number(r.Qty_Delta));
  }
  for(const [who,lots] of people){
    for(const [lot,n] of lots)if(n<=0)lots.delete(lot);
    if(!lots.size)people.delete(who);
  }
  return people;
}

export function bindReturn(form,data){
  const q=s=>form.querySelector(s), person=q('[data-return-holder] select'), batch=q('[data-return-lot] select');
  const holder=q('#tr-holder-person'), tag=q('#tr-tag'), item=q('#tr-item-id');
  let people,active=false;
  function select(field,options,hint){
    field.replaceChildren(new Option(hint,''),...options);
    field.selectedIndex=options.length===1?1:0;
  }
  function lots(){
    holder.value=person.value;
    const entries=[...(people.get(person.value)||[])];
    select(batch,entries.map(([key,n],i)=>new Option(`${stockLabel(data,key)} · 可归还 ${n}`,String(i+1))),'请选择批次');
    batch.onchange=()=>{tag.value=entries[batch.selectedIndex-1]?.[0]||''};
    batch.onchange();
  }
  person.onchange=lots;
  return ()=>{
    const on=form.elements.From_Location.value==='个人借用仓'&&!form.elements.From_Location.disabled;
    // A hidden primary row has no batch of its own. The first remaining
    // material supplies the holder list; its own lot selector stays editable.
    const primary=!item.disabled;
    const id=primary?item.value:form.querySelector('.tr-extra select.tr-item:enabled')?.value||'';
    for(const field of [person,batch]){
      const visible=on&&(field===person||primary);
      field.closest('label').hidden=!visible;
      field.disabled=!visible;
      field.required=visible;
    }
    for(const field of [holder,tag])field.closest('label').hidden=on;
    if(!on){
      if(active)holder.value='';
      active=false;
      return;
    }
    const previous=active?person.value:'';
    const priorLot=previous&&person.dataset.item===id?tag.value:null;
    person.dataset.item=id;
    active=true;
    people=returnBalances(data,id);
    select(person,[...people].map(([who,map])=>new Option(who+' · 可归还 '+[...map.values()].reduce((a,b)=>a+b,0),who)),
      !id?'请先选择物料':people.size?'请选择原保管人':'该物料没有可归还余额');
    if(previous&&people.has(previous))person.value=previous;
    lots();
    if(previous&&person.value===previous&&people.get(previous)?.has(priorLot)){
      batch.selectedIndex=1+[...people.get(previous).keys()].indexOf(priorLot);
      batch.onchange();
    }
  };
}

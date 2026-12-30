import {cleanLotTag} from './model.js';

export function bindDestination(form,data,enabled){
  const q=s=>form.querySelector(s), box=q('#ship-to'), order=q('#out-order-select');
  const partner=q('#out-partner-id'), contacts=q('[data-contacts]'), warning=q('[data-different]');
  const {Ship_To_Company:company,Ship_To_Name:name,Ship_To_Phone:phone,Shipping_Address_Snapshot:address}=form.elements;
  const fields=[company,name,phone,address];
  const companyName=id=>data.Partner_Master.find(p=>p.Partner_ID===id)?.Partner_Name||'';
  const values=c=>[c?.Contact_Name,c?.Phone,c?.Shipping_Address].map(v=>String(v??''));
  let contract,original;
  function warn(){
    if(!contract)return;
    warning.hidden=partner.value===contract.Partner_ID&&fields.every((f,i)=>f.value.trim()===original[i].trim());
    warning.querySelector('span').textContent=`收货信息与订单不一致。下单单位：${original[0]}，实际收货：${company.value||'未填写'}。请核对联系人、电话及地址后发货。`;
  }
  function fill(c){
    values(c).forEach((v,i)=>fields[i+1].value=v);
    warn();
  }
  function choose(id){
    const list=data.Contact_Master.filter(c=>partner.value&&c.Partner_ID===partner.value&&String(c.Is_Archived).toUpperCase()!=='TRUE');
    const current=id===undefined?list.find(c=>c.Is_Default===true||String(c.Is_Default).toLowerCase()==='true')||list[0]:list.find(c=>c.Contact_ID===id);
    contacts.replaceChildren(new Option('手动填写',''),...list.map(c=>new Option(values(c).filter(Boolean).join(' · '),c.Contact_ID)));
    contacts.value=current?.Contact_ID||'';
    company.value=companyName(partner.value);
    fill(current);
  }
  function chooseDirect(){
    const list=data.Contact_Master.filter(c=>partner.value&&c.Partner_ID===partner.value&&String(c.Is_Archived).toUpperCase()!=='TRUE');
    const current=list.find(c=>c.Is_Default===true||String(c.Is_Default).toLowerCase()==='true')||list[0];
    contacts.replaceChildren(new Option('手动填写',''),...list.map(c=>new Option(values(c).filter(Boolean).join(' · '),c.Contact_ID)));
    contacts.value=current?.Contact_ID||'';
    if(partner.value){company.value=companyName(partner.value);fill(current)}
  }
  function reset(){
    const wasContract=Boolean(contract);
    contract=enabled&&data.Order_Master.find(o=>o.Order_ID===order.value);
    box.hidden=false;
    for(const el of box.querySelectorAll('input,select'))el.disabled=false;
    company.required=!!contract;
    company.pattern='.*\\S.*';
    q('#partner-label').textContent=contract?'选择收货伙伴（可跨公司）':'接收伙伴（客户 / 供应商）';
    if(!contract){
      if(wasContract){
        fields.forEach(f=>{f.value=''});
        partner.value='';
        contacts.replaceChildren(new Option('手动填写',''));
      }else if(partner.value&&!company.value){
        company.value=companyName(partner.value);
      }
      warning.hidden=true;
      q('[data-contract]').textContent='无关联订单：可直接填写本次实际收货资料（选填）';
      return;
    }
    const c=data.Contact_Master.find(x=>x.Partner_ID===contract.Partner_ID&&x.Contact_ID===contract.Contact_ID);
    original=[companyName(contract.Partner_ID),...values(c)];
    q('[data-contract]').textContent='下单单位：'+original[0];
    warning.hidden=false;
    partner.value=contract.Partner_ID;
    choose(contract.Contact_ID||'');
    fields.forEach((f,i)=>f.value=original[i]);
    warn();
  }
  order.addEventListener('change',reset);
  partner.addEventListener('change',()=>{if(contract)choose();else chooseDirect()});
  contacts.onchange=()=>fill(data.Contact_Master.find(c=>c.Partner_ID===partner.value&&c.Contact_ID===contacts.value));
  for(const field of fields)field.addEventListener('input',()=>{
    if(field===company&&company.value!==companyName(partner.value)&&partner.value){
      partner.value='';
      contacts.replaceChildren(new Option('手动填写',''));
      // A manual company correction must not destroy the entered delivery details.
    }else if(field!==company)contacts.value='';
    if(contract)warn();
  });
  q('[data-restore]').onclick=reset;
  reset();
  return p=>{
    if(!contract){
      p.Ship_To_Partner_ID=partner.value&&company.value===companyName(partner.value)?partner.value:'';
      return;
    }
    p.Ship_To_Partner_ID=company.value===companyName(partner.value)?partner.value:'';
    p.Partner_ID=contract.Partner_ID;
    p.Contact_ID=contract.Contact_ID||'';
  };
}

export function returnBalances(data,item){
  const people=new Map();
  for(const r of data.Inventory_Ledger){
    if(r.Item_ID!==item||r.Location_Holder!=='个人借用仓'||r.Custodian_Partner_ID)continue;
    const who=String(r.Holder_Person||'').trim(), lot=cleanLotTag(r.Lot_Spec_Tag);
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
    select(batch,entries.map(([key,n],i)=>new Option(`${key||'常规无批次'} · 可归还 ${n}`,String(i+1))),'请选择批次');
    batch.onchange=()=>{tag.value=entries[batch.selectedIndex-1]?.[0]||''};
    batch.onchange();
  }
  person.onchange=lots;
  return ()=>{
    const on=form.elements.From_Location.value==='个人借用仓'&&!form.elements.From_Location.disabled;
    // A hidden primary row has no batch of its own. The first remaining
    // material supplies the holder list; its own lot selector stays editable.
    const primary=!item.disabled;
    const id=primary?item.value:form.querySelector('.tr-extra select.tr-item')?.value||'';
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

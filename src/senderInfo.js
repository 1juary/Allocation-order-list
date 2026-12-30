export const senderKeys=['Sender_Company','Sender_Name','Sender_Phone','Sender_Address'];
export const recipientKeys=['Ship_To_Company','Ship_To_Name','Ship_To_Phone'];

export function suggestedEmployee(data,owners){
  const names=new Set(owners.map(n=>String(n||'').trim()));
  if(names.size!==1||names.has(''))return null;
  const matches=(data.Employee_Master||[]).filter(e=>e.Status!=='Deprecated'&&
    String(e.Is_Archived).toLowerCase()!=='true'&&names.has(String(e.Employee_Name||'').trim()));
  return matches.length===1?matches[0]:null;
}

export function suggestedSender(data,owners){
  const e=suggestedEmployee(data,owners);
  if(!e)return {};
  return {Sender_Name:e.Employee_Name,Sender_Company:e.Company||'',Sender_Address:e.Sender_Address||'',Sender_Phone:e.Phone||''};
}

export function outboundSenderRequirements(order,carrier='顺丰'){
  const linked=Boolean(order);
  const selfPickup=String(carrier||'顺丰').trim()==='自提/面交';
  return {
    Sender_Company:linked,
    Sender_Name:linked,
    Sender_Phone:linked&&!selfPickup,
    Sender_Address:linked&&!selfPickup
  };
}

export function missingSenderFields(payload={},order,carrier='顺丰'){
  const required=outboundSenderRequirements(order,carrier);
  return senderKeys.filter(k=>required[k]&&!String(payload[k]||'').trim());
}

export function initOrderSender(form,data){
  const order=form.querySelector('#out-order-select'),box=form.querySelector('[data-sender]'),carrier=form.querySelector('[name="Carrier"]');
  if(!order||!box)return;
  function applyRequirements(){
    const selected=Boolean(order.value);
    const required=outboundSenderRequirements(selected,carrier?.value||'顺丰');
    for(const key of senderKeys){
      const input=form.elements[key];
      if(!input)continue;
      input.required=Boolean(required[key]);
      input.setAttribute('aria-required',String(Boolean(required[key])));
      const marker=box.querySelector(`[data-sender-req="${key}"]`);
      if(marker)marker.hidden=!required[key];
    }
  }
  function fill(){
    const o=data.Order_Master.find(x=>x.Order_ID===order.value);
    const employee=suggestedEmployee(data,[o?.Our_DRI]);
    const next=o&&employee?suggestedSender(data,[o.Our_DRI]):{};
    box.querySelector('[data-staff]').value=employee?.Employee_ID||'';
    for(const k of senderKeys)form.elements[k].value=next[k]||'';
    box.open=true;
    box.querySelector('summary').textContent=!o?'本次实际发货信息（现场直发可手填）':
      next.Sender_Name?`本次实际发货信息 · 已从${next.Sender_Name}员工档案带入，请核对`:
      '本次实际发货信息 · 未找到订单负责人员工档案，请选择实际发货员工';
    applyRequirements();
  }
  order.addEventListener('change',fill);
  carrier?.addEventListener('change',applyRequirements);
  fill();
}

export function shipmentCorrections(shp,d){
  const patch={};
  for(const k of [...senderKeys,...recipientKeys]){
    if(k in d&&d[k].trim()!==String(shp[k]||'').trim())patch[k]=d[k].trim();
  }
  if('Ship_To_Company' in patch)patch.Ship_To_Partner_ID='';
  return patch;
}

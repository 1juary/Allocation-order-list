export const senderKeys=['Sender_Company','Sender_Name','Sender_Phone','Sender_Address'];
export const recipientKeys=['Ship_To_Company','Ship_To_Name','Ship_To_Phone'];

export function senderEmployeeById(data,id){
  const employee=(data.Employee_Master||[]).find(e=>e.Employee_ID===String(id||'').trim());
  if(!employee||employee.Status==='Deprecated'||String(employee.Is_Archived).toLowerCase()==='true')return null;
  return employee;
}

export function senderFromEmployee(data,id){
  const e=senderEmployeeById(data,id);
  if(!e)return {};
  return {Employee_ID:e.Employee_ID,Sender_Name:e.Employee_Name,Sender_Company:e.Company||'',Sender_Address:e.Sender_Address||'',Sender_Phone:e.Phone||''};
}

export function defaultSenderForOrder(data,order){
  return senderFromEmployee(data,order?.Default_Sender_Employee_ID);
}

export function defaultSenderForOrders(data,orderIds){
  const ids=new Set((orderIds||[]).map(id=>String(id||'').trim()).filter(Boolean));
  if(!ids.size)return {};
  const senderIds=new Set((data.Order_Master||[]).filter(o=>ids.has(o.Order_ID)).map(o=>String(o.Default_Sender_Employee_ID||'').trim()).filter(Boolean));
  return senderIds.size===1?senderFromEmployee(data,[...senderIds][0]):{};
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
    const next=o?defaultSenderForOrder(data,o):{};
    box.querySelector('[data-staff]').value=next.Employee_ID||'';
    for(const k of senderKeys)form.elements[k].value=next[k]||'';
    box.open=true;
    box.querySelector('summary').textContent=!o?'本次实际发货信息（现场直发可手填）':
      next.Sender_Name?`本次实际发货信息 · 已按订单默认发货人${next.Sender_Name}带入，请核对`:
      '本次实际发货信息 · 该订单未设置默认发货人，请选择实际发货员工';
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

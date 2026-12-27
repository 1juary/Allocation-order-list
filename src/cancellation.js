import {escapeHtml as h} from './model.js';
import {withButtonLock} from './submitLock.js';

export function canCancelDelivery(order,line){
  return ['PO_SUPPLIER','PO_ADHOC','SUBCONTRACT','SO_FORMAL','RD_SAMPLE'].includes(order.Order_Category)
    && ![order.Status,line.Line_Status].some(s=>['Done','Cancelled'].includes(s))
    && Number(line.Fulfilled_Qty||0)>=0 && +line.Requested_Qty>Number(line.Fulfilled_Qty||0);
}

export function cancellation(data,id,qty,reason,stamp){
  const line=data.Order_Line.find(l=>l.Order_Line_ID===id);
  const order=line&&data.Order_Master.find(o=>o.Order_ID===line.Order_ID);
  if(!order||!canCancelDelivery(order,line))throw Error('明细已关闭或不存在，请刷新核对');
  const received=Number(line.Fulfilled_Qty||0), before=Number(line.Requested_Qty);
  if(!Number.isSafeInteger(qty)||qty<=0||qty>before-received)throw Error('取消数量须为正整数，且不能超过未交数量');
  if(!reason.trim())throw Error('请填写取消原因');
  const target=before-qty;
  const status=!target?'Cancelled':target===received?'Done':received?'Partial':'Open';
  const hasPrevOrig=line.Original_Requested_Qty!==''&&line.Original_Requested_Qty!=null&&Number.isFinite(Number(line.Original_Requested_Qty));
  const originalRequestedQty=hasPrevOrig?Number(line.Original_Requested_Qty):before;
  const next={...line,Requested_Qty:target,Original_Requested_Qty:originalRequestedQty,Line_Status:status,
    Notes:[line.Notes,'【取消交付】'+stamp+' · 需求 '+before+' → '+target+' · 已交 '+received+' · 取消 '+qty+' · 剩余待交 '+(target-received)+' · '+reason.trim().replace(/[\r\n]+/g,' ')].filter(Boolean).join('\n')};
  const active=data.Order_Line.filter(l=>l.Order_ID===order.Order_ID).map(l=>l===line?next:l).filter(l=>l.Line_Status!=='Cancelled');
  const Status=!active.length?'Cancelled':active.every(l=>l.Line_Status==='Done')?'Done':
    active.some(l=>+l.Fulfilled_Qty>0||l.Line_Status==='Done')?'Partial':'Open';
  if(order.Order_Category==='SUBCONTRACT' && ['Done','Cancelled'].includes(Status) &&
    data.Inventory_Ledger.some(r=>r.Ref_Order_ID===order.Order_ID&&r.Custodian_Partner_ID&&
      data.Inventory_Ledger.filter(x=>x.Ref_Order_ID===order.Order_ID&&x.Item_ID===r.Item_ID&&x.Custodian_Partner_ID===r.Custodian_Partner_ID).reduce((sum,x)=>sum+Number(x.Qty_Delta),0)>0))
    throw Error('请先在委外管理处理剩余物料');
  return {order:{...order,Status},lines:[next]};
}

// Cancel every remaining open balance on one order through the same audit path
// as a single-line cancellation. Delivered lines and their inventory history
// are untouched; the returned payload is one atomic saveOrder mutation.
export function cancelOrderRemaining(data,orderId,reason,stamp){
  const source=data.Order_Master.find(o=>o.Order_ID===orderId);
  if(!source)throw Error('单据不存在，请刷新核对');
  if(!String(reason||'').trim())throw Error('请填写取消原因');
  let working={...data,Order_Master:[...data.Order_Master],Order_Line:[...data.Order_Line]};
  const ids=working.Order_Line.filter(l=>l.Order_ID===orderId&&canCancelDelivery(source,l)).map(l=>l.Order_Line_ID);
  if(!ids.length)throw Error('当前单据没有可取消的未交明细，请刷新核对');
  const lines=[];
  for(const id of ids){
    const line=working.Order_Line.find(l=>l.Order_Line_ID===id);
    const remaining=Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0);
    const result=cancellation(working,id,remaining,reason,stamp);
    lines.push(result.lines[0]);
    working.Order_Master=working.Order_Master.map(o=>o.Order_ID===orderId?result.order:o);
    working.Order_Line=working.Order_Line.map(l=>l.Order_Line_ID===id?result.lines[0]:l);
  }
  return {order:working.Order_Master.find(o=>o.Order_ID===orderId),lines};
}

export function openCancellation(store,open,toast,id,render){
  const data=store.state.data;
  const line=data.Order_Line.find(l=>l.Order_Line_ID===id);
  if(!line)return toast('请刷新后重试','error');
  const item=data.Item_Master.find(i=>i.Item_ID===line.Item_ID);
  const left=Number(line.Requested_Qty)-Number(line.Fulfilled_Qty||0);
  open('DELIVERY','取消未交物料',`<form class="form-stack">
    <strong>${h(line.Order_ID)} · ${h(item?.Item_Name||line.Item_ID)} ${h(line.Spec_Variant||'')}</strong>
    <div class="callout">当前需求 ${+line.Requested_Qty} · 已交 ${Number(line.Fulfilled_Qty||0)} · 未交 ${left} ${h(item?.Unit||'')}。已交记录和库存保持不变。</div>
    <label class="field"><span>本次取消数量</span><input name="qty" type="number" required min="1" max="${left}" step="1" value="${left}"></label>
    <label class="field"><span>取消原因</span><input name="reason" required maxlength="300" placeholder="如供应商停产、需求减少"></label>
    <output></output><div class="dialog-actions"><button type="button" data-close="modal-dialog">返回</button><button type="submit" class="primary">确认取消交付</button></div>
  </form>`,(body,dlg)=>{
    const form=body.querySelector('form'),{qty,reason}=form.elements;
    const preview=()=>form.querySelector('output').textContent=qty.validity.valid?'取消后仍待交 '+(left-Number(qty.value))+' '+(item?.Unit||''):'请核对数量';
    qty.oninput=preview;
    preview();
    let stamp;
    form.onsubmit=async e=>{
      e.preventDefault();
      try{
        if(store.state.mode==='live'&&!(Number(store.state.schemaVersion)>=2.7))throw Error('请先刷新并确认已连接支持并发校验的 GAS');
        stamp??=new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
        const payload=cancellation(data,id,Number(qty.value),reason.value,stamp);
        await withButtonLock(form.querySelector('[type=submit]'),async requestId=>{
          await store.mutate('saveOrder',payload,'取消未交物料',{requestId,optimistic:false});
          const f=store.state.filters;
          if(f.dnKind!=='in'&&['Done','Cancelled'].includes(payload.lines[0].Line_Status)&&f.dnSelectedLines?.includes(id)){
            f.dnSelectedLines=f.dnSelectedLines.filter(k=>k!==id);
            render();
          }
          if(body.contains(form)&&dlg.open)dlg.close();
          toast('已记录取消交付，剩余待交 '+(payload.lines[0].Requested_Qty-Number(line.Fulfilled_Qty||0)),'success');
        });
      }catch(err){toast(err.message,'error')}
    };
  });
}

export function openOrderCancellation(store,open,toast,orderId,render){
  const data=store.state.data;
  const order=data.Order_Master.find(o=>o.Order_ID===orderId);
  if(!order)return toast('请刷新后重试','error');
  const items=new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
  const targets=data.Order_Line.filter(l=>l.Order_ID===orderId&&canCancelDelivery(order,l));
  if(!targets.length)return toast('当前单据没有可取消的未交明细','info');
  const detail=targets.map(l=>{
    const item=items.get(l.Item_ID);
    const received=Number(l.Fulfilled_Qty||0),remaining=Number(l.Requested_Qty)-received;
    return h(l.Order_Line_ID)+' · '+h(item?.Item_Name||l.Item_ID)+' · 需求 '+Number(l.Requested_Qty)+'，已交 '+received+'，本次取消 '+remaining+' '+h(item?.Unit||'');
  }).join('<br>');
  open('DELIVERY','取消剩余明细',`<form class="form-stack">
    <strong>${h(order.Order_ID)} · 将统一登记 ${targets.length} 条明细的取消记录</strong>
    <div class="callout">${detail}</div>
    <p class="muted" style="font-size:12px;line-height:1.65;">已经交付的数量、库存流水和历史记录保持不变；未交数量将按同一条原因逐行记入取消日志，并重新计算单据状态。</p>
    <label class="field"><span>取消原因</span><input name="reason" required maxlength="300" placeholder="如项目终止、需求取消、供应商停产"></label>
    <div class="dialog-actions"><button type="button" data-close="modal-dialog">返回</button><button type="submit" class="primary">确认取消剩余明细</button></div>
  </form>`,(body,dlg)=>{
    const form=body.querySelector('form'),{reason}=form.elements;
    let stamp;
    form.onsubmit=async e=>{
      e.preventDefault();
      try{
        if(store.state.mode==='live'&&!(Number(store.state.schemaVersion)>=2.7))throw Error('请先刷新并确认已连接支持并发校验的 GAS');
        stamp??=new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
        const payload=cancelOrderRemaining(data,orderId,reason.value,stamp);
        await withButtonLock(form.querySelector('[type=submit]'),async requestId=>{
          await store.mutate('saveOrder',payload,'取消剩余明细',{requestId,optimistic:false});
          const f=store.state.filters,closed=new Set(payload.lines.map(l=>l.Order_Line_ID));
          if(f.dnKind!=='in'&&f.dnSelectedLines?.some(id=>closed.has(id))){
            f.dnSelectedLines=f.dnSelectedLines.filter(id=>!closed.has(id));
            render();
          }
          if(body.contains(form)&&dlg.open)dlg.close();
          toast(`已登记 ${payload.lines.length} 条明细的取消记录，已交付数量保持不变`,'success');
        });
      }catch(err){toast(err.message,'error')}
    };
  });
}

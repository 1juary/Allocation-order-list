import {stockLabel} from '../stockDimensions.js?v=reserve56';
import {watchImpact} from '../impact.js';
import { businessDate } from '../dispatch.js?v=reserve56';
import {cleanLotTag, escapeHtml as h} from '../model.js?v=reserve56';
import { resolveDeductLotTag } from '../search.js?v=reserve56';
import { fixedLocations } from '../warehouse.js';
import {lockFormOnce} from '../submitLock.js';
import {planSubcontract} from '../subcontract.js?v=reserve56';
import {syncStockLotSelect} from '../stockLots.js?v=reserve56';

export function bindSubcontract(store, open, toast) {
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-sub-order],[data-exec-in],[data-exec-order-in]');
    if (!btn) return;
    const data = store.state.data;
    const selected = data.Order_Line.find(l => l.Order_Line_ID === btn.dataset.execIn);
    const id = btn.dataset.subOrder || btn.dataset.execOrderIn || selected?.Order_ID;
    const order = data.Order_Master.find(o => o.Order_ID === id);
    if (order?.Order_Category !== 'SUBCONTRACT') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const lines = data.Order_Line.filter(l => l.Order_ID === id);
    const name = key => data.Item_Master.find(i => i.Item_ID === key)?.Item_Name || key;
    const partner = data.Partner_Master.find(o => o.Partner_ID === order.Partner_ID);
    const option = (k,v) => '<option value="' + h(k) + '">' + h(v) + '</option>';
    const date = businessDate();
    open('委外加工 · ' + id, '委外管理 · ' + (partner?.Partner_Name || order.Partner_ID), `
      <form class="form-stack" id="sub-form">
        <label class="field">加工成品与交付进度<select data-lookup="line" name="line" required>${lines.map(l=>option(l.Order_Line_ID,name(l.Item_ID)+(cleanLotTag(l.Spec_Variant)?' · '+cleanLotTag(l.Spec_Variant):'')+' · '+(l.Fulfilled_Qty||0)+' / '+l.Requested_Qty)).join('')}</select></label>
        <div class="callout" id="sub-stock" style="white-space:pre-line"></div>
        <label class="field">业务<select name="op"><option value="send">委外发料</option><option value="receive">合格收货并核销原料</option><option value="return">余料退回</option><option value="loss">登记损耗</option></select></label>
        <label class="field">我司原料<select data-lookup="item" name="item"></select></label>
        <label class="field">发料扣减现有库存记录<select name="tag" data-tag-deduct="1"></select></label>
        <label class="field">本地库位<select name="location" required><option value="">请选择本地仓位</option>${fixedLocations(data).filter(loc=>loc!=='个人借用仓').map(loc=>option(loc,loc)).join('')}</select></label>
        <label class="field">本次数量<input name="qty" type="number" min="1" step="1" required></label>
        <label class="field">业务日期<input name="date" type="date" value="${date}" required></label>
        <label class="field">快递单号（选填）<input name="tracking"></label>
        <label class="field">备注或损耗原因<input name="notes"></label>
        <output style="white-space:pre-line" aria-live="polite"></output>
        <div class="dialog-actions"><button type="submit" class="primary">确认登记</button></div>
      </form>`, (body,dlg) => {
      const form = body.querySelector('form');
      const f = form.elements;
      // HTMLFormControlsCollection.item is a method, not the raw-material select.
      const material = f.namedItem('item');
      if (selected) { f.line.value = selected.Order_Line_ID; f.op.value = 'receive'; }
      const payload = () => Object.fromEntries(new FormData(form));
      const out = form.querySelector('output');
      const locLabel = loc => String(loc || '').startsWith('委外仓·') ? '委外仓·' + (data.Partner_Master.find(p => p.Partner_ID === loc.slice(4))?.Partner_Name || loc.slice(4)) : loc;
      function preview() {
        out.textContent = '';
        if (!f.qty.value || (!f.location.disabled && !f.location.value)) return;
        try {
          out.textContent = planSubcontract(data,payload(),'preview').map(r =>
            name(r.Item_ID)+' · '+locLabel(r.Location_Holder)+(stockLabel(data,r.Stock_Key??r.Lot_Spec_Tag)?' · '+stockLabel(data,r.Stock_Key??r.Lot_Spec_Tag):'')+' '+(r.Qty_Delta>0?'+':'')+r.Qty_Delta).join('\n');
        } catch(err) { out.textContent = err.message; }
      }
      function sync() {
        const l = lines.find(x => x.Order_Line_ID === f.line.value);
        if (!l) return;
        const op = f.op.value;
        const frozen = data.Subcontract_BOM?.find(r=>r.Order_Line_ID===l.Order_Line_ID);
        const recipe = frozen ? JSON.parse(frozen.Recipe_JSON) : data.BOM_Recipe.filter(r => r.Parent_Item_ID === l.Item_ID);
        const stock = new Map();
        for (const r of data.Inventory_Ledger) {
          if (r.Ref_Order_Line_ID === l.Order_Line_ID && r.Custodian_Partner_ID === order.Partner_ID)
            stock.set(r.Item_ID,(stock.get(r.Item_ID)||0)+Number(r.Qty_Delta));
        }
        const ids = recipe.filter(r => r.Supply_Mode !== 'SUPPLIER' && String(r.Is_Optional).toLowerCase() !== 'true').map(r=>r.Child_Item_ID);
        const remaining = [...stock].filter(([,n])=>n>0).map(([k])=>k);
        body.querySelector('#sub-stock').textContent = [
          (frozen?'已冻结用料 · ':'当前 BOM（未冻结） · ')+(recipe.map(r=>name(r.Child_Item_ID)+' × '+r.Qty_Per_Unit+(r.Supply_Mode==='SUPPLIER'?'（供应商自备）':String(r.Is_Optional).toLowerCase()==='true'?'（选配不自动扣）':'')).join('，')||'请先配置 BOM'),
          '本行委外余料 · '+(remaining.map(k=>name(k)+' × '+stock.get(k)).join('，')||'无'),
          '收货按发料顺序核销我司必选件。'
        ].join('\n');
        material.innerHTML = (op==='send'?ids:remaining).map(k=>option(k,name(k)+' · '+k)).join('');
        for (const [field,hide] of [[material,op==='receive'],[f.tag,op!=='send'],[f.location,op==='loss'],[f.tracking,op==='loss']]) {
          field.disabled = hide;
          field.parentElement.style.display = hide?'none':'';
        }
        f.location.value='';
        f.notes.required = op==='loss';
        material.required = op!=='receive';
        f.qty.value = '';
        if (op==='send') syncSendTag();
        preview();
      }
      const syncSendTag = () => {
        if (f.op.value === 'send') {
          const loc=f.location.value||'主仓库';
          syncStockLotSelect(f.tag,data,material.value,loc,'');
        }
      };
      material.onchange = () => { syncSendTag(); preview(); };
      f.location.onchange = () => { syncSendTag(); preview(); };
      f.line.onchange = f.op.onchange = sync;
      const fill=document.createElement('button');
      fill.type='button'; fill.textContent='填入可收 / 可退数量';
      f.qty.parentElement.after(fill);
      const toggle=()=>fill.hidden=!['receive','return'].includes(f.op.value);
      form.addEventListener('change',toggle);toggle();
      fill.onclick=()=>{
        const l=lines.find(x=>x.Order_Line_ID===f.line.value);
        if(!l)return;
        let lo=0,hi=Math.floor(f.op.value==='receive'?l.Requested_Qty-Number(l.Fulfilled_Qty||0):
          data.Inventory_Ledger.filter(r=>r.Ref_Order_Line_ID===l.Order_Line_ID&&r.Custodian_Partner_ID===order.Partner_ID&&r.Item_ID===material.value).reduce((n,r)=>n+Number(r.Qty_Delta),0));
        while(lo<hi){
          const mid=Math.ceil((lo+hi)/2);
          try{planSubcontract(data,{...payload(),qty:mid},'preview');lo=mid}catch{hi=mid-1}
        }
        f.qty.value=lo||'';
        preview();
        if(!lo)out.textContent='暂无可操作数量，请核对原料余额与订单余量。';
      };
      form.oninput = preview;
      watchImpact(form,data,()=>f.qty.value && (f.location.disabled || f.location.value)?planSubcontract(data,payload(),'preview'):[]);
      sync();
      lockFormOnce(form,async (_,requestId)=>{
        try {
          const p = payload();
          planSubcontract(data,p,'preview');
          await store.mutate('recordSubcontract',p,'委外管理',{requestId,optimistic:false});
          dlg.close();
          toast('委外流水已登记','success');
          return true;
        } catch(err) {
          out.textContent = err.message + '。若网络中断，请先刷新核对流水。';
          return false;
        }
      });
    });
  },true);
}

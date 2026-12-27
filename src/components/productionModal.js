import {grip} from '../rowMove.js';
import {cleanLotTag, ledgerStamp} from '../model.js';
import {thumb,photoButton,ledgerAlbum} from '../photos.js';
import {watchImpact} from '../impact.js';
import {suggestFinish,allocateFinish} from '../finish.js';
import {escapeHtml as h} from '../model.js';
import {businessDate} from '../dispatch.js';
import {productionLines,planProduction} from '../production.js';
import {printSheet} from './deliveryNoteModal.js';
import {lockFormOnce} from '../submitLock.js';

const labels={issue:'登记领料',finish:'生产完工',return:'余料退仓',loss:'登记损耗',close:'生产结案'};
export function openProduction(store,open,toast,id){
  const data=store.state.data, order=data.Order_Master.find(o=>o.Order_ID===id);
  if(order?.Order_Category!=='PRODUCTION')return;
  const lines=productionLines(data,order), loc=order.Production_Location||'产线仓';
  const readOnly=['Done','Cancelled'].includes(order.Status);
  const items=new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
  const name=id=>h(items.get(id)?.Item_Name||id);
  const left=lines.some(x=>x.left>0);
  const history=data.Inventory_Ledger.filter(r=>r.Ref_Order_ID===id&&/^60[1-5]_/.test(r.Movement_Type));
  open('生产管理 · '+id,loc+' · '+(order.Production_Status||'待领料'),`
    <div id="dispatch-editor"><div class="table-scroll"><table class="dn-table" style="width:100%">
    <thead><tr><th>物料 / 规格</th><th>计划</th><th>已领</th><th>组装</th><th>已退</th><th>损耗</th><th>产线剩余</th></tr></thead>
    <tbody>${lines.map(x=>`<tr><td>${thumb(x.line.Item_ID)}${name(x.line.Item_ID)}${cleanLotTag(x.line.Spec_Variant)?' · '+h(cleanLotTag(x.line.Spec_Variant)):''}</td><td>${x.line.Requested_Qty}</td>
      <td>${x.issued}</td><td>${x.used}</td><td>${x.returned}</td><td>${x.lost}</td><td><b>${x.left}</b></td></tr>`).join('')}</tbody></table></div>
    <details><summary>生产流水与单据补打（${history.length} 条流水）</summary>
    ${history.map((r,i)=>`<p>${photoButton(...ledgerAlbum(r))} ${h(ledgerStamp(r))} · ${h(r.Source_Channel)} ${h(r.Movement_Type.slice(0,3))} · ${name(r.Item_ID)}${cleanLotTag(r.Lot_Spec_Tag)?' · '+h(cleanLotTag(r.Lot_Spec_Tag)):''} · ${h(r.Location_Holder)} ${Number(r.Qty_Delta)>0?'+':''}${Number(r.Qty_Delta)}　${h(r.Notes||'')}
      ${r.Location_Holder===loc&&/^60[12]_/.test(r.Movement_Type)?`<button type="button" data-reprint="${i}">补打本批${r.Qty_Delta>0?'领料':'退料'}单</button>`:''}</p>`).join('')}</details>
    ${readOnly?'':`<form class="form-stack" id="production-form">
      <div class="form-grid"><label class="field">业务<select name="op">${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field">业务日期<input type="date" name="date" required value="${businessDate()}"></label></div>
      <div data-output hidden class="form-grid"><label class="field">完工入主仓<select name="output" data-lookup="item"><option value="">选择半成品或成品</option>${data.Item_Master.filter(i=>['SEMI','FG'].includes(i.Item_Type)&&i.Status!=='Deprecated').map(i=>`<option value="${h(i.Item_ID)}" ${i.Item_ID===order.Output_Item_ID?'selected':''}>${name(i.Item_ID)}</option>`).join('')}</select></label>
      <label class="field">本次完工入主仓数量<input name="qty" required type="number" min="1" step="1" value="1"></label>
      <label class="field">产出批次<input name="tag" data-suggest="tag" value="" placeholder="常规留空"></label>
      <button type="button" data-bom>按配方重新计算</button></div>
      <div class="callout" data-help></div>
      <div data-manual-wrap hidden><label><input type="checkbox" data-manual> 不按组合材料包计算，手动填写耗用</label></div>
      <div data-lines></div><div class="callout" data-plan aria-live="polite" hidden></div>
      <label class="field">备注 / 损耗或提前结案原因<input name="notes"></label>
      <output aria-live="polite"></output>
      <div class="dialog-actions"><button type="button" data-fill>恢复最大可领量</button>
        <button type="button" data-print>打印草稿 / PDF</button><button class="primary" type="submit">确认登记</button></div>
    </form>`}</div>`,(body,dlg)=>{
    const q=s=>body.querySelector(s);
    function print(rows,issue,date,draft){
      const stage=document.createElement('div');
      stage.innerHTML=`<section class="dn-sheet"><h2>${issue?'生产领料单':'生产退料单'}${draft?' · 草稿':''}</h2>
        <p>${h(id)} · ${h(date)} · ${h(order.Our_DRI)} · ${issue?'主仓库 → '+h(loc):h(loc)+' → 主仓库'}</p>
        <table class="dn-table" style="width:100%"><thead><tr><th>料号 / 图号</th><th>名称</th><th>批次</th><th>数量</th><th>单位</th></tr></thead>
        <tbody>${rows.map(r=>`<tr><td>${h([r.Item_ID,items.get(r.Item_ID)?.Drawing_Number].filter(Boolean).join(' · '))}</td><td>${name(r.Item_ID)}</td><td>${h(cleanLotTag(r.Lot_Spec_Tag)||'—')}</td><td>${Math.abs(r.Qty_Delta)}</td><td>${h(items.get(r.Item_ID)?.Unit||'pcs')}</td></tr>`).join('')}</tbody></table>
        <footer>仓库签字 ______________　产线签字 ______________</footer></section>`;
      printSheet(stage);
    }
    for(const btn of body.querySelectorAll('[data-reprint]'))btn.onclick=()=>{
      const r=history[+btn.dataset.reprint];
      print(history.filter(x=>x.Movement_Type===r.Movement_Type&&x.Movement_Group_ID===r.Movement_Group_ID&&x.Location_Holder===loc),r.Qty_Delta>0,r.Txn_Date,false);
    };
    if(readOnly)return;
    const form=q('form'),f=form.elements,out=q('output'),op=f.namedItem('op');
    const inputs=()=>[...form.querySelectorAll('[data-take]')];
    const fields=()=>Object.fromEntries(new FormData(form));
    const qty=f.namedItem('qty'),product=f.namedItem('output'),summary=q('[data-plan]');
    const matches=new Map(),manual=q('[data-manual]');
    const recipe=()=>{
      if(!matches.has(product.value))matches.set(product.value,suggestFinish(data,lines,product.value));
      const match=matches.get(product.value);
      return match.kits&&manual.checked?{parts:new Map(),max:0}:match;
    };

    for(const option of op.options){
      option.disabled=option.value==='issue'?lines.every(x=>x.issued>=Number(x.line.Requested_Qty)):
        option.value==='close'?left||!lines.some(x=>x.issued):!left;
    }
    let editedQty=false;
    function draw(){
      summary.hidden=true;
      const issue=op.value==='issue',finish=op.value==='finish',closing=op.value==='close';
      q('[data-output]').hidden=!finish;
      q('[data-manual-wrap]').hidden=true;
      for(const el of q('[data-output]').querySelectorAll('input,select'))el.disabled=!finish;
      q('[data-fill]').hidden=!issue&&op.value!=='return';
      q('[data-fill]').textContent=issue?'恢复最大可领量':'填入全部可退量';q('[data-print]').hidden=!['return','issue'].includes(op.value);
      q('[type=submit]').disabled=false;
      q('[type=submit]').textContent='确认'+labels[op.value];
      out.textContent='';
      q('[data-help]').textContent=({issue:'已按本单待领量和主仓库存预填，可改小数量或清空跳过。',return:'仅退回本单剩余物料，可逐行填写，不要求整套。',loss:'仅从本单产线余额扣减，请填写损耗原因。',finish:'核对实际耗料，确认后从产线扣减，并将产出记入主仓。',close:left?'仍有产线余料，请先完工、退仓或登记损耗。':'结案后不可继续领料。未领齐请填写结案原因。'})[op.value];
      product.required=finish;
      q('[data-lines]').innerHTML=closing?'':lines.map((x,i)=>{
        const remaining=Number(x.line.Requested_Qty)-x.issued;
        if(issue?!remaining:!x.left)return '';
        const lots=[...(issue?x.stock:x.lots)].filter(([,qty])=>qty>0);
        if(!lots.length)return `<p>${name(x.line.Item_ID)} · 主仓暂无可领批次</p>`;
        return lots.map(([tag,n])=>`<label class="prod-row" data-movable="">${grip("移动领退料明细")}<span>${name(x.line.Item_ID)}${cleanLotTag(x.line.Spec_Variant)?' · '+h(cleanLotTag(x.line.Spec_Variant)):''}<small>${tag?'批次 '+h(tag):'常规无批次'} · ${issue?'主仓 '+n+' / 待领 '+remaining:'产线剩余 '+n} ${h(items.get(x.line.Item_ID)?.Unit||'')}</small></span>
          <input type="number" data-take="${i}" data-tag="${h(tag)}" min="0" step="1" max="${issue?Math.min(remaining,n):n}" placeholder="本次数量"></label>`).join('');
      }).join('')||'<p>暂无可操作的物料</p>';
      if(issue)fillAvailable();
      if(finish){
        const cells=inputs().map(el=>{
          const x=lines[+el.dataset.take];
          return `<tr><td>${name(x.line.Item_ID)}<small style="display:block">${h(el.dataset.tag||'常规无批次')} · ${h(items.get(x.line.Item_ID)?.Unit||'')}</small></td>
            <td>${el.max}</td><td><input type="number" data-take="${el.dataset.take}" data-tag="${h(el.dataset.tag)}" min="0" max="${el.max}" step="1" aria-label="生产耗用" style="width:5rem"></td>
            <td data-limit></td><td><input type="number" aria-label="本次退回主仓" data-back-qty min="0" step="1" required style="width:6rem"></td><td data-kept></td></tr>`;
        }).join('');
        q('[data-lines]').innerHTML=`<div class="table-scroll"><table class="dn-table" style="width:100%;min-width:630px"><thead><tr><th>原料 / 批次</th><th>产线现有</th><th>生产耗用</th><th>可退回主仓</th><th>本次退回主仓</th><th>留在产线</th></tr></thead><tbody>${cells}</tbody></table></div>`;
        const match=recipe();
        if(!editedQty&&match.max)qty.value=match.max;
        recalc();
      }
      if(op.value==='return'){
        q('[data-help]').textContent='按已入账的产线余额预填，未确认的完工不扣料。按实际完好数量下调，填 0 跳过。少退部分留在产线，损坏请另行登记损耗。';
        for(const el of inputs()){
          el.value=el.max;
          el.setAttribute('aria-label','本次退仓');
        }
        showReturn();
      }
    }
    function payload(){
      const settlement=op.value==='finish'?{op:'finishReturn',returns:inputs().map(el=>({
        line:lines[+el.dataset.take].line.Order_Line_ID,tag:el.dataset.tag,qty:Number(el.closest('tr').querySelector('[data-back-qty]').value)
      })).filter(x=>x.qty!==0)}:{};
      return {...fields(),...settlement,version:order.Record_Version||1,order:id,items:inputs().filter(el=>Number(el.value)!==0).map(el=>({
        line:lines[+el.dataset.take].line.Order_Line_ID,qty:+el.value,tag:el.dataset.tag
      }))};
    }
    function fillAvailable(){
      const need=lines.map(x=>Number(x.line.Requested_Qty)-x.issued),used=new Map();
      for(const el of inputs()){
        const i=+el.dataset.take,x=lines[i],key=JSON.stringify([x.line.Item_ID,el.dataset.tag]);
        const qty=Math.max(0,Math.floor(Math.min(need[i],x.stock.get(el.dataset.tag)-(used.get(key)||0))));
        el.value=qty||'';need[i]-=qty;used.set(key,(used.get(key)||0)+qty);
      }
    }
    q('[data-fill]').onclick=()=>{
      if(op.value==='issue')fillAvailable();
      if(op.value==='return'){for(const el of inputs())el.value=el.max;showReturn()}
    };
    const batches=()=>inputs().map(el=>({id:lines[+el.dataset.take].line.Item_ID,stock:Number(el.max)}));
    function showReturn(){
      const rest=inputs().filter(el=>Number(el.value)<Number(el.max));
      summary.hidden=false;
      summary.textContent=rest.length?'退仓后仍在产线：'+rest.map(el=>items.get(lines[+el.dataset.take].line.Item_ID)?.Item_Name+' × '+(Number(el.max)-Number(el.value))).join('、')+'。如有损坏，请登记损耗。':'确认后，以上余料将全部退回主仓。';
    }
    function recalc(){
      if(op.value!=='finish')return;
      const {parts}=recipe();
      q('[data-manual-wrap]').hidden=!matches.get(product.value).kits;
      const count=Number(qty.value);
      const {rows}=allocateFinish(parts,Number.isSafeInteger(count)&&count>0?count:0,batches());
      inputs().forEach((el,i)=>{
        el.value=rows[i].used;
        el.readOnly=parts.has(lines[+el.dataset.take].line.Item_ID);
        el.style.background=el.readOnly?'transparent':'';
        el.style.borderColor=el.readOnly?'transparent':'';
      });
      preview(true);
    }
    function preview(reset=false){
      const {parts,max,kit,kits}=recipe(),count=Number(qty.value);
      const remaining=new Map([...parts].map(([k,n])=>[k,n*count]));
      let any=false;
      const kept=[];
      for(const el of inputs()){
        const item=lines[+el.dataset.take].line.Item_ID;
        const used=Number(el.value),left=Math.max(0,Number(el.max)-used);
        remaining.set(item,(remaining.get(item)||0)-used);
        const row=el.closest('tr'),back=row.querySelector('[data-back-qty]');
        row.querySelector('[data-limit]').textContent=left;
        if(reset||back.max!==String(left))back.value=left;
        back.max=left;back.disabled=!left;
        const hold=left-Number(back.value);
        row.querySelector('[data-kept]').textContent=hold<0?'超过上限':hold;
        if(hold>0)kept.push((items.get(item)?.Item_Name||item)+' × '+hold);
        any ||= left>0;
      }
      const missing=[...remaining].filter(([,n])=>n>0);
      const error=!Number.isSafeInteger(count)||count<1?'请填写正整数产出数量':missing.length?'耗料不足：'+missing.map(([k,n])=>(items.get(k)?.Item_Name||k)+' 缺 '+n).join('、'):'';
      qty.setCustomValidity(error);
      const source=manual.checked?'手动模式，请逐项核对实际耗料':kits?'每件按以下材料包各 1 套计算，请核对：'+kits.map(k=>k.Item_Name).join('、'):
        kit?'建议按材料包「'+kit.Item_Name+'」计算，请确认适用于所选产出':parts.size?'按所选产出的 BOM 计算':'没有唯一匹配的配方，请逐项填写实际耗料';
      q('[data-help]').textContent=source+(parts.size?' · 最多可组 '+max+' 套。':'。')+' 可下调退料数量，填 0 保留在产线。';
      const blocked=store.state.mode==='live'&&!(Number(store.state.schemaVersion)>=2.5);
      summary.hidden=false;
      summary.textContent=blocked?'合并登记需要 GAS 2.5，请部署后刷新。':error||(!product.value?'请选择实际入库的半成品或成品。':kept.length?'留在产线：'+kept.join('、')+'。损坏物料请另行登记损耗。':any?'确认后，完工品和所填余料将同时入主仓。':'本次完工后无余料，无需退仓。');
      q('[type=submit]').disabled=blocked||!!error;
      q('[type=submit]').textContent='确认完工入库及余料退仓';
      out.textContent='';
    }
    manual.onchange=()=>{
      if(!manual.checked)return recalc();
      for(const el of inputs()){el.readOnly=false;el.style.background='';el.style.borderColor=''}
      preview();
    };
    q('[data-bom]').onclick=()=>{manual.checked=false;recalc()};
    qty.oninput=()=>{editedQty=true;if(recipe().parts.size)recalc();else preview()};
    product.onchange=()=>{
      manual.checked=false;
      const {max}=recipe();
      if(!editedQty&&max)qty.value=max;
      recalc();
    };
    q('[data-lines]').oninput=()=>{
      if(op.value==='finish')preview();
      if(op.value==='return')showReturn();
    };
    q('[data-print]').onclick=()=>{
      try{const p=payload(),plan=planProduction(data,p,'draft');print(plan.rows.filter(r=>r.Location_Holder===loc),op.value==='issue',p.date,true)}
      catch(e){out.textContent=e.message}
    };
    let previous=op.value;
    op.onchange=()=>{
      if(previous==='finish'&&op.value==='return'&&product.value&&!window.confirm('当前完工尚未入账。直接退料会按完工前的库存计算，确定放弃本次完工填写吗？')){
        op.value=previous;return;
      }
      previous=op.value;
      draw();
    };
    if(lines.every(x=>x.issued===+x.line.Requested_Qty))op.value=left?'finish':'close';

    previous=op.value;
    draw();
    watchImpact(form,data,()=>planProduction(data,payload(),'preview').rows);
    lockFormOnce(form,async(_,requestId)=>{
      try{
        const p=payload();
        planProduction(data,p,'preview');
        const label=p.op==='finishReturn'?(p.returns.length?'完工入库及余料退仓':'完工入库'):labels[p.op];
        await store.mutate('recordProduction',p,label,{requestId});
        dlg.close();toast(label+'成功','success');return true;
      }catch(e){out.textContent=e.message;return false}
    });
  });
}

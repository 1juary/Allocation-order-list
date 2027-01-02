import {stockLabel} from '../stockDimensions.js?v=reserve56';
import {helpDot} from './helpDot.js?v=drawer61';
import {icon} from '../icons.js';
import {availableLots} from '../search.js?v=reserve56';
import {grip} from '../rowMove.js';
import {cleanLotTag, ledgerStamp, MOVEMENT_META} from '../model.js?v=reserve56';
import {thumb,photoButton,ledgerAlbum} from '../photos.js';
import {watchImpact} from '../impact.js';
import {suggestFinish,allocateFinish} from '../finish.js';
import {escapeHtml as h} from '../model.js?v=reserve56';
import {businessDate} from '../dispatch.js?v=reserve56';
import {productionLines,planProduction} from '../production.js?v=reserve56';
import {printSheet} from './deliveryNoteModal.js?v=reserve56';
import {lockFormOnce} from '../submitLock.js';

const labels={issue:'登记领料',supplement:'生产补料',undoReturn:'撤销退料',finish:'生产完工',return:'余料退仓',loss:'登记损耗',close:'生产结案'};
let opening=false;
export async function openProduction(store,open,toast,id){
  if(store.state.mode==='live'){
    if(opening)return;
    opening=true;
    try{
      if(store.state.syncing||!(Number(store.state.schemaVersion)>=3))toast('正在核对生产单和 GAS 版本…','info');
      if(!await store.ensureProductionVersion()){
        toast(store.state.lastError||'未获取到 GAS 版本，请刷新后重试','error');
        return;
      }
    }finally{opening=false}
  }
  const data=store.state.data, order=data.Order_Master.find(o=>o.Order_ID===id);
  if(order?.Order_Category!=='PRODUCTION')return toast('生产单已变化，请重新选择','info');
  const lines=productionLines(data,order), loc=order.Production_Location||'产线仓';
  for(const x of lines)x.stock=new Map(availableLots(data,x.line.Item_ID).map(l=>[l.tag,l.qty]));
  const readOnly=['Done','Cancelled'].includes(order.Status);
  const items=new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
  const name=id=>h(items.get(id)?.Item_Name||id);
  const left=lines.some(x=>x.left>0);
  const history=data.Inventory_Ledger.filter(r=>r.Ref_Order_ID===id&&/^60[1-5]_/.test(r.Movement_Type));
  const upgraded=store.state.mode!=='live'||Number(store.state.schemaVersion)>=3;
  const reversed=new Set(history.map(r=>r.Related_Ledger_ID).filter(Boolean));
  const returns=history.filter(r=>r.Movement_Type==='602_PROD_RETURN'&&r.Location_Holder===loc&&r.Qty_Delta<0&&r.Movement_Group_ID);
  const groups=[...new Set(returns.filter(r=>!reversed.has(r.Ledger_ID)).map(r=>r.Movement_Group_ID))].reverse();
  const lineName=x=>((x.line.Line_Type==='SUPPLEMENT'||(!x.line.Line_Type&&String(x.line.Notes||'').startsWith('【生产补料】')))?'<b class="prod-extra">补料</b> ':'')+name(x.line.Item_ID);
  open('生产管理 · '+id,id+' · '+loc+' · '+(order.Production_Status||'待领料'),`
    <div id="dispatch-editor"><div class="table-scroll" data-history-table><table class="prod-balance prod-history">
    <thead><tr><th>物料 / 规格</th><th>计划</th><th>已领</th><th>组装</th><th>已退</th><th>损耗</th><th>产线剩余</th></tr></thead>
    <tbody>${lines.map(x=>`<tr><td>${thumb(x.line.Item_ID)}${lineName(x)}${cleanLotTag(x.line.Spec_Variant)?' · '+h(cleanLotTag(x.line.Spec_Variant)):''}</td><td>${x.line.Requested_Qty}</td>
      <td>${x.issued}</td><td>${x.used}</td><td>${x.returned}</td><td>${x.lost}</td><td><b>${x.left}</b></td></tr>`).join('')}</tbody></table></div>
    ${readOnly?'':`<form class="form-stack" id="production-form">
      <div class="form-grid"><label class="field"><span>业务 <span data-op-help></span></span><select name="op">${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field">业务日期<input type="date" name="date" required value="${businessDate()}"></label></div>
      <div data-output hidden class="form-grid"><label class="field">完工入主仓<select name="output" data-lookup="item"><option value="">选择半成品或成品</option>${data.Item_Master.filter(i=>['SEMI','FG'].includes(i.Item_Type)&&i.Status!=='Deprecated').map(i=>`<option value="${h(i.Item_ID)}" ${i.Item_ID===order.Output_Item_ID?'selected':''}>${name(i.Item_ID)}</option>`).join('')}</select></label>
      <label class="field">本次完工入主仓数量<input name="qty" required type="number" min="1" step="1" value="1"></label>
      <button type="button" data-bom>按配方重新计算</button></div>
      <div class="callout" data-help></div>
      <div data-manual-wrap hidden><label><input type="checkbox" data-manual> 不按组合材料包计算，手动填写耗用</label></div>
      <div data-return-tools hidden><button type="button" data-keep>全部留在产线</button>
        <button type="button" data-all-back>全部余料退仓</button></div>
      <div data-lines></div><div class="callout" data-plan aria-live="polite" hidden></div>
      <label class="field">备注 / 补料、撤销、损耗或提前结案原因<input name="notes"></label>
      <output aria-live="polite"></output>
      <div class="dialog-actions"><button type="button" data-fill>恢复最大可领量</button>
        <button type="button" data-print>打印草稿 / PDF</button><button class="primary" type="submit">确认登记</button></div>
    </form>`}
    <details><summary>生产流水与单据补打（${history.length} 条流水）</summary>
    ${history.map((r,i)=>`<p>${photoButton(...ledgerAlbum(r))} ${h(ledgerStamp(r))} · ${h(MOVEMENT_META[r.Movement_Type]?.short || r.Source_Channel || r.Movement_Type.slice(0,3))} · ${name(r.Item_ID)}${stockLabel(data,r.Stock_Key??r.Lot_Spec_Tag)?' · '+h(stockLabel(data,r.Stock_Key??r.Lot_Spec_Tag)):''} · ${h(r.Location_Holder)} ${Number(r.Qty_Delta)>0?'+':''}${Number(r.Qty_Delta)}　${h(r.Notes||'')}
      ${r.Location_Holder===loc&&!r.Related_Ledger_ID&&/^60[12]_/.test(r.Movement_Type)?`<button type="button" data-reprint="${i}">补打本批${r.Source_Channel==='生产补料'?'补料':r.Qty_Delta>0?'领料':'退料'}单</button>`:''}${reversed.has(r.Ledger_ID)?' · 已撤销':''}
      ${!readOnly&&upgraded&&groups.includes(r.Movement_Group_ID)&&returns.find(t=>t.Movement_Group_ID===r.Movement_Group_ID)===r?`<button type="button" data-undo="${h(r.Movement_Group_ID)}">撤销本批退料</button>`:''}</p>`).join('')}</details>
    </div>`,(body,dlg)=>{
    const q=s=>body.querySelector(s);
    function print(rows,issue,date,draft){
      const title=rows[0]?.Source_Channel==='生产补料'?'生产补料单':issue?'生产领料单':'生产退料单';
      const stage=document.createElement('div');
      stage.innerHTML=`<section class="dn-sheet"><h2>${title}${draft?' · 草稿':''}</h2>
        <p>${h(id)} · ${h(date)} · ${h(order.Our_DRI)} · ${issue?'主仓库 → '+h(loc):h(loc)+' → 主仓库'}</p>
        <table class="dn-table" style="width:100%"><thead><tr><th>料号 / 图号</th><th>名称</th><th>批次</th><th>数量</th><th>单位</th></tr></thead>
        <tbody>${rows.map(r=>`<tr><td>${h([r.Item_ID,items.get(r.Item_ID)?.Drawing_Number].filter(Boolean).join(' · '))}</td><td>${name(r.Item_ID)}</td><td>${h(stockLabel(data,r.Stock_Key??r.Lot_Spec_Tag)||'—')}</td><td>${Math.abs(r.Qty_Delta)}</td><td>${h(items.get(r.Item_ID)?.Unit||'pcs')}</td></tr>`).join('')}</tbody></table>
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
      option.disabled=option.value==='supplement'?!upgraded||!lines.some(x=>x.issued):
        option.value==='undoReturn'?!upgraded||!groups.length:
        option.value==='issue'?lines.every(x=>x.issued>=Number(x.line.Requested_Qty)):
        option.value==='close'?left||!lines.some(x=>x.issued):!left;
    }
    if(!upgraded)op.closest('.form-grid').insertAdjacentHTML('afterend',
      `<small>当前 /exec 返回 GAS ${h(store.state.schemaVersion)}，补料和撤销需要 3.0。请核对连接配置与正在使用的部署地址。</small>`);
    else if(!lines.some(x=>x.issued))op.closest('.form-grid').insertAdjacentHTML('afterend','<small>首次登记领料后可在本单补料。</small>');
    const area=q('[data-lines]');
    function addSupplement(){
      const row=document.createElement('div');
      row.className='prod-extra-row';
      row.innerHTML=`<select class="prod-material is-placeholder" data-lookup="item" aria-label="补料物料" required><option value="">选择补料物料</option>${data.Item_Master
        .filter(item=>item.Item_Type!=='KIT'&&item.Status!=='Deprecated')
        .map(item=>`<option value="${h(item.Item_ID)}">${name(item.Item_ID)} · ${h(item.Item_ID)}</option>`).join('')}</select>
        <select data-lookup="lot" aria-label="主仓批次" required disabled><option value="">请先选择物料</option></select><input aria-label="补料数量" type="number" min="1" step="1" required placeholder="数量">
        <button type="button" class="ghost-btn sm" aria-label="移除补料明细" title="移除补料明细">${icon("close")}</button>`;
      const [material,lot,amount,remove]=row.children;
      material.onchange=()=>{
        material.classList.toggle('is-placeholder',!material.value);
        const lots=availableLots(data,material.value);
        lot.disabled=!lots.length;
        amount.disabled=!lots.length;
        lot.innerHTML=!material.value?'<option value="">请先选择物料</option>':!lots.length?'<option value="">主仓无库存</option>':
          (lots.length>1?'<option value="">选择批次</option>':'')+lots.map((l,i)=>
            `<option value="${i+1}" data-tag="${h(l.tag)}" data-max="${l.qty}">${h(stockLabel(data,l.tag))} · 可领 ${l.qty} ${h(l.unit)}</option>`).join('');
        lot.onchange();
      };
      lot.onchange=()=>{
        amount.value='';
        amount.max=lot.selectedOptions[0]?.dataset.max||'0';
      };
      amount.disabled=true;
      remove.onclick=()=>{
        row.remove();
        if(!area.querySelector('.prod-extra-row'))addSupplement();
      };
      area.append(row);
    }
    let editedQty=false,finishEdited=false;
    function draw(){
      summary.hidden=true;
      const issue=op.value==='issue',finish=op.value==='finish',closing=op.value==='close';
      q('[data-history-table]').hidden=finish;
      q('[data-return-tools]').hidden=!finish;
      f.namedItem('notes').required=['supplement','undoReturn','loss'].includes(op.value);
      q('[data-output]').hidden=!finish;
      q('[data-manual-wrap]').hidden=true;
      for(const el of q('[data-output]').querySelectorAll('input,select'))el.disabled=!finish;
      q('[data-fill]').hidden=!issue&&op.value!=='return';
      q('[data-fill]').textContent=issue?'恢复最大可领量':'填入全部可退量';q('[data-print]').hidden=!['return','issue'].includes(op.value);
      q('[type=submit]').disabled=false;
      q('[type=submit]').textContent='确认'+labels[op.value];
      out.textContent='';
      q('[data-help]').textContent=({issue:'已按本单待领量和主仓库存预填，可改小数量或清空跳过。',return:'仅退回本单剩余物料，可逐行填写，不要求整套。',loss:'仅从本单产线余额扣减，请填写损耗原因。',finish:'核对实际耗料，确认后从产线扣减，并将产出记入主仓。',close:left?'仍有产线余料，请先完工、退仓或登记损耗。':'结案后不可继续领料。未领齐请填写结案原因。'})[op.value];
      const info=q('[data-help]');
      info.hidden=issue;
      q('[data-op-help]').innerHTML=issue?helpDot(info.textContent):'';
      product.required=finish;
      if(op.value==='supplement'){
        q('[data-help]').textContent='补料会在本单追加明细并从主仓发料。原计划尚未领齐的物料请先登记领料。请填写补料原因。';
        area.innerHTML=`<div class="prod-extra-tools"><strong>补料明细</strong>
          <button type="button" class="sm" data-pick-many=".prod-material">批量选择</button>
          <button type="button" class="sm" data-add-extra>${icon('plus')} 添加一行物料</button></div>
          <div class="prod-extra-head" aria-hidden="true"><span>物料 / 料号</span><span>主仓批次 / 可领量</span><span>补料数量</span></div>`;
        q('[data-add-extra]').onclick=addSupplement;
        addSupplement();
        return;
      }
      if(op.value==='undoReturn'){
        q('[data-help]').textContent='按原批次将整笔退料从主仓恢复至本单产线，保留完工和耗料记录。请填写撤销原因。';
        area.innerHTML=`<label class="field">选择本单退料记录<select name="sourceGroup" data-lookup="group" required><option value="">请选择</option>${groups.map(group=>{
          const rows=returns.filter(r=>r.Movement_Group_ID===group);
          return `<option value="${h(group)}">${h(ledgerStamp(rows[0]))} · ${rows.length} 行 · ${name(rows[0].Item_ID)} · ${h(group.slice(-8))}</option>`;
        }).join('')}</select></label><div data-undo-list></div>`;
        f.sourceGroup.onchange=()=>{
          q('[data-undo-list]').innerHTML=returns.filter(r=>r.Movement_Group_ID===f.sourceGroup.value)
            .map(r=>`<p>${name(r.Item_ID)} · ${h(stockLabel(data,r.Stock_Key??r.Lot_Spec_Tag))} × ${-r.Qty_Delta}</p>`).join('');
        };
        return;
      }
      area.innerHTML=closing||finish?'':lines.map((x,i)=>{
        const remaining=Number(x.line.Requested_Qty)-x.issued;
        if(issue?!remaining:!x.left)return '';
        const lots=[...(issue?x.stock:x.lots)].filter(([,qty])=>qty>0);
        if(!lots.length)return `<p>${name(x.line.Item_ID)} · 主仓暂无可领批次</p>`;
        return lots.map(([tag,n])=>`<label class="prod-row" data-movable="">${grip("移动领退料明细")}<span>${name(x.line.Item_ID)}${cleanLotTag(x.line.Spec_Variant)?' · '+h(cleanLotTag(x.line.Spec_Variant)):''}<small>${h(stockLabel(data,tag))} · ${issue?'主仓 '+n+' / 待领 '+remaining:'产线剩余 '+n} ${h(items.get(x.line.Item_ID)?.Unit||'')}</small></span>
          <input type="number" data-take="${i}" data-tag="${h(tag)}" min="0" step="1" max="${issue?Math.min(remaining,n):n}" placeholder="本次数量"></label>`).join('');
      }).join('')||'<p>暂无可操作的物料</p>';
      // Never silently split a production issue across different configurations.
      if(issue&&lines.every(x=>[...x.stock.values()].filter(n=>n>0).length<=1))fillAvailable();
      if(finish){
        const cells=lines.map((x,i)=>{
          const lots=[...x.lots].filter(([,n])=>n>0);
          const historyCells=[x.line.Requested_Qty,x.issued,x.used,x.returned,x.lost]
            .map(n=>`<td rowspan="${lots.length||1}">${n}</td>`).join('');
          const title=`<td>${lineName(x)}<small>${h(x.line.Item_ID)} · ${h(x.line.Spec_Variant||'')}</small></td>`;
          if(!lots.length)return `<tr>${title}${historyCells}<td>0</td><td colspan="4">本单暂无余料</td></tr>`;
          return lots.map(([tag,n],j)=>`<tr><td>${lineName(x)}
            <small>${h(x.line.Item_ID)} · ${h(stockLabel(data,tag))} · ${h(items.get(x.line.Item_ID)?.Unit||'pcs')}</small></td>
            ${j===0?historyCells:''}<td>${n}</td>
            <td><input type="number" data-take="${i}" data-tag="${h(tag)}" min="0" max="${n}" step="1" aria-label="生产耗用"></td>
            <td data-limit></td><td><input type="number" aria-label="本次退回主仓" data-back-qty min="0" step="1" required></td>
            <td data-kept></td></tr>`).join('');
        }).join('');
        area.innerHTML=`<div class="table-scroll"><table class="prod-balance">
          <thead><tr><th>物料 / 批次</th><th>计划</th><th>累计已领</th><th>累计耗用</th><th>累计已退</th><th>损耗</th>
          <th>产线现有</th><th>本次耗用</th><th>可退数量</th><th>本次退回主仓</th><th>产线结余</th></tr></thead>
          <tbody>${cells}</tbody></table></div>`;
        const match=recipe();
        if(!editedQty&&match.max)qty.value=match.max;
        recalc();
      }
      if(op.value==='return'){
        q('[data-op-help]').innerHTML=helpDot('按本单已入账余额填写实际退料数量，可逐行填写，填 0 跳过。');
        info.textContent='少退部分留在产线，损坏请另行登记损耗。';
        for(const el of inputs()){
          el.value='0';
          el.setAttribute('aria-label','本次退仓');
        }
        showReturn();
      }
    }
    function payload(){
      if(op.value==='supplement'){
        const items=Array.from(area.querySelectorAll('.prod-extra-row'),row=>{
          const [material,lot,amount]=row.children;
          return {item:material.value,tag:lot.selectedOptions[0]?.dataset.tag,qty:Number(amount.value)};
        });
        return {...fields(),version:order.Record_Version||1,order:id,items};
      }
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
      if(op.value==='finish')finishEdited=true;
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
        if(reset||back.max!==String(left))back.value='0';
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
      q('[data-help]').textContent=source+(parts.size?' · 最多可组 '+max+' 套。':'。')+' 默认留在产线。重新计算会清零退料数量。';
      const blocked=store.state.mode==='live'&&!(Number(store.state.schemaVersion)>=2.5);
      summary.hidden=false;
      summary.textContent=blocked?'合并登记需要 GAS 2.5，请部署后刷新。':error||(!product.value?'请选择实际入库的半成品或成品。':kept.length?'留在产线：'+kept.join('、')+'。损坏物料请另行登记损耗。':any?'确认后，完工品和所填余料将同时入主仓。':'本次完工后无余料，无需退仓。');
      q('[type=submit]').disabled=blocked||!!error;
      const hasReturn=inputs().some(el=>Number(el.closest('tr').querySelector('[data-back-qty]').value)>0);
      q('[type=submit]').textContent=!hasReturn?'确认完工入库':kept.length?'确认完工入库并退料':'确认完工入库并清退余料';
      out.textContent='';
    }
    function setReturns(all){
      for(const el of area.querySelectorAll('[data-back-qty]'))el.value=all?el.max:'0';
      preview();
    }
    q('[data-keep]').onclick=()=>{if(op.value==='finish')finishEdited=true;setReturns(false)};
    q('[data-all-back]').onclick=()=>{if(op.value==='finish')finishEdited=true;setReturns(true)};
    manual.onchange=()=>{
      if(op.value==='finish')finishEdited=true;
      if(!manual.checked)return recalc();
      for(const el of inputs()){el.readOnly=false;el.style.background='';el.style.borderColor=''}
      preview(true);
    };
    q('[data-bom]').onclick=()=>{finishEdited=true;manual.checked=false;recalc()};
    qty.oninput=()=>{editedQty=true;if(op.value==='finish')finishEdited=true;if(recipe().parts.size)recalc();else preview(true)};
    product.onchange=()=>{
      if(op.value==='finish')finishEdited=true;
      manual.checked=false;
      const {max}=recipe();
      if(!editedQty&&max)qty.value=max;
      recalc();
    };
    q('[data-lines]').oninput=()=>{
      if(op.value==='finish'){finishEdited=true;preview()}
      if(op.value==='return')showReturn();
    };
    q('[data-print]').onclick=()=>{
      try{const p=payload(),plan=planProduction(data,p,'draft');print(plan.rows.filter(r=>r.Location_Holder===loc),op.value==='issue',p.date,true)}
      catch(e){out.textContent=e.message}
    };
    let previous=op.value;
    op.onchange=()=>{
      if(previous==='finish'&&finishEdited&&op.value!=='finish'&&!window.confirm('本次完工填写尚未提交。切换后将放弃本次填写，确定继续吗？')){
        op.value=previous;return;
      }
      previous=op.value;
      finishEdited=false;
      draw();
    };
    for(const btn of body.querySelectorAll('[data-undo]'))btn.onclick=()=>{
      op.value='undoReturn';
      previous=op.value;
      draw();
      f.sourceGroup.value=btn.dataset.undo;
      f.sourceGroup.dispatchEvent(new Event('change',{bubbles:true}));
      f.namedItem('notes').focus();
    };
    if(lines.every(x=>x.issued===+x.line.Requested_Qty))op.value=left?'finish':'close';

    previous=op.value;
    draw();
    watchImpact(form,data,()=>planProduction(data,payload(),'preview').rows);
    lockFormOnce(form,async(_,requestId)=>{
      try{
        const p=payload();
        const plan=planProduction(data,p,'preview');
        if(p.op==='close'&&!window.confirm(`确认结案 ${id}？结案后将无法继续补料或撤销退料。`))return false;
        const transfers=plan.rows.filter(r=>r.Location_Holder===loc&&r.Movement_Type==='602_PROD_RETURN');
        if(transfers.length){
          const undo=p.op==='undoReturn';
          const action=undo?'撤销整批退料，主仓 → 本单产线':'确认实物已退回，产线 → 主仓';
          const details=transfers.map(r=>`${items.get(r.Item_ID)?.Item_Name||r.Item_ID} · ${stockLabel(data,r.Stock_Key??r.Lot_Spec_Tag)} × ${Math.abs(r.Qty_Delta)} ${items.get(r.Item_ID)?.Unit||''}`);
          const produced=p.op==='finishReturn'?`完工入库：${items.get(p.output)?.Item_Name} × ${p.qty}\n`:'';
          if(!window.confirm(`${id} · ${action}？\n${produced}${details.join('\n')}`))return false;
        }
        const label=p.op==='finishReturn'?(p.returns.length?'完工入库及余料退仓':'完工入库'):labels[p.op];
        await store.mutate('recordProduction',p,label,{requestId});
        dlg.close();toast(label+'成功','success');return true;
      }catch(e){out.textContent=e.message;return false}
    });
  });
}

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
    <thead><tr><th>物料 / 规格</th><th>计划</th><th>已领</th><th>已耗</th><th>已退</th><th>损耗</th><th>产线剩余</th></tr></thead>
    <tbody>${lines.map(x=>`<tr><td>${name(x.line.Item_ID)} · ${h(x.line.Spec_Variant||'标准版')}</td><td>${x.line.Requested_Qty}</td>
      <td>${x.issued}</td><td>${x.used}</td><td>${x.returned}</td><td>${x.lost}</td><td><b>${x.left}</b></td></tr>`).join('')}</tbody></table></div>
    <details><summary>生产流水与单据补打（${history.length} 条流水）</summary>
    ${history.map((r,i)=>`<p>${h(r.Txn_Date)} · ${h(r.Source_Channel)} ${h(r.Movement_Type.slice(0,3))} · ${name(r.Item_ID)} · ${h(r.Lot_Spec_Tag)} · ${h(r.Location_Holder)} ${Number(r.Qty_Delta)>0?'+':''}${Number(r.Qty_Delta)}　${h(r.Notes||'')}
      ${r.Location_Holder===loc&&/^60[12]_/.test(r.Movement_Type)?`<button type="button" data-reprint="${i}">补打本批${r.Qty_Delta>0?'领料':'退料'}单</button>`:''}</p>`).join('')}</details>
    ${readOnly?'':`<form class="form-stack" id="production-form">
      <div class="form-grid"><label class="field">业务<select name="op">${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="field">业务日期<input type="date" name="date" required value="${businessDate()}"></label></div>
      <div data-output hidden class="form-grid"><label class="field">完工入主仓<select name="output" data-lookup="item"><option value="">选择半成品或成品</option>${data.Item_Master.filter(i=>['SEMI','FG'].includes(i.Item_Type)&&i.Status!=='Deprecated').map(i=>`<option value="${h(i.Item_ID)}" ${i.Item_ID===order.Output_Item_ID?'selected':''}>${name(i.Item_ID)}</option>`).join('')}</select></label>
      <label class="field">产出数量<input name="qty" type="number" min="1" step="1" value="1"></label>
      <label class="field">产出批次<input name="tag" data-suggest="tag" value="标准版"></label>
      <button type="button" data-bom>按 BOM 填入耗料</button></div>
      <div class="callout" data-help></div><div data-lines></div>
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
        <table class="dn-table" style="width:100%"><thead><tr><th>料号</th><th>名称</th><th>批次</th><th>数量</th><th>单位</th></tr></thead>
        <tbody>${rows.map(r=>`<tr><td>${h(items.get(r.Item_ID)?.Part_Number||r.Item_ID)}</td><td>${name(r.Item_ID)}</td><td>${h(r.Lot_Spec_Tag)}</td><td>${Math.abs(r.Qty_Delta)}</td><td>${h(items.get(r.Item_ID)?.Unit||'pcs')}</td></tr>`).join('')}</tbody></table>
        <footer>仓库签字 ______________　产线签字 ______________</footer></section>`;
      printSheet(stage);
    }
    for(const btn of body.querySelectorAll('[data-reprint]'))btn.onclick=()=>{
      const r=history[+btn.dataset.reprint];
      print(history.filter(x=>x.Movement_Group_ID===r.Movement_Group_ID&&x.Location_Holder===loc),r.Qty_Delta>0,r.Txn_Date,false);
    };
    if(readOnly)return;
    const form=q('form'),f=form.elements,out=q('output'),op=f.namedItem('op');
    const inputs=()=>[...form.querySelectorAll('[data-take]')];
    const fields=()=>Object.fromEntries(new FormData(form));
    function draw(){
      const issue=op.value==='issue',finish=op.value==='finish',closing=op.value==='close';
      q('[data-output]').hidden=!finish;
      for(const el of q('[data-output]').querySelectorAll('input,select'))el.disabled=!finish;
      q('[data-fill]').hidden=!issue;q('[data-print]').hidden=!['return','issue'].includes(op.value);
      q('[type=submit]').textContent='确认'+labels[op.value];
      out.textContent='';
      q('[data-help]').textContent=({issue:'已按本单待领量和主仓库存预填，可改小数量或清空跳过。',return:'仅退回本单剩余物料，可逐行填写，不要求整套。',loss:'仅从本单产线余额扣减，请填写损耗原因。',finish:'核对实际耗料，确认后从产线扣减，并将产出记入主仓。',close:left?'仍有产线余料，请先完工、退仓或登记损耗。':'结案后不可继续领料。未领齐请填写结案原因。'})[op.value];
      q('[data-lines]').innerHTML=closing?'':lines.map((x,i)=>{
        const remaining=Number(x.line.Requested_Qty)-x.issued;
        if(issue?!remaining:!x.left)return '';
        const lots=[...(issue?x.stock:x.lots)].filter(([,qty])=>qty>0);
        if(!lots.length)return `<p>${name(x.line.Item_ID)} · 主仓暂无可领批次</p>`;
        return lots.map(([tag,n])=>`<label class="prod-row"><span>${name(x.line.Item_ID)} · ${h(x.line.Spec_Variant||'')}<small>批次 ${h(tag)} · ${issue?'主仓 '+n+' / 待领 '+remaining:'产线剩余 '+n} ${h(items.get(x.line.Item_ID)?.Unit||'')}</small></span>
          <input type="number" data-take="${i}" data-tag="${h(tag)}" min="0" step="1" max="${issue?Math.min(remaining,n):n}" placeholder="本次数量"></label>`).join('');
      }).join('')||'<p>暂无可操作的物料</p>';
      if(issue)fillAvailable();
    }
    function payload(){
      return {...fields(),version:order.Record_Version||1,order:id,items:inputs().filter(el=>Number(el.value)!==0).map(el=>({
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
    q('[data-fill]').onclick=fillAvailable;
    q('[data-bom]').onclick=()=>{
      const p=fields(),need=new Map();
      for(const r of data.BOM_Recipe.filter(r=>r.Parent_Item_ID===p.output&&r.Supply_Mode!=='SUPPLIER'&&String(r.Is_Optional).toLowerCase()!=='true')){
        need.set(r.Child_Item_ID,(need.get(r.Child_Item_ID)||0)+Number(r.Qty_Per_Unit)*Number(p.qty));
      }
      if(!need.size){out.textContent='无可用必选配方，请手填实际耗料';return}
      for(const el of inputs()){
        const id=lines[+el.dataset.take].line.Item_ID,n=need.get(id)||0;
        const take=Math.min(n,+el.max);el.value=take||'';need.set(id,n-take);
      }
      const missing=[...need].filter(([,n])=>n>0);
      out.textContent=missing.length?'未配齐，请先补料或核实实际用量：'+missing.map(([id,n])=>id+' 缺 '+n).join('、'):'已按当前必选配方填入，请核对实际用量';
    };
    q('[data-print]').onclick=()=>{
      try{const p=payload(),plan=planProduction(data,p,'draft');print(plan.rows.filter(r=>r.Location_Holder===loc),op.value==='issue',p.date,true)}
      catch(e){out.textContent=e.message}
    };
    op.onchange=draw;
    if(lines.every(x=>x.issued===+x.line.Requested_Qty))op.value=left?'finish':'close';
    draw();
    lockFormOnce(form,async(_,requestId)=>{
      try{
        const p=payload();
        planProduction(data,p,'preview');
        await store.mutate('recordProduction',p,labels[p.op],{requestId});
        dlg.close();toast(labels[p.op]+'成功','success');return true;
      }catch(e){out.textContent=e.message;return false}
    });
  });
}

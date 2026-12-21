import {escapeHtml as h} from '../model.js';
import {businessDate} from '../dispatch.js';
import {printSheet} from './deliveryNoteModal.js';

export function issueNotes(data,o){
  const items=new Map(data.Item_Master.map(i=>[i.Item_ID,i]));
  const loc=o.Production_Location||'产线仓';
  const notes=[],groups=new Map();
  const row=(id,tag,n,date)=>{
    const i=items.get(id);
    return [i?.Part_Number||id,i?.Item_Name||id,tag||'—',String(n),i?.Unit||'pcs',date||'—'];
  };
  const actual=[];
  for(const r of data.Inventory_Ledger){
    if(r.Ref_Order_ID!==o.Order_ID||r.Movement_Type!=='601_PROD_ISSUE'||r.Location_Holder!==loc||Number(r.Qty_Delta)<=0)continue;
    const key=r.Movement_Group_ID||r.Ledger_ID;
    if(!groups.has(key))groups.set(key,[]);
    const line=row(r.Item_ID,r.Lot_Spec_Tag,r.Qty_Delta,r.Txn_Date);
    groups.get(key).push(line);actual.push(line);
  }
  if(actual.length){
    notes.push({title:'实际领料汇总',rows:actual});
    let seq=0;
    for(const [key,rows] of groups)notes.push({title:'第 '+(++seq)+' 批 · '+rows[0][5],key,rows});
  }
  if(!['Done','Cancelled'].includes(o.Status)){
    const pending=data.Order_Line.filter(l=>l.Order_ID===o.Order_ID&&l.Line_Status!=='Cancelled'&&+l.Requested_Qty>Number(l.Fulfilled_Qty||0));
    if(pending.length)notes.push({title:'待领计划（未出库）',planned:true,rows:pending.map(l=>row(l.Item_ID,l.Spec_Variant,+l.Requested_Qty-Number(l.Fulfilled_Qty||0),l.Planned_Date))});
  }
  return notes;
}

export function openIssueNote(data,open,ids){
  const orders=ids.map(id=>data.Order_Master.find(o=>o.Order_ID===id&&o.Order_Category==='PRODUCTION')).filter(Boolean);
  if(!orders.length)return;
  open('产线领料','领料单 PDF',`<div id="dispatch-editor">
    <div class="form-grid"><label class="field">领料单<select id="issue-order">${orders.map((o,i)=>`<option value="${i}">${h(o.Order_ID)} · ${h(o.Project_ID)} · ${h(o.Our_DRI)} · ${h(o.Purpose_Background||'')}</option>`).join('')}</select></label>
    <label class="field">单据内容<select id="issue-kind"></select></label></div>
    <div class="dialog-actions"><span class="muted spacer">仅生成单据，不修改库存</span><button type="button" data-paper-print>打印</button><button type="button" class="primary" data-pdf-save>下载 PDF</button></div>
    <div data-paper-preview style="background:#e8edf3;padding:12px;display:grid;gap:14px"></div></div>`,body=>{
    const q=s=>body.querySelector(s),order=q('#issue-order'),kind=q('#issue-kind'),stage=q('[data-paper-preview]');
    const download=q('[data-pdf-save]'),print=q('[data-paper-print]');
    let notes,pages,filename;
    function draw(){
      const o=orders[order.value],note=notes[kind.value];
      download.disabled=print.disabled=!note;
      if(!note){stage.textContent='当前单据没有可打印的领料记录。';return}
      filename='领料单_'+o.Order_ID+'_'+note.title.replace(/[\\/:*?"<>|]/g,'-');
      pages=renderPages(o,note);
      stage.replaceChildren(...pages);
    }
    order.onchange=()=>{
      notes=issueNotes(data,orders[order.value]);
      kind.innerHTML=notes.map((n,i)=>`<option value="${i}">${h(n.title)} · ${n.rows.length} 行</option>`).join('');
      draw();
    };
    kind.onchange=draw;
    order.onchange();
    download.onclick=()=>{
      const url=URL.createObjectURL(issuePdf(pages));
      const a=document.createElement('a');a.href=url;a.download=filename+'.pdf';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    };
    print.onclick=async()=>{
      const container=document.createElement('div');
      container.innerHTML=pages.map(c=>`<section class="dn-sheet"><img style="width:100%;display:block" src="${c.toDataURL('image/jpeg',.96)}"></section>`).join('');
      await Promise.all([...container.querySelectorAll('img')].map(img=>img.decode()));
      printSheet(container);
    };
  });
}

// Lay out once so the preview, download and printed sheets use identical Chinese glyphs.
function renderPages(o,note){
  const pages=[],widths=[42,142,214,134,66,54,94];
  let ctx,y;
  function font(size,bold=false){ctx.font=(bold?'600 ':'')+size+'px "Microsoft YaHei", "PingFang SC", sans-serif'}
  function lines(value,width){
    const result=[];let line='';
    for(const ch of String(value||'—')){
      if(ch==='\n'||ctx.measureText(line+ch).width>width){result.push(line);line=''}
      if(ch!=='\n')line+=ch;
    }
    return [...result,line];
  }
  function cells(parts,height,head=false){
    let x=40;
    if(head){ctx.fillStyle='#e8eff8';ctx.fillRect(x,y,746,height)}
    ctx.fillStyle='#12263d';ctx.strokeStyle='#8594a6';
    parts.forEach((part,i)=>{
      ctx.strokeRect(x,y,widths[i],height);
      part.forEach((s,k)=>ctx.fillText(s,x+7,y+height/2+(k-(part.length-1)/2)*19,widths[i]-14));
      x+=widths[i];
    });
    y+=height;
  }
  function start(continued=false){
    const c=document.createElement('canvas');c.width=1652;c.height=2336;c.style.width='100%';pages.push(c);
    ctx=c.getContext('2d');ctx.scale(2,2);ctx.fillStyle='white';ctx.fillRect(0,0,826,1168);ctx.fillStyle='#12263d';ctx.textBaseline='middle';
    font(27,true);ctx.fillText('生产领料单',40,62);
    font(16,true);ctx.fillText(note.title,245,62,305);ctx.fillText(o.Order_ID,560,62,225);
    ctx.fillRect(40,90,746,2);font(15);
    ctx.fillText('项目  '+(o.Project_ID||'—')+'    阶段  '+(o.Stage||'—')+'    负责人  '+(o.Our_DRI||'—'),40,119,500);
    ctx.fillText('制单日期  '+businessDate(),583,119);
    ctx.fillText('主仓库  →  '+(o.Production_Location||'产线仓'),40,150,310);
    ctx.fillText(note.key?'领料批次  '+note.key:note.planned?'按待领数量备料，未登记出库':'按实际领用数量列示，不扣减后续退料',360,150,426);
    y=180;
    if(continued)return;
    if(pages.length===1){
      for(const s of lines('用途  '+(o.Purpose_Background||'—'),740)){
        if(y>940){start(true)}
        ctx.fillText(s,40,y);y+=21;
      }
      y+=12;
    }
    font(14,true);cells(['序号','料号','物料名称',note.planned?'规格':'批次',note.planned?'待领':'实领','单位',note.planned?'计划日期':'领料日期'].map(x=>[x]),37,true);font(14);
  }
  start();
  note.rows.forEach((row,i)=>{
    const parts=[i+1,...row].map((v,k)=>lines(v,widths[k]-14));
    while(parts.some(a=>a.length)){
      const count=Math.min(36,Math.max(...parts.map(a=>a.length))),height=count*19+19;
      if(y+height>1030)start();
      cells(parts.map(a=>a.splice(0,count)),height);
    }
  });
  pages.forEach((page,i)=>{
    ctx=page.getContext('2d');font(15);
    ctx.fillText('仓库发料签字 ______________      产线领料签字 ______________      日期 ______________',40,1080,746);
    font(13);ctx.fillText('第 '+(i+1)+' / '+pages.length+' 页',700,1122);
  });
  return pages;
}

// A4 PDF with one JPEG image per page. Offsets are byte counts, including binary streams.
export function issuePdf(pages){
  const chunks=[],offsets=[0],enc=new TextEncoder();
  let size=0;
  function add(s){const b=typeof s==='string'?enc.encode(s):s;chunks.push(b);size+=b.length}
  function obj(n,s){offsets[n]=size;add(n+' 0 obj\n'+s+'\nendobj\n')}
  add('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  pages.forEach((c,i)=>{
    const n=i*3+3,cmd='q 595 0 0 842 0 0 cm /Img Do Q';
    obj(n,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img ${n+2} 0 R >> >> /Contents ${n+1} 0 R >>`);
    obj(n+1,`<< /Length ${cmd.length} >>\nstream\n${cmd}\nendstream`);
    const bytes=Uint8Array.from(atob(c.toDataURL('image/jpeg',.96).split(',')[1]),ch=>ch.charCodeAt(0));
    offsets[n+2]=size;
    add(`${n+2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
    add(bytes);add('\nendstream\nendobj\n');
  });
  const start=size;
  add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const off of offsets.slice(1))add(String(off).padStart(10,'0')+' 00000 n \n');
  add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(chunks,{type:'application/pdf'});
}

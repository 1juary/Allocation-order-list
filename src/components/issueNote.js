import {escapeHtml as h} from '../model.js';
import {businessDate,dispatchTotals} from '../dispatch.js';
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
      container.innerHTML=pages.map(c=>`<section class="dn-sheet issue-a4"><img style="width:100%;display:block" src="${c.toDataURL('image/jpeg',.96)}"></section>`).join('');
      await Promise.all([...container.querySelectorAll('img')].map(img=>img.decode()));
      printSheet(container);
    };
  });
}

// Lay out once so the preview, download and printed sheets use identical Chinese glyphs.
function renderPages(o,note){
  // A4 at 100 layout units per inch. Keep 12 mm margins inside the image.
  const pages=[],widths=[52,115,276,165,122],x=48,w=730;
  const canvas=()=>{const c=document.createElement('canvas');c.width=1652;c.height=2336;c.style.cssText='width:100%;box-shadow:0 2px 8px #1523321a';return c};
  let ctx=canvas().getContext('2d'),y;
  const font=(size,bold)=>{ctx.font=(bold?'600 ':'')+size+'px "Microsoft YaHei UI","Microsoft YaHei","PingFang SC",sans-serif'};
  function text(str,left,top,size=15,bold=false,align='left',limit=w,color='#222'){
    font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';
    ctx.fillText(String(str||'—'),left,top,limit);
  }
  function rule(top,left=x,right=x+w,weight=1,color='#555'){
    ctx.fillStyle=color;ctx.fillRect(left,top,right-left,weight);
  }
  function wrap(value,width,size){
    font(size,false);
    const result=[];let part='';
    for(const ch of String(value||'—').replaceAll('\r','')){
      if(ch==='\n'||ctx.measureText(part+ch).width>width){result.push(part);part=''}
      if(ch!=='\n')part+=ch;
    }
    return [...result,part];
  }
  function cell(left,width,height,shade){
    if(shade){ctx.fillStyle='#eee';ctx.fillRect(left,y,width,height)}
    ctx.strokeStyle='#575757';ctx.lineWidth=1;ctx.strokeRect(left,y,width,height);
  }
  function header(){
    const c=pages.length?canvas():ctx.canvas;
    pages.push(c);ctx=c.getContext('2d');ctx.scale(2,2);
    ctx.fillStyle='white';ctx.fillRect(0,0,826,1168);
    ctx.save();ctx.translate(126,82);ctx.rotate(-Math.PI/30);
    ctx.strokeStyle='#b52c28';ctx.lineWidth=2;ctx.strokeRect(-75,-20,150,40);
    ctx.lineWidth=1;ctx.strokeRect(-71,-16,142,32);
    text('仅供内部参考',0,0,18,true,'center',130,'#b52c28');ctx.restore();
    text('生 产 领 料 单',413,80,29,true,'center');
    text(note.planned?'待领计划':note.key?'分批领料':'实领汇总',778,68,16,true,'right');
    text('制单日期  '+businessDate(),778,94,14,false,'right');
    rule(120,x,x+w,2,'#222');
    text('单号  ·  '+o.Order_ID,x,144,15,true);

    const meta=(label,value,l,t)=>{
      text(label,l,t,14,false,'left',70,'#555');
      text(value,l+80,t,15,false,'left',265);
    };
    meta('发料仓位','主仓库',x,180);meta('领料仓位',o.Production_Location||'产线仓',428,180);
    meta('项目 / 阶段',[o.Project_ID,o.Stage].filter(Boolean).join(' / '),x,210);
    meta('负责人',o.Our_DRI,428,210);
    y=240;
  }
  function tableHead(){
    cell(x,w,32,true);
    text([o.Project_ID,o.Order_ID,note.title].filter(Boolean).join('   ·   '),413,y+16,15,true,'center',710);
    y+=32;
    let l=x;
    ['序号',note.planned?'计划日期':'领料日期','物料名称 / 料号',note.planned?'规格':'批次',note.planned?'待领数量':'实领数量'].forEach((label,k)=>{
      cell(l,widths[k],34,true);text(label,l+widths[k]/2,y+17,15,true,'center');l+=widths[k];
    });
    y+=34;
  }
  const total=rows=>dispatchTotals(rows.map(r=>({qty:Number(r[3]),unit:r[4]})));
  function footer(rows,last){
    const top=y+28;
    text((last?'全单合计':'本页小计')+'  ·  '+total(last?note.rows:rows),x,top,16,true,'left',710);
    text(note.planned?'按待领数量备料，本单尚未登记出库。':'按实际领料数量列示，后续退料另计。',x,top+31,14,false,'left',w,'#555');
    text('备注',x,top+72,15);
    rule(top+81,100,778,1,'#888');
    ['仓库发料','仓管核对','产线签收'].forEach((label,i)=>{
      const l=x+i*252;
      text(label,l,top+139,15,true);
      rule(top+149,l+74,l+226);
    });
  }
  header();
  const desc=wrap(o.Purpose_Background,644,15);
  if(note.key)desc.push(...wrap('领料批次  '+note.key,644,15));
  desc.forEach((s,i)=>{
    if(y>1040)header();
    if(!i)text('用途',x,y,14,false,'left',72,'#555');
    text(s,x+80,y,15,false,'left',644);y+=21;
  });
  y+=9;
  const rows=[];
  note.rows.forEach((r,i)=>{
    const material=[...wrap(r[1],254,15).map(t=>[t,15]),...wrap(r[0],254,13).map(t=>[t,13])];
    const spec=wrap(r[2],145,14);
    while(material.length||spec.length){
      const first=material.splice(0,28),second=spec.splice(0,28);
      rows.push({r,i,first,second,end:!material.length&&!spec.length,height:Math.max(2,first.length,second.length)*19+14});
    }
  });
  const bottom=927;
  // Use denser spacing only when it saves a page.
  const pageCount=padding=>{
    let end=y+66,count=1;
    for(const row of rows){
      const height=row.height-14+padding;
      if(end+height>bottom){count++;end=306}
      end+=height;
    }
    return count;
  };
  const target=pageCount(4);
  const padding=[14,10,8,6,4].find(p=>pageCount(p)===target);
  for(const row of rows)row.height+=padding-14;
  if(y+66+rows[0].height>bottom)header();
  tableHead();
  let batch=[];
  rows.forEach(({r,i,first,second,end,height},index)=>{
    // Keep the last two normal rows together instead of leaving a single orphan.
    const reserve=index===rows.length-2&&height+rows[index+1].height<=bottom-306?rows[index+1].height:0;
    if(y+height>bottom||(batch.length>1&&y+height+reserve>bottom)){
      footer(batch,false);header();tableHead();batch=[];
    }
    let l=x;
    widths.forEach((width,k)=>{
      cell(l,width,height,false);
      const mid=y+height/2;
      if(k===0)text(i+1,l+width/2,mid,14,false,'center',width-8);
      if(k===1)text(r[5],l+width/2,mid,14,false,'center',width-10);
      if(k===2)first.forEach(([s,size],j)=>text(s,l+10,mid+(j-(first.length-1)/2)*19,size,false,'left',width-20,size===13?'#555':'#222'));
      if(k===3)second.forEach((s,j)=>text(s,l+10,mid+(j-(second.length-1)/2)*19,14,false,'left',width-20));
      if(k===4&&end)text(r[3]+' '+r[4],l+width/2,mid,16,true,'center',width-14);
      l+=width;
    });
    y+=height;
    if(end)batch.push(r);
  });
  footer(batch,true);
  pages.forEach((c,i)=>{
    ctx=c.getContext('2d');

    text('第 '+(i+1)+' / '+pages.length+' 页',778,144,14,false,'right');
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

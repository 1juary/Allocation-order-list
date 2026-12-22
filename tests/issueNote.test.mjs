import test from 'node:test';
import assert from 'node:assert/strict';
import {issueGroups,renderPages,issueNotes,issuePdf,issueEligibility} from '../src/components/issueNote.js';

test('issue PDFs count only received production issues, preserve batches and separate pending demand',()=>{
 const o={Order_ID:'O',Status:'Partial'};
 const move={Ref_Order_ID:'O',Movement_Type:'601_PROD_ISSUE',Item_ID:'A',Location_Holder:'产线仓',Qty_Delta:2,Movement_Group_ID:'G1'};
 const data={Item_Master:[{Item_ID:'A',Item_Name:'板卡'}],Order_Line:[{Order_ID:'O',Item_ID:'A',Requested_Qty:6,Fulfilled_Qty:3}],
 Inventory_Ledger:[move,{...move,Qty_Delta:-2,Location_Holder:'主仓库'},{...move,Qty_Delta:1,Movement_Group_ID:'G2'},
 {...move,Ref_Order_ID:'other'},{...move,Movement_Type:'602_PROD_RETURN',Qty_Delta:-1}]};
 const before=JSON.stringify(data);
 const notes=issueNotes(data,o);
 assert.deepEqual(notes.map(n=>n.rows.map(r=>r[3])),[['2','1'],['2'],['1'],['3']]);
 assert.ok(notes[3].planned);
 assert.equal(issueNotes(data,{...o,Status:'Done'}).length,3);
 assert.equal(JSON.stringify(data),before);
 assert.equal(issueNotes({...data,Inventory_Ledger:[]},o)[0].planned,true);
});
test('PDF cross-reference offsets include binary bytes on every page',async()=>{
 const page={width:10,height:10,toDataURL:()=> 'data:image/jpeg;base64,/9j/2Q=='};
 const pdf=issuePdf([page,page]);
 const s=Buffer.from(await pdf.arrayBuffer()).toString('latin1');
 assert.ok(s.startsWith('%PDF-1.4')&&s.includes('/Count 2'));
 const pos=Number(s.match(/startxref\n(\d+)/)[1]);
 assert.equal(s.slice(pos,pos+4),'xref');
 s.slice(pos).split('\n').slice(3,11).forEach((line,i)=>assert.ok(s.slice(Number(line.slice(0,10))).startsWith((i+1)+' 0 obj')));
});

test('multi-order printing isolates selected lines and preserves original batch numbering',()=>{
 const orders=['O1','O2'].map(Order_ID=>({Order_ID,Order_Category:'PRODUCTION',Status:'Partial'}));
 const data={Item_Master:[],Order_Master:orders,Order_Line:[],Inventory_Ledger:[]};
 for(const {Order_ID} of orders)for(const n of [1,2]){
   const id=Order_ID+'-'+n;
   data.Order_Line.push({Order_ID,Order_Line_ID:id,Item_ID:'A',Requested_Qty:6,Fulfilled_Qty:n});
   data.Inventory_Ledger.push({Ref_Order_ID:Order_ID,Ref_Order_Line_ID:id,Item_ID:'A',Movement_Type:'601_PROD_ISSUE',Location_Holder:'产线仓',Qty_Delta:n,Movement_Group_ID:id});
 }
 const eligible=issueEligibility(data);
 assert.ok(eligible(orders[0],data.Order_Line[0]));
 assert.ok(!eligible({...orders[0],Order_Category:'SO_FORMAL'},data.Order_Line[0]));
 const selected=new Set(['O1-2','O2-1']);
 const notes=orders.map(o=>issueNotes(data,o,selected));
 assert.deepEqual(notes.map(a=>a.map(n=>n.rows.map(r=>r[3]))),[[['2'],['2'],['4']],[['1'],['1'],['5']]]);
 assert.match(notes[0][1].title,/第 2 批/);
 assert.equal(issueNotes(data,orders[0],new Set(['O2-1'])).length,0);
});

test('short orders share A4, rows retain source IDs, copies and pending demand remain distinct',()=>{
 const row=['P','Module','A','2','pcs','2026-12-22'];
 const doc=(id,n,planned=false)=>({o:{Order_ID:id},note:{rows:Array(n).fill(row),planned}});
 const groups=issueGroups([doc('O1',3),doc('O2',3),doc('O2',1,true)]);
 assert.deepEqual(groups.map(g=>g.length),[2,1]);
 const original=globalThis.document;
 globalThis.document={createElement(){
   const canvas={style:{},labels:[]};
   const ctx={canvas,scale(){},save(){},translate(){},rotate(){},strokeRect(){},fillRect(){},restore(){},
     measureText:s=>({width:s.length*6}),fillText:s=>canvas.labels.push(s)};
   canvas.getContext=()=>ctx;
   return canvas;
 }};
 try{
   const pages=renderPages(groups[0]);
   assert.equal(pages.length,1);
   for(const id of ['O1','O2'])assert.equal(pages[0].labels.filter(s=>s===id).length,3);
   assert.ok(pages[0].labels.some(s=>s.includes('12 pcs')));
   const long=renderPages([doc('O1',12),doc('O2',16)],'yellow');
   assert.equal(long.length,2);
   assert.ok(long[0].labels.includes('O2'));
   assert.ok(long.every(p=>p.labels.includes('来源单号')&&p.labels.includes('产线联')));
   assert.equal(long.flatMap(p=>p.labels).filter(s=>s==='O2').length,16);
 }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});

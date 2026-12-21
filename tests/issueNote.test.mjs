import test from 'node:test';
import assert from 'node:assert/strict';
import {issueNotes,issuePdf} from '../src/components/issueNote.js';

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

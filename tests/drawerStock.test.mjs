import test from 'node:test';
import assert from 'node:assert/strict';
import {deductionPreview} from '../src/impact.js';

test('同批次逐行扣减，其他批次和物料独立',()=>{
  const preview=deductionPreview(), lots=[{tag:'A',qty:5},{tag:'B',qty:2}];
  assert.equal(preview('x',lots,'',1),null);
  assert.equal(preview('x',lots,'A',3).after,2);
  assert.deepEqual(preview('x',lots,'A',3),{current:2,after:-1});
  assert.equal(preview('x',lots,'B',1).after,1);
  assert.equal(preview('y',lots,'A',1).after,4);
  assert.equal(preview('y',lots,'C',1).after,-1);
});

test('唯一批次自动匹配，标准版与常规库存合计',()=>{
  const preview=deductionPreview();
  assert.equal(preview('x',[{tag:'A',qty:2}],'',1).after,1);
  assert.equal(preview('x',[{tag:'A',qty:2}],'A',2).after,-1);
  const lots=[{tag:'',qty:1}];
  assert.equal(preview('y',lots,'标准版',1).after,0);
  assert.equal(preview('y',lots,'',1).after,-1);
});

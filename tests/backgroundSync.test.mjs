import test from 'node:test';
import assert from 'node:assert/strict';
import {BACKGROUND_SYNC_INTERVAL_MS,canBackgroundSync,createBackgroundSync} from '../src/backgroundSync.js';
import {createStore} from '../src/store.js';
import {createMockData} from '../src/mock.js';

function timers(){
  let next=1;
  const pending=new Map();
  return {
    setTimer(fn,ms){const id=next++;pending.set(id,{fn,ms});return id},
    clearTimer(id){pending.delete(id)},
    get size(){return pending.size},
    get delays(){return [...pending.values()].map(x=>x.ms)},
    fire(){const entry=pending.entries().next().value;assert.ok(entry,'expected a pending timer');pending.delete(entry[0]);return entry[1].fn()}
  };
}

const live=()=>({mode:'live',schemaVersion:'4.0',config:{gasUrl:'https://example.test/exec',token:'secret'},queue:[],initialLoading:false,syncing:false});

test('background sync eligibility protects hidden, demo, initial and queued states',()=>{
  assert.equal(canBackgroundSync(live(),true),true);
  assert.equal(canBackgroundSync(live(),false),false);
  assert.equal(canBackgroundSync({...live(),mode:'demo'},true),false);
  assert.equal(canBackgroundSync({...live(),initialLoading:true},true),false);
  assert.equal(canBackgroundSync({...live(),syncing:true},true),false);
  assert.equal(canBackgroundSync({...live(),queue:[{}]},true),false);
});

test('background sync runs for 60s, never overlaps and re-arms after completion',async()=>{
  const clock=timers(), calls=[];
  let visible=true, finish;
  const state=live();
  const controller=createBackgroundSync({getState:()=>state,isVisible:()=>visible,refresh:opts=>{calls.push(opts);return new Promise(r=>{finish=r})},...clock});
  controller.sync();
  assert.deepEqual(clock.delays,[BACKGROUND_SYNC_INTERVAL_MS]);
  const job=clock.fire();
  assert.equal(controller.running,true);
  assert.deepEqual(calls,[{background:true}]);
  controller.sync();
  assert.equal(clock.size,0,'must not schedule a second poll while one is running');
  finish({ok:true,unchanged:true});
  await job;
  assert.equal(controller.running,false);
  assert.equal(clock.size,1,'a completed poll must arm the next cycle');
});

test('visibility pauses polling and an error still allows the next retry',async()=>{
  const clock=timers(), errors=[];
  let visible=true;
  const controller=createBackgroundSync({getState:live,isVisible:()=>visible,refresh:async()=>{throw Error('offline')},onError:e=>errors.push(e.message),...clock});
  controller.sync();
  assert.equal(clock.size,1);
  visible=false;
  controller.sync();
  assert.equal(clock.size,0);
  visible=true;
  controller.sync();
  await clock.fire();
  assert.deepEqual(errors,['offline']);
  assert.equal(clock.size,1);
  controller.stop();
  assert.equal(clock.size,0);
});

test('store forwards a background refresh only to the silent status path when unchanged',async()=>{
  let storage={};
  const mem={getItem:k=>storage[k]??null,setItem:(k,v)=>{storage[k]=v},removeItem:k=>{delete storage[k]}};
  const payload={schemaVersion:'4.0',data:createMockData()};
  const events=[];
  const store=createStore((_s,meta)=>events.push(meta||{}),{
    initialConfig:{gasUrl:'https://example.test/exec',token:'secret'},localStorage:mem,sessionStorage:mem,
    callGas:async()=>payload
  });
  await store.refresh();
  events.length=0;
  await store.refresh({background:true});
  const completion=events.at(-1);
  assert.equal(completion.background,true);
  assert.equal(completion.unchanged,true);
  assert.equal(completion.syncStatusOnly,true);
});

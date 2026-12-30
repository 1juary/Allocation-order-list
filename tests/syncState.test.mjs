import test from 'node:test';
import assert from 'node:assert/strict';
import {syncBadge} from '../src/syncState.js';

test('sync badge reports green only after an idle live sync', () => {
  const live = syncBadge({mode:'live',schemaVersion:'4.0',lastSyncAt:'16:40:00',queue:[]});
  assert.equal(live.kind,'live');
  assert.equal(live.label,'已同步');
  assert.match(live.detail,/GAS 4\.0.*16:40:00/);
});

test('sync badge distinguishes demo, queued, error and in-flight states', () => {
  assert.deepEqual(syncBadge({mode:'demo',queue:[]}), {
    kind:'mock',label:'本地演示模式',detail:'演示数据只保存在当前浏览器会话中'
  });
  assert.equal(syncBadge({mode:'live',syncing:true,schemaVersion:'4.0',queue:[]}).kind,'sync');
  const pending=syncBadge({mode:'live',schemaVersion:'4.0',queue:[{}],lastError:'timeout'});
  assert.equal(pending.kind,'pending');
  assert.equal(pending.label,'待同步 1');
  assert.match(pending.detail,/timeout/);
  assert.equal(syncBadge({mode:'live',schemaVersion:'4.0',queue:[],lastError:'offline'}).kind,'error');
  assert.equal(syncBadge({mode:'live',queue:[]}).label,'等待同步');
});

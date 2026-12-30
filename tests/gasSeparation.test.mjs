import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const runtime = readFileSync('gas/Code.gs', 'utf8');
const operations = readFileSync('gas/ops/DatabaseOps.gs', 'utf8');

test('线上 GAS 业务源码不包含建表、迁移或一次性配置入口', () => {
  for (const name of ['migrateAllocation31', 'migrateAllocation38', 'migrateAllocation42', 'migrateAllocation50', 'setupSheetsManually', 'initSchema_', 'configureAllocationPhotos']) {
    assert.doesNotMatch(runtime, new RegExp(`function\\s+${name}\\s*\\(`), name);
    assert.match(operations, new RegExp(`function\\s+${name}\\s*\\(`), name);
  }
  assert.doesNotMatch(runtime, /req\.action\s*===\s*['"]initSchema['"]/);
  assert.doesNotMatch(runtime, /\binitSchema_\(/);
});

test('Web API 不再接受 initSchema，维护函数只能从编辑器运行', () => {
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => name === 'API_TOKEN' ? 'secret' : name === 'SPREADSHEET_ID' ? 'sheet' : '' }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_alg, text) => Array.from(String(text), ch => ch.charCodeAt(0))
    }
  };
  vm.runInNewContext(runtime + ';this.dispatch=dispatch_;this.ops=()=>typeof initSchema_;', ctx);
  assert.throws(() => ctx.dispatch({ token: 'secret', spreadsheetId: 'sheet', action: 'initSchema', payload: {} }), error => error.code === 'UNKNOWN_ACTION' && /initSchema/.test(error.message));
  assert.equal(ctx.ops(), 'undefined');
  const maintenance = vm.createContext({});
  vm.runInContext(operations + ';this.available=typeof initSchema_;', maintenance);
  assert.equal(maintenance.available, 'function');
  assert.match(operations, /RUN MANUALLY, NEVER DEPLOY AS API/);
});

test('维护脚本依赖同一份 TABLES 与运行时底层函数，可和业务源码一起放进维护副本', () => {
  const ctx = {};
  vm.runInNewContext(runtime + '\n' + operations + ';this.tables=TABLES;this.migrate=typeof migrateAllocation50;this.runtime=typeof saveOrder_;', ctx);
  assert.equal(ctx.migrate, 'function');
  assert.equal(ctx.runtime, 'function');
  assert.equal(Object.keys(ctx.tables).length, 20);
  assert.equal(Object.values(ctx.tables).reduce((n, headers) => n + headers.length, 0), 246);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const source = readFileSync('gas/Code.gs', 'utf8');

test('GAS 保持单一源码文件，只保留当前数据库维护入口', () => {
  assert.equal(existsSync('gas/ops/DatabaseOps.gs'), false);
  assert.equal(existsSync('docs/GAS_RUNTIME_AND_OPS.md'), false);
  for (const name of ['migrateAllocation50', 'migrateAllocation51', 'setupSheetsManually', 'initSchema_', 'configureAllocationPhotos']) {
    assert.match(source, new RegExp(`function\\s+${name}\\s*\\(`), name);
  }
});

test('过时的 3.1–4.2 migration 链已经删除', () => {
  for (const name of ['migrateAllocation31', 'migrateAllocation34', 'migrateAllocation35', 'migrateAllocation36', 'migrateAllocation38', 'migrateAllocation42']) {
    assert.doesNotMatch(source, new RegExp(`migrateAllocation${name.slice(-2)}\\b`), name);
  }
});

test('数据库维护函数保留在同一项目，但 Web API 不接受 initSchema', () => {
  assert.doesNotMatch(source, /req\.action\s*===\s*['"]initSchema['"]/);
  const writeMap = source.slice(source.indexOf('const writeActions = {'), source.indexOf('const handler = writeActions'));
  assert.doesNotMatch(writeMap, /initSchema|migrateAllocation|configureAllocationPhotos/);
  assert.match(writeMap, /assignOrdersToCustomerPO:\s*assignOrdersToCustomerPO_/);
});

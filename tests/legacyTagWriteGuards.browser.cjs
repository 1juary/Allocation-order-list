// Local Chromium audit for removed manual legacy-tag write entries. Run with Playwright on NODE_PATH.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});try{
 for(const width of [1440,390]){
  let page=await browser.newPage({viewport:{width,height:880}});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  await page.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve('.'+u.pathname);return u.origin==='http://lot.test'&&f.startsWith(process.cwd()+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.abort()});
  page.setDefaultNavigationTimeout(90000);await page.goto('http://lot.test/index.html#orders');
  // 1. New production order: no old spec input or quick-fill chips; production plan controls remain.
  await page.locator('#btn-new-order').evaluate(el=>el.click());
  await page.locator('[data-create-portal-cat="PRODUCTION"]').click();
  const order=page.locator('#new-order-form');await order.waitFor();
  assert.equal(await order.locator('.ol-spec,[data-suggest="spec"],#spec-quick-chips').count(),0);
  assert.ok(await order.locator('#ord-production-plan-qty').count());
  await page.locator('[data-close="modal-dialog"]').click();
  // 2. Outbound deduction is a native select limited to positive legacy stock records, never a free input.
  await page.locator('#btn-quick-out').evaluate(el=>el.click());
  let drawer=page.locator('#action-drawer-form');await drawer.waitFor();
  await drawer.locator('.pi-item').selectOption('ITM-004');
  await drawer.locator('[name="Location_Holder"]').selectOption('主仓库');
  assert.equal(await drawer.locator('select.pi-tag').count(),1);
  assert.equal(await drawer.locator('input.pi-tag').count(),0);
  assert.match(await drawer.locator('select.pi-tag').innerText(),/历史未分类/);
  assert.equal(await drawer.locator('[data-suggest="tag"]').count(),0);
  await page.locator('[data-close="action-drawer"]').last().click();
  // 3. Transfer primary item uses the same controlled stock-record selector once source location and item are chosen.
  await page.locator('#btn-quick-move').evaluate(el=>el.click());
  drawer=page.locator('#action-drawer-form');await drawer.waitFor();
  await drawer.locator('[name="From_Location"]').selectOption('主仓库');
  await drawer.locator('#tr-item-id').selectOption('ITM-004');
  await drawer.locator('#tr-item-id').dispatchEvent('change');
  assert.equal(await drawer.locator('select#tr-tag').count(),1);
  assert.equal(await drawer.locator('input#tr-tag').count(),0);
  assert.match(await drawer.locator('select#tr-tag').innerText(),/历史未分类/);
  await page.locator('[data-close="action-drawer"]').last().click();
  // 4. Ledger “edit note” cannot change the old remark or custodian, only source/notes remain.
  await page.close();page=await browser.newPage({viewport:{width,height:880}});page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  await page.route('**/*',r=>{const u=new URL(r.request().url()),f=path.resolve('.'+u.pathname);return u.origin==='http://lot.test'&&f.startsWith(process.cwd()+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.abort()});
  page.setDefaultNavigationTimeout(90000);await page.goto('http://lot.test/index.html#ledger');
  await page.locator('[data-edit-ledger]').first().evaluate(el=>el.click());
  const meta=page.locator('#modal-dialog[open]');await meta.waitFor();
  assert.equal(await meta.locator('[name="Lot_Spec_Tag"],[name="Holder_Person"]').count(),0);
  assert.equal(await meta.locator('[name="Source_Channel"],[name="Notes"]').count(),2);
  assert.match(await meta.innerText(),/历史规格备注.*不能在这里修改/);
  assert.deepEqual(errors,[]);
  console.log(width,'order input, outbound, transfer and ledger edit guards OK');await page.close();
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});

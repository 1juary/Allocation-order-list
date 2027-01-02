// Run with Playwright on NODE_PATH. No external traffic or production credentials.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
 try{
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:880}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.route('**/*',r=>{
    const u=new URL(r.request().url()),f=path.resolve('.'+u.pathname);
    return u.origin==='http://lot.test'&&f.startsWith(process.cwd()+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.abort();
  });
  await page.goto('http://lot.test/index.html#master');
  const b=page.locator('[data-lot-item="ITM-002"]').first();
  await b.click();
  const panel=page.locator('.lot-panel');
  const field=name=>panel.locator('[name="'+name+'"]');
  const tab=key=>panel.locator('[data-lot-tab="'+key+'"]').click();
  const save=async text=>{
    await panel.locator('button[type=submit]').click();
    await panel.getByText(text,{exact:false}).first().waitFor();
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'panel overflow');
  };
  await field('Designer_ID').selectOption('EMP-001');
  for(const n of ['Enabled','Variant_Enabled','Source_Enabled','Lot_Enabled','Note_Enabled'])assert.equal(await field(n).isChecked(),true,n+' should default on');
  await save('已开启');
  await tab('variant');
  await field('Name').fill('拨码 A');
  await field('Parameter').fill('0x6c');
  await field('Is_Default').check();
  await save('拨码 A');
  await tab('source');
  await field('Partner_ID').selectOption('PRT-002');
  await field('Manufacturer').fill('示例工厂');
  await save('示例工厂');
  assert.equal(await panel.locator('[data-lot-tab="lot"]').count(),0,'post-receipt registration is retired');
  await page.locator('[data-close="modal-dialog"]').click();

  // Structured fields appear in the real receiving drawer and are selected from the item's prepared options.
  await page.locator('#btn-quick-in').evaluate(el=>el.click());
  const drawer=page.locator('#action-drawer-form');
  await drawer.locator('.pi-item').selectOption('ITM-002');
  const attrs=drawer.locator('.inbound-attrs');
  assert.equal(await attrs.isVisible(),true);
  assert.match(await attrs.locator('.ia-variant').innerText(),/拨码 A/);
  assert.match(await attrs.locator('.ia-source').innerText(),/示例工厂/);
  await attrs.locator('.ia-variant').selectOption({index:1});
  await attrs.locator('.ia-source').selectOption({index:1});
  await attrs.locator('.ia-lot').selectOption('__new');
  assert.equal(await attrs.locator('.ia-new-lot').isVisible(),true);
  await attrs.locator('.ia-vendor-lot').fill('SUP-20270102-01');
  await attrs.locator('.ia-date-type').selectOption('DELIVERY');
  await attrs.locator('.ia-vendor-date').fill('2026-12-30');
  await drawer.locator('.pi-tag').fill('人工测试：包装完好，自由备注');
  await drawer.locator('[name="Location_Holder"]').selectOption('主仓库');
  await drawer.locator('button[type=submit]').click();
  await page.getByText('演示模式：台账流水已更新',{exact:false}).last().waitFor();
  assert.equal(await page.locator('#action-drawer[open]').count(),0);
  assert.deepEqual(errors,[]);
  console.log(width,'inbound fields, item options and structured receiving OK');
  await page.close();
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

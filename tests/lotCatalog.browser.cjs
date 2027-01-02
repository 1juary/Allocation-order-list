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
  assert.equal(await page.locator('[data-lot-item]').count(),0,'standalone lot-config row action is removed');
  await page.locator('[data-edit-item="ITM-002"]').first().click();
  const editModal=page.locator('#modal-dialog[open]');
  assert.equal(await editModal.locator('#item-inbound-section').isVisible(),true);
  const b=editModal.locator('#item-inbound-section [data-lot-item="ITM-002"]');
  assert.equal(await b.count(),1,'configuration is available only inside item edit');
  await b.click();
  const panel=page.locator('.lot-panel');
  const shot=async name=>{if(process.env.LOT_SCREENSHOT_DIR){await page.waitForTimeout(120);await page.screenshot({path:path.join(process.env.LOT_SCREENSHOT_DIR,`lot-settings-${name}-${width}.png`)})}};
  const field=name=>panel.locator('[name="'+name+'"]');
  const tab=key=>panel.locator('[data-lot-tab="'+key+'"]').click();
  const save=async text=>{
    await panel.locator('button[type=submit]').click();
    await panel.getByText(text,{exact:false}).first().waitFor();
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'panel overflow');
  };
  await field('Designer_ID').selectOption('EMP-001');
  for(const n of ['Enabled','Variant_Enabled','Source_Enabled','Lot_Enabled','Note_Enabled'])assert.equal(await field(n).isChecked(),true,n+' should default on');
  assert.equal(await panel.locator('.lot-flow-step').count(),3);
  assert.match(await panel.locator('.lot-status').innerText(),/未保存/);
  assert.match(await panel.locator('.lot-guide').innerText(),/先指定设计者和授权代理/);
  assert.equal(await panel.locator('.lot-check-grid .lot-check').count(),4);
  await shot('policy');
  await save('已开启');
  await tab('variant');
  assert.equal(await panel.locator('.lot-flow-step.is-ready').count(),1,'saved policy step is shown as completed');
  assert.match(await panel.locator('.lot-guide').innerText(),/默认空白表示无配置/);
  await shot('variant');
  await field('Name').fill('设备地址');
  await field('Option_Parameter').fill('0x20(方案甲)');
  assert.equal(await field('Parameter').count(),0,'新增配置不再要求重复填写参数');
  await panel.locator('[data-lot-add-param]').click();
  assert.equal(await field('Option_Parameter').count(),2);
  await field('Option_Parameter').nth(1).fill('0x6c(方案乙)');
  await shot('variant-filled');
  await save('设备地址：0x20(方案甲)');
  assert.match(await panel.locator('.lot-list').innerText(),/设备地址：0x6c\(方案乙\)/);
  await tab('source');
  assert.match(await panel.locator('.lot-guide').innerText(),/才会出现在收料入库下拉中/);
  await shot('source');
  await field('Partner_ID').selectOption('PRT-002');
  await save('供应商 Y（精密电子）');
  assert.equal(await panel.locator('[data-lot-tab="lot"]').count(),0,'post-receipt registration is retired');
  await page.locator('[data-close="modal-dialog"]').click();

  // Single-item inspector: no standalone configuration shortcut; work and master-data actions are separated.
  await page.locator('button.title-link[data-inspect-kind="item"][data-inspect-id="ITM-002"]').first().click();
  const inspector=page.locator('#inspector-drawer[open]');
  await inspector.locator('.insp-action-groups').waitFor();
  assert.equal(await inspector.locator('[data-lot-item]').count(),0);
  assert.equal(await inspector.locator('.insp-action-group').count(),2);
  assert.equal(await inspector.locator('.insp-quick-actions button').count(),5);
  assert.match(await inspector.locator('.insp-action-label').allInnerTexts().then(x=>x.join(' ')),/库存操作.*主数据/);
  assert.match(await inspector.locator('.insp-action-help').innerText(),/预设.*收料入库时选择或登记/);
  assert.match(await inspector.innerText(),/库位与入库备注/);
  if(process.env.LOT_SCREENSHOT_DIR){await page.waitForTimeout(700);await page.screenshot({path:path.join(process.env.LOT_SCREENSHOT_DIR,`item-inspector-${width}.png`)})}
  await inspector.locator('[data-close="inspector-drawer"]').click();

  // Structured fields appear in the real receiving drawer and are selected from the item's prepared options.
  await page.locator('#btn-quick-in').evaluate(el=>el.click());
  const drawer=page.locator('#action-drawer-form');
  await drawer.locator('.pi-item').selectOption('ITM-002');
  const attrs=drawer.locator('.inbound-attrs');
  assert.equal(await attrs.isVisible(),true);
  assert.equal(await attrs.locator('.ia-field').first().innerText().then(x=>x.split('\n')[0]),'设备地址');
  assert.match(await attrs.locator('.ia-variant').innerText(),/0x20\(方案甲\)[\s\S]*0x6c\(方案乙\)/);
  assert.match(await attrs.locator('.ia-source').innerText(),/供应商 Y（精密电子）/);
  assert.equal((await attrs.locator('.ia-source').innerText()).includes('SRC-'),false,'可选字段为空时不能显示内部来源ID');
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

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
  await field('Enabled').check();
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
  await tab('lot');
  await field('Ledger_ID').selectOption('LED-002');
  await field('Source_ID').selectOption({index:1});
  await field('Variant_ID').selectOption({index:1});
  await field('Vendor_Lot').fill('0001');
  await field('Qty').fill('5');
  await save('0001');
  assert.match(await panel.innerText(),/待检/);
  await panel.getByText('撤销关联',{exact:true}).click();
  await field('Void_Reason').fill('误选凭证');
  await save('已撤销');
  await field('Ledger_ID').selectOption('LED-002');
  assert.equal(await field('Qty').getAttribute('max'),'15');
  assert.deepEqual(errors,[]);
  console.log(width,'policy, variant, source, lot and void OK');
  await page.close();
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

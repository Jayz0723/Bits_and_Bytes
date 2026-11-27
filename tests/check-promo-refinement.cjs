const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('./browser.cjs');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  const page=await browser.newPage({reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route(/^https?:/,r=>r.abort());
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  const carousel=page.locator('#promoCarousel');
  assert.equal(await page.locator('#promoPause').getAttribute('aria-pressed'),'true');
  for(const width of [1440,390,320]) {
   await page.setViewportSize({width,height:1000});
   for(let i=0;i<5;i++) {
    await page.locator(`[data-promo-slide="${i}"]`).click();
    const slide=page.locator('.promo-slide[aria-hidden="false"]');
    assert.equal(await slide.count(),1);
    const content=await slide.locator('.promo-slide-content').boundingBox();
    const bounds=await slide.boundingBox();
    assert.ok(content.x>=bounds.x&&content.x+content.width<=bounds.x+bounds.width+1);
    assert.ok(content.y>=bounds.y&&content.y+content.height<=bounds.y+bounds.height+1);
    assert.equal(await slide.locator('a').getAttribute('tabindex'),'0');
   }
   await page.getByRole('button',{name:'Show Laptops',exact:true}).click();
   assert.match(await page.locator('.promo-slide[aria-hidden="false"] a').getAttribute('href'),/type=Laptop/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await carousel.screenshot({path:path.resolve(__dirname,`../images/previews/promo-refined-${width}.png`)});
   await page.locator('#promoNext').click();
   assert.equal(await page.locator('[data-promo-slide="2"]').getAttribute('aria-current'),'true');
   await page.locator('#promoPrevious').click();
   assert.equal(await page.locator('[data-promo-slide="1"]').getAttribute('aria-current'),'true');
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('[data-promo-slide="0"]').click();
  await page.evaluate(()=>document.activeElement.blur());
  await page.emulateMedia({reducedMotion:'no-preference'});
  await carousel.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('[data-promo-slide="1"]').getAttribute('aria-current')==='true',null,{timeout:10000});
  await page.locator('#promoPause').click();
  assert.equal(await page.locator('#promoPause').getAttribute('aria-pressed'),'true');
  assert.deepEqual(errors,[]);console.log('Passed all 5 slides at 1440, 390 and 320px: content bounds, category links, navigation, reduced motion and browser errors.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

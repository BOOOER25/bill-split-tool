const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BILL_SPLIT_TEST_URL || 'http://127.0.0.1:8793';

(async () => {
 const browser = await chromium.launch({ channel: 'msedge', headless: true });
 try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true });
  await context.addInitScript(() => {
   window.messages = []; window.shareBehavior = 'success';
   window.callNative = { evaluateJsToNative(raw) {
    const m = JSON.parse(raw); messages.push(m);
    if (m.action === 'shareImg' && shareBehavior !== 'pending') {
     setTimeout(() => window[shareBehavior === 'fail' ? 'onFailCallback' : 'onSuccessCallback'](
      JSON.stringify({ ...m, data: { code: shareBehavior === 'fail' ? 500 : 200, msg: '分享测试' } })), 180);
    }
   }};
   const originalTimeout = window.setTimeout;
   // Exercise real timeout cleanup promptly, without waiting 60 seconds.
   window.setTimeout = (fn, ms, ...args) => originalTimeout(fn, ms >= 60000 ? 700 : ms, ...args);
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const idle = () => page.locator('#global-loading').waitFor({ state: 'hidden' });
  await page.goto(base + '/demo/?titleBar=0&statusHeight=162');
  await page.locator('[data-select]').first().waitFor(); await idle();
  await page.locator('[data-select]').evaluateAll(items => items.forEach(el => el.click()));
  await page.locator('#draft-next').click();
  const longTitle = '一份很长的分摊名称用于确认换行后仍然完整显示';
  await page.locator('#draft-title').fill(longTitle);
  await page.locator('#draft-next').click();
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
   await page.setViewportSize(viewport);
   const bounds = await page.locator('.create-body').evaluate(el => {
    const body = el.getBoundingClientRect(), text = el.firstElementChild.getBoundingClientRect();
    return { top: text.top - body.top, right: body.right - text.right, height: text.height };
   });
   assert.ok(bounds.top >= 0 && bounds.right >= 0 && bounds.height > 20, JSON.stringify(bounds));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(__dirname, 'confirmation-fixed.png') });
  await page.locator('#draft-next').click();
  await page.locator('#export-open').click(); await idle();
  const image = page.locator('#export-preview img');
  await image.waitFor();
  const size = await image.evaluate(el => ({ width: el.naturalWidth, height: el.naturalHeight }));
  assert.ok(size.width > 300 && size.height <= 16000, JSON.stringify(size));
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
   await page.setViewportSize(viewport);
   const before = await page.locator('.receipt-footer').boundingBox();
   assert.ok(before.y >= 0 && before.y + before.height <= viewport.height, JSON.stringify(before));
   await page.locator('#export-preview').evaluate(el => { el.scrollTop = el.scrollHeight; });
   const after = await page.locator('.receipt-footer').boundingBox();
   assert.ok(Math.abs(before.y - after.y) < 1);
   assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#export-preview').evaluate(el => { el.scrollTop = 0; });
  await page.screenshot({ path: path.join(__dirname, 'receipt-fixed.png') });
  // Preserve scope, image/text choice and preview position across all editor exits.
  await page.locator('#export-scope').selectOption('m1'); await idle();
  await page.locator('[data-export-mode="text"]').click();
  for (const action of ['close', 'cancel', 'save', 'back']) {
   await page.locator('#export-edit').click();
   await page.locator('#receipt-title').fill(action === 'save' ? '编辑后的账单' : '应丢弃的修改');
   if (action === 'close') await page.locator('[data-close]').click();
   if (action === 'cancel') await page.locator('#receipt-edit-cancel').click();
   if (action === 'save') await page.locator('#receipt-edit-save').click();
   if (action === 'back') await page.evaluate(() => window.evaluateNativeToJSUnCallback(JSON.stringify({ action: 'backIntercept', requestId: 'back', data: {} })));
   await idle();
   assert.equal(await page.locator('#modal-title').innerText(), '导出账单');
   assert.equal(await page.locator('#export-scope').inputValue(), 'm1');
   const text = await page.locator('#export-preview textarea').inputValue();
   assert.ok(!text.includes('应丢弃的修改'));
   if (action === 'save' || action === 'back') assert.ok(text.includes('编辑后的账单'));
  }
  await page.locator('[data-export-mode="image"]').click(); await idle();
  await page.locator('#export-preview').evaluate(el => { el.scrollTop = 250; });
  await page.locator('#export-edit').click();
  await page.locator('#receipt-edit-save').click(); await idle();
  assert.ok(Math.abs(await page.locator('#export-preview').evaluate(el => el.scrollTop) - 250) < 2);
  await page.locator('#export-share').click();
  await page.locator('[data-share-target="0"]').click();
  await page.locator('#global-loading').waitFor({ state: 'visible' }); await idle();
  assert.equal(await page.locator('#export-share').isEnabled(), true);
  assert.equal(await page.locator('#modal-title').innerText(), '导出账单');
  // Failure, user cancellation, and timeout must all release the overlay and controls.
  for (const behavior of ['fail', 'cancel', 'timeout']) {
   await page.evaluate(value => { window.shareBehavior = value === 'fail' ? 'fail' : 'pending'; }, behavior);
   await page.locator('#export-download').click();
   await page.locator('#global-loading').waitFor({ state: 'visible' });
   if (behavior === 'cancel') await page.locator('#loading-cancel').click();
   await idle();
   assert.equal(await page.locator('#export-download').isEnabled(), true);
   assert.equal(await page.evaluate(() => document.body.hasAttribute('aria-busy')), false);
  }
  assert.deepEqual(errors, []);
  await context.close();
  // Native bill read cancellation ignores a late callback and permits a fresh read.
  const readContext = await browser.newContext();
  await readContext.addInitScript(() => {
   window.requests = [];
   window.callNative = { evaluateJsToNative: raw => requests.push(JSON.parse(raw)) };
  });
  const read = await readContext.newPage();
  await read.goto(base + '/');
  await read.locator('#global-loading').waitFor({ state: 'visible' });
  await read.waitForFunction(() => requests.some(m => m.action === 'getLocalBills'));
  await read.locator('#loading-cancel').click();
  await read.locator('#backdrop').waitFor({ state: 'hidden' });
  await read.evaluate(() => {
   const m = requests.find(m => m.action === 'getLocalBills');
   window.onSuccessCallback(JSON.stringify({ ...m, data: { items: [] } }));
  });
  assert.equal(await read.locator('#backdrop').isVisible(), false);
  await read.locator('#empty-create').click();
  await read.waitForFunction(() => requests.filter(m => m.action === 'getLocalBills').length === 2);
  await read.evaluate(() => {
   const m = requests.filter(m => m.action === 'getLocalBills').at(-1);
   window.onSuccessCallback(JSON.stringify({ ...m, data: { items: [] } }));
  });
  await read.locator('#global-loading').waitFor({ state: 'hidden' });
  assert.match(await read.locator('#modal').innerText(), /暂无支出/);
  await readContext.close();
  console.log('PASS: confirmation text; pinned receipt footer; 200-item image bounds; editor close/cancel/save/native back; share; loading success/error/cancel/timeout and late callback recovery.');
 } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

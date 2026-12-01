const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BILL_SPLIT_TEST_URL || 'http://127.0.0.1:8793';
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const native of ['browser', 'ios', 'android']) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await context.addInitScript(native => {
        window.nativeCalls = [];
        const receive = raw => window.nativeCalls.push(JSON.parse(raw));
        if (native === 'ios') window.webkit = { messageHandlers: { evaluateJsToNative: { postMessage: receive } } };
        if (native === 'android') Object.defineProperty(window, 'callNative', {
          value: { evaluateJsToNative: receive }, writable: false, configurable: false
        });
      }, native);
      const page = await context.newPage(), errors = [], mockScripts = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', r => { if (r.url().includes('demo-bridge.js')) mockScripts.push(r.url()); });
      await page.route('**/demo-bridge.js*', route => route.abort());
      await page.goto(base + '/demo/?titleBar=0&statusHeight=' + (native === 'ios' ? '162' : 'statusHeight'));
      await page.locator('[data-select]').first().waitFor();
      assert.equal(await page.locator('[data-select]').count(), 200);
      assert.equal(await page.locator('#page-back img').count(), 1);
      assert.equal(await page.evaluate(() => nativeCalls.some(m => m.action === 'getLocalBills')), false);
      assert.equal(await page.evaluate(() => window.BillSplitNative.platform()), native);
      if (native !== 'browser') {
        await page.locator('[data-select]').first().check();
        await page.locator('#draft-next').click();
        await page.locator('#draft-next').click();
        await page.locator('#draft-next').click();
        await page.locator('[data-person="m1"]').click();
        await page.locator('#page-back').click();
        assert.equal(await page.evaluate(() => nativeCalls.filter(m => m.action === 'close').length), 1);
        assert.equal(await page.locator('[data-person="m1"]').getAttribute('aria-current'), 'page');
      }
      assert.deepEqual(mockScripts, []);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS: inline 200 bills without native bill requests; door sends close directly from personal detail on iOS/Android.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

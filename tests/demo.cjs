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
      assert.deepEqual(mockScripts, []);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log('PASS: inline 200 bills with browser/iOS/readonly Android bridge, no native bill request or external mock script.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

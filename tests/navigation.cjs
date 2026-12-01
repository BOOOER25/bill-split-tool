const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BILL_SPLIT_TEST_URL || 'http://127.0.0.1:8793';

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/demo/?titleBar=0&statusHeight=162');
    await page.locator('[data-select]').first().waitFor();
    assert.equal(await page.locator('[data-select]').count(), 200);
    await page.locator('#draft-back').click();
    assert.equal(await page.locator('#brand-icon').count(), 0);
    assert.equal(await page.locator('#page-back').innerText(), '');
    assert.match(await page.locator('#page-back img').getAttribute('src'), /^data:image\/png;base64,/);
    assert.equal(await page.locator('.app-title').innerText(), '分摊算账');
    assert.equal(await page.locator('.shell').evaluate(e => getComputedStyle(e).paddingTop), '54px');
    assert.equal(await page.locator('.page-head').isVisible(), false);
    assert.equal(await page.locator('#more-menu').isVisible(), false);
    await page.locator('#more-toggle').click();
    assert.deepEqual(await page.locator('[role="menuitem"]').allTextContents(), ['重置模拟', '历史分摊']);
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('#history-open').evaluate(e => e === document.activeElement), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#more-menu').isVisible(), false);
    assert.equal(await page.locator('#more-toggle').getAttribute('aria-expanded'), 'false');
    await page.locator('#more-toggle').click();
    await page.locator('.app-title').click();
    assert.equal(await page.locator('#more-menu').isVisible(), false);
    await page.locator('#more-toggle').click();
    await page.locator('#history-open').click();
    assert.match(await page.locator('#modal').innerText(), /还没有分摊记录/);
    await page.locator('[data-close]').click();
    await page.locator('#new-group').click();
    await page.locator('[data-select]').first().waitFor();
    const bills = await page.locator('[data-select]').all();
    for (const bill of bills.slice(0, 7)) await bill.check();
    await page.locator('#draft-next').click();
    await page.locator('#draft-title').fill('周末一起算');
    await page.locator('#draft-next').click();
    await page.locator('#draft-next').click();
    await page.locator('[data-person="m1"]').click();
    await page.locator('[data-person="all"]').click();
    assert.equal(await page.locator('[data-person="all"]').getAttribute('aria-current'), 'page');
    for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 430, height: 932 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(viewport);
      const title = await page.locator('.app-title').boundingBox();
      assert.ok(Math.abs(title.x + title.width / 2 - viewport.width / 2) < 1);
      const before = await page.locator('#new-group').boundingBox();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const after = await page.locator('#new-group').boundingBox();
      assert.ok(Math.abs(before.y - after.y) < 1);
      assert.ok(after.x + after.width <= viewport.width && after.y + after.height < viewport.height);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#more-toggle').click();
    await page.screenshot({ path: path.join(__dirname, 'fullscreen-navigation.png'), fullPage: false });
    await page.locator('#reset-demo').click();
    await page.locator('[data-select]').first().waitFor();
    assert.equal(await page.locator('[data-select]').count(), 200);
    assert.equal(await page.locator('#more-menu').isVisible(), false);
    const native = await browser.newContext();
    await native.addInitScript(() => {
      window.messages = [];
      window.webkit = { messageHandlers: { evaluateJsToNative: { postMessage(raw) {
        const m = JSON.parse(raw); window.messages.push(m);
        if (m.action === 'getLocalBills') setTimeout(() => window.onSuccessCallback(JSON.stringify({ ...m, data: { items: [] } })), 10);
      } } } };
    });
    const ios = await native.newPage();
    await ios.goto(base + '/?titleBar=0&statusHeight=162');
    await ios.getByText('所有账本暂无支出。', { exact: true }).waitFor();
    await ios.locator('[data-close]').click();
    await ios.locator('#more-toggle').click();
    assert.equal(await ios.locator('#reset-demo').isVisible(), false);
    assert.equal(await ios.locator('#history-open').isVisible(), true);
    await ios.keyboard.press('Escape');
    await ios.locator('#page-back').click();
    assert.ok(await ios.evaluate(() => messages.some(m => m.action === 'close')));
    assert.deepEqual(errors, []);
    console.log('PASS: centered title at 4 widths, native safe area conversion, fixed FAB, menu actions/keyboard/outside close, demo reset, existing native close.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

const test = require('node:test');
const assert = require('node:assert/strict');
const { openApp, origin } = require('./browser.cjs');

async function noDelivery(calls) {
  const { sent, shared, closed } = await calls();
  assert.deepEqual({ sent, shared, closed }, { sent: [], shared: [], closed: 0 });
}

async function expectError(page) {
  await page.locator('#status[data-kind=error]').waitFor();
  assert.ok(await page.innerText('#status'));
}

const textLink = '?auto=yes&type=text&text=hello';

test('keeps legacy URL parsing rules and ignores hash parameters', async t => {
  const { page, calls } = await openApp(t, '?type=text&text=first&text=x+y%2526%252B#?auto=yes');
  assert.equal(await page.inputValue('#text'), 'x+y&+');
  await page.goto(origin + '/index.html?type=text&text=first+%22line%22%0A2&text=second');
  assert.equal(await page.inputValue('#text'), 'first "line"\n2');
  await page.goto(origin + '/index.html?type=text&text=a=b+c%2B');
  assert.equal(await page.inputValue('#text'), 'a=b c+');
  await page.goto(origin + '/index.html?type=text&text=100%&auto=true&share=1');
  assert.equal(await page.inputValue('#text'), '100%');
  assert.equal(await page.isChecked('#share'), false);
  await noDelivery(calls);
});

test('unrecognized types, including profile, cannot trigger automatic actions', async t => {
  const { page, calls } = await openApp(t, '?auto=yes&type=profile');
  await expectError(page);
  assert.equal(await page.inputValue('#type'), 'choose');
  assert.equal((await calls()).profile, 0);
  await noDelivery(calls);
});

test('handles rejected initialization and missing SDK with a visible retry', async t => {
  for (const options of [{ initError: true }, { missingSdk: true }]) {
    const { page } = await openApp(t, textLink, options);
    await expectError(page);
    assert.equal(await page.isVisible('#retry'), true);
    assert.equal(await page.isVisible('#liffSendMessage'), false);
    assert.equal(await page.isVisible('#liffLogout'), false);
  }
});

test('external browser only offers login or logout and does not fetch or send', async t => {
  const query = '?type=messagesUrl&messagesUrl=/messages.json&auto=yes';
  const guest = await openApp(t, query, { loggedIn: false, inClient: false });
  assert.equal(await guest.page.isVisible('#liffLogout'), false);
  await guest.page.click('#liffLogin');
  assert.equal((await guest.calls()).login, 1);
  await noDelivery(guest.calls);
  assert.deepEqual(guest.requests, []);

  const { page, calls, requests } = await openApp(t, query, { inClient: false });
  assert.equal(await page.isDisabled('#liffSendMessage'), true);
  assert.equal(await page.isVisible('#liffLogin'), false);
  await noDelivery(calls);
  assert.deepEqual(requests, []);
  await Promise.all([page.waitForEvent('load'), page.click('#liffLogout')]);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('logout')), 'yes');
});

test('invalid content is editable and can be resubmitted after correction', async t => {
  const { page, calls } = await openApp(t, '?auto=yes&type=text');
  await expectError(page);
  assert.equal(await page.getAttribute('#text', 'aria-invalid'), 'true');
  await page.selectOption('#type', 'messages');
  for (const value of ['[', '{}', '[]', '[null]', '[{"text":"missing type"}]',
    JSON.stringify(Array(6).fill({ type: 'text', text: 'hello' }))]) {
    await page.fill('#messages', value);
    await page.click('#liffSendMessage');
    await expectError(page);
    assert.equal(await page.isEnabled('#liffSendMessage'), true);
  }
  await noDelivery(calls);
  await page.fill('#messages', '[{"type":"text","text":"ok"}]');
  await page.click('#liffSendMessage');
  assert.equal((await calls()).closed, 1);
});

test('HTTP failures, malformed responses and non-web URLs never reach LINE', async t => {
  const { page, calls, requests } = await openApp(t,
    '?type=messagesUrl&messagesUrl=/missing&auto=yes',
    { responses: { [origin + '/invalid']: 'bad json' } });
  await expectError(page);
  assert.match(await page.innerText('#status'), /404/);
  await page.fill('#messagesUrl', '/invalid');
  await page.click('#liffSendMessage');
  await expectError(page);
  assert.match(await page.innerText('#status'), /JSON/);
  await page.fill('#messagesUrl', 'data:application/json,[]');
  await page.click('#liffSendMessage');
  await expectError(page);
  assert.deepEqual(requests, [origin + '/missing', origin + '/invalid']);
  await noDelivery(calls);
});

test('automatic and repeated submissions cannot duplicate a pending or completed send', async t => {
  const { page, calls } = await openApp(t, textLink, { sendDelay: 150, closeError: true });
  await page.evaluate(() => {
    document.querySelector('#content').requestSubmit();
    document.querySelector('#content').requestSubmit();
  });
  await page.waitForFunction(() => window.calls.closed === 1);
  await page.evaluate(() => document.querySelector('#content').requestSubmit());
  assert.equal((await calls()).sent.length, 1);
  assert.equal((await calls()).profile, 0);
  assert.equal(await page.isDisabled('#liffSendMessage'), true);
  assert.match(await page.innerText('#status'), /已傳送/);
});

test('failed send stays open and allows a deliberate retry', async t => {
  const { page, calls } = await openApp(t, textLink, { failFirst: true });
  await expectError(page);
  assert.equal((await calls()).closed, 0);
  await page.click('#liffSendMessage');
  assert.equal((await calls()).sent.length, 2);
  assert.equal((await calls()).closed, 1);
});

test('unavailable, cancelled and rejected sharing never fall back to direct send', async t => {
  for (const options of [{ noPicker: true }, { cancel: true }, { shareError: true }]) {
    const { page, calls } = await openApp(t, textLink + '&share=yes', options);
    if (options.cancel) assert.match(await page.innerText('#status'), /已關閉/);
    else await expectError(page);
    const { sent, closed, shared } = await calls();
    assert.deepEqual(sent, []);
    assert.equal(closed, 0);
    assert.equal(shared.length, options.noPicker ? 0 : 1);
    assert.equal(await page.isEnabled('#liffSendMessage'), true);
  }
});

test('scanQr waits for initialization and the scan result before auto sending', async t => {
  const { page, calls } = await openApp(t, '?type=scanQr&auto=yes',
    { initDelay: 80, scanDelay: 60, scanValue: 'QR result' });
  await page.waitForFunction(() => window.calls.closed === 1);
  assert.equal((await calls()).scan, 1);
  assert.deepEqual((await calls()).sent, [[{ type: 'text', text: 'QR result' }]]);
});

test('cancelled, failed and unsupported scans stay editable without sending', async t => {
  for (const options of [{}, { scanError: true }, { noScan: true }]) {
    const { page, calls } = await openApp(t, '?type=scanQr&auto=yes', options);
    await noDelivery(calls);
    assert.equal(await page.isEnabled('#qrResult'), true);
    assert.equal(await page.inputValue('#qrResult'), '');
  }
});

test('token links require a manual action and cannot share credentials', async t => {
  const { page, calls, requests } = await openApp(t, '?type=liffToken&auto=yes&share=yes');
  assert.equal((await calls()).token, 0);
  assert.equal(await page.isVisible('#sharing'), false);
  assert.equal(await page.isVisible('#liffSendMessage svg'), false);
  await page.click('#liffSendMessage');
  assert.equal(await page.inputValue('#liffToken'), 'mock-access-token');
  await page.click('#liffSendMessage');
  assert.equal(await page.inputValue('#liffToken'), '');
  assert.deepEqual(requests, []);
  await noDelivery(calls);
});

test('genToken keeps the endpoint and parameter, with no automatic request', async t => {
  const endpoint = origin + '/generateToken.php?lineAuthKey=test%2B%26%3D';
  const { page, calls, requests } = await openApp(t, '?type=genToken&auto=yes&lineAuthKey=test%2B%26%3D',
    { responses: { [endpoint]: 'mock-result' } });
  assert.deepEqual(requests, []);
  assert.equal(await page.inputValue('#lineAuthKey'), 'test+&=');
  await page.click('#liffSendMessage');
  await page.waitForFunction(() => document.querySelector('#liffToken').value === 'mock-result');
  assert.deepEqual(requests, [endpoint]);
  await noDelivery(calls);
});

test('all 11 modes fit narrow screens, with no duplicate field IDs or missing assets', async t => {
  const { page, requests, calls } = await openApp(t, '', { viewport: { width: 320, height: 568 } });
  assert.equal(await page.isVisible('#liffLogout'), false);
  const modes = await page.locator('#type option:enabled').evaluateAll(els => els.map(el => el.value));
  assert.equal(modes.length, 11);
  for (const type of modes) {
    await page.selectOption('#type', type);
    assert.equal(await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll('[id]'), el => el.id);
      return ids.length === new Set(ids).size && document.documentElement.scrollWidth <= innerWidth;
    }), true, type);
    assert.equal(await page.isVisible('#animation'), type === 'stickerimage');
  }
  assert.deepEqual(requests, []);
  await noDelivery(calls);
});

test('slow initialization cannot accidentally auto-send edits or send after timeout', async t => {
  const { page, calls } = await openApp(t, textLink, { clock: true, initDelay: 30000 });
  for (const id of ['type', 'text', 'share', 'liffSendMessage']) {
    assert.equal(await page.isDisabled('#' + id), true);
  }
  await page.clock.fastForward(16000);
  await expectError(page);
  assert.equal(await page.isVisible('#retry'), true);
  await page.clock.fastForward(16000);
  await noDelivery(calls);
});

test('late QR result cannot overwrite manual input or trigger automatic sending', async t => {
  const { page, calls } = await openApp(t, '?type=scanQr&auto=yes',
    { clock: true, scanDelay: 90000, scanValue: 'too late' });
  assert.equal(await page.isDisabled('#qrResult'), true);
  await page.clock.fastForward(61000);
  await expectError(page);
  await page.fill('#qrResult', 'manual');
  await page.clock.fastForward(30000);
  assert.equal(await page.inputValue('#qrResult'), 'manual');
  await noDelivery(calls);
});

test('a failed optional profile request does not prevent sticker sharing', async t => {
  const { page, calls } = await openApp(t,
    '?type=stickerimage&packageId=446&stickerId=1988&auto=yes&share=yes', { profileError: true });
  await page.locator('#status[data-kind=success]').waitFor();
  const result = await calls();
  assert.equal(result.profile, 1);
  assert.equal(result.shared[0][0].altText, 'Unknown sent a sticker.');
  assert.equal(result.sent.length, 0);
});

test('failure to load the optional token endpoint stays local and can be retried', async t => {
  const { page, calls } = await openApp(t, '?type=genToken&lineAuthKey=example');
  await page.click('#liffSendMessage');
  await expectError(page);
  assert.equal(await page.inputValue('#liffToken'), '');
  assert.equal(await page.isEnabled('#liffSendMessage'), true);
  await noDelivery(calls);
});

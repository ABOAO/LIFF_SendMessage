const test = require('node:test');
const assert = require('node:assert/strict');
const { openApp } = require('./browser.cjs');

async function directResult({ page, calls }) {
  await page.waitForFunction(() => window.calls.closed > 0);
  const result = await calls();
  assert.equal(result.closed, 1);
  assert.equal(result.sent.length, 1);
  assert.deepEqual(result.shared, []);
  return result.sent[0];
}

function auto(t, params, options) {
  return openApp(t, '?' + new URLSearchParams({ auto: 'yes', ...params }), options);
}

test('text uses the production LIFF ID and preserves literal + and escaped characters', async t => {
  const suffix = ' 中文 & = + # % 😃';
  const app = await openApp(t, '?auto=yes&type=text&text=C++' + encodeURIComponent(suffix));
  assert.deepEqual(await directResult(app), [{ type: 'text', text: 'C++' + suffix }]);
  assert.deepEqual((await app.calls()).init, [{ liffId: '2002176325-KPVblQZJ' }]);
});

test('liffId override and share=yes use only the picker and keep the window open', async t => {
  const liffId = '1234567890-abcdefgh';
  const { page, calls } = await auto(t, { liffId, type: 'text', text: '分享', share: 'yes' });
  await page.waitForFunction(() => window.calls.shared.length > 0);
  const result = await calls();
  assert.deepEqual(result.init, [{ liffId }]);
  assert.deepEqual(result.shared, [[{ type: 'text', text: '分享' }]]);
  assert.deepEqual(result.sent, []);
  assert.equal(result.closed, 0);
});

const downloadUrl = 'https://example.test/media?id=12&signature=a+b=';
const previewUrl = 'https://example.test/preview.jpg';
const ids = { packageId: '446', stickerId: '1988' };
const messages = [{ type: 'text', text: '第一則' }, { type: 'sticker', ...ids }];
const messagesUrl = 'https://example.test/messages.json';

for (const type of ['image', 'video']) {
  test(type + ' preserves both media URLs including nested query parameters', async t => {
    const app = await auto(t, { type, downloadUrl, previewUrl });
    assert.deepEqual(await directResult(app), [
      { type, originalContentUrl: downloadUrl, previewImageUrl: previewUrl },
    ]);
  });
}

test('audio keeps the original 60000 ms duration', async t => {
  const app = await auto(t, { type: 'audio', downloadUrl });
  assert.deepEqual(await directResult(app), [
    { type: 'audio', originalContentUrl: downloadUrl, duration: 60000 },
  ]);
});

test('sticker IDs remain strings', async t => {
  const app = await auto(t, { type: 'sticker', ...ids });
  assert.deepEqual(await directResult(app), [{ type: 'sticker', ...ids }]);
});

for (const [flags, file] of [[{}, 'sticker'], [{ animation: 'yes' }, 'sticker_animation']]) {
  test('stickerimage keeps the ' + file + ' CDN path and package link', async t => {
    const app = await auto(t, { type: 'stickerimage', ...ids, ...flags });
    const payload = await directResult(app);
    const { altText } = payload[0];
    assert.match(altText, /^.+ sent a sticker\.$/u);
    assert.deepEqual(payload, [{
      type: 'template',
      altText,
      template: {
        type: 'image_carousel',
        columns: [{
          imageUrl: 'https://stickershop.line-scdn.net/stickershop/v1/sticker/1988/IOS/' + file + '@2x.png',
          action: { type: 'uri', uri: 'line://shop/sticker/detail/446' },
        }],
      },
    }]);
  });
}

test('messages passes the original JSON array in order', async t => {
  const app = await auto(t, { type: 'messages', messages: JSON.stringify(messages) });
  assert.deepEqual(await directResult(app), messages);
});

test('messagesUrl loads the specified JSON before sending', async t => {
  const app = await auto(t, { type: 'messagesUrl', messagesUrl }, {
    responses: { [messagesUrl]: JSON.stringify(messages) },
  });
  assert.deepEqual(await directResult(app), messages);
});

test('without auto=yes the user can switch types and send edited text once', async t => {
  const app = await openApp(t, '?type=text&text=initial');
  const { page } = app;
  assert.equal(await page.inputValue('#text'), 'initial');
  await page.selectOption('#type', 'sticker');
  await page.fill('#stickerId', '1988');
  await page.selectOption('#type', 'text');
  assert.equal(await page.locator('#stickerId').count(), 0);
  await page.fill('#text', '已修改');
  assert.deepEqual((await app.calls()).sent, []);
  await page.click('#liffSendMessage');
  assert.deepEqual(await directResult(app), [{ type: 'text', text: '已修改' }]);
});

const { after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const playwright = require('playwright');

const origin = 'https://app.example.test';
const sdk = 'https://static.line-scdn.net/liff/edge/versions/2.11.1/sdk.js';
let browser;
after(async () => { await browser?.close(); });

// Installed in an isolated browser context. All requests are fulfilled locally.
function mockLiff(config) {
  const calls = window.calls = {
    init: [], sent: [], shared: [], closed: 0, login: 0, logout: 0, scan: 0, profile: 0, token: 0
  };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  window.liff = {
    async init(options) {
      calls.init.push(options);
      if (config.initDelay) await wait(config.initDelay);
      if (config.initError) throw Error('init failed');
    },
    isInClient: () => config.inClient !== false,
    isLoggedIn: () => config.loggedIn !== false,
    login() { calls.login++; },
    logout() { calls.logout++; sessionStorage.setItem('logout', 'yes'); },
    async getProfile() {
      calls.profile++;
      if (config.profileError) throw Error('profile failed');
      return { displayName: config.name || '測試者' };
    },
    isApiAvailable: name => name === 'shareTargetPicker' && !config.noPicker,
    async shareTargetPicker(messages) {
      calls.shared.push(messages);
      if (config.shareError) throw Error('share failed');
      if (!config.cancel) return { status: 'success' };
    },
    async sendMessages(messages) {
      calls.sent.push(messages);
      if (config.sendDelay) await wait(config.sendDelay);
      if (config.failFirst && calls.sent.length === 1) throw Error('send failed');
    },
    closeWindow() {
      calls.closed++;
      if (config.closeError) throw Error('close failed');
    },
    async scanCode() {
      calls.scan++;
      if (config.scanDelay) await wait(config.scanDelay);
      if (config.scanError) throw Error('scan failed');
      return { value: config.scanValue };
    },
    getAccessToken() { calls.token++; return 'mock-access-token'; }
  };
  if (config.noScan) delete window.liff.scanCode;
}

async function openApp(t, query = '', options = {}) {
  browser ||= await playwright[process.env.BROWSER || 'chromium'].launch();
  const page = await browser.newPage({ viewport: options.viewport || { width: 390, height: 844 } });
  const errors = [];
  const requests = [];
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(4000);
  if (options.clock) await page.clock.install();
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === sdk) {
      if (options.missingSdk) return route.abort();
      return route.fulfill({
        contentType: 'application/javascript',
        body: '(' + mockLiff + ')(' + JSON.stringify(options) + ');'
      });
    }
    const { origin: host, pathname } = new URL(url);
    if (host === origin && /^\/(?:index\.html|[\w.-]+\.(?:css|js|svg))$/.test(pathname)) {
      return route.fulfill({ path: path.join(__dirname, '..', pathname) });
    }
    requests.push(url);
    const response = options.responses?.[url];
    if (typeof response === 'string') {
      return route.fulfill({ body: response, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    return route.fulfill(response || { status: 404 });
  });
  await page.goto(origin + '/index.html' + query);
  return { page, calls: () => page.evaluate(() => window.calls), requests };
}

module.exports = { openApp, origin };

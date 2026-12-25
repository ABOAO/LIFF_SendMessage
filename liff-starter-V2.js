/*!
 * LIFF SendMessage
 * https://github.com/crash-override404
 * https://github.com/keezxc1223/
 */
'use strict';

var liffId = "2002176325-KPVblQZJ";
const params = readQuery(location.search.slice(1));
const byId = id => document.getElementById(id);
const form = byId('content');
const typeSelect = byId('type');
const share = byId('share');
const fields = byId('data');
const submit = byId('liffSendMessage');
const statusLine = byId('status');
const connection = byId('connection');
const sdk = window.liff;
let ready = false;
let loggedIn = false;
let inClient = false;
let busy = false;
let sent = false;

// V2 links distinguish literal "+" from spaces. The old fallback (including
// JSON and unescaped "=" in values) uses form encoding and the first value.
function readQuery(query) {
    const values = Object.create(null);
    if (!query) return values;

    let pairs;
    try {
        const decoded = decodeURI(query);
        if (!/["\\\u0000-\u001f]/.test(decoded)) pairs = decoded.split('&');
    } catch {
        // URLSearchParams tolerates malformed percent escapes.
    }
    if (pairs && pairs.every(pair => /^[^=]*=[^=]*$/.test(pair))) {
        for (const pair of pairs) {
            const [key, value] = pair.split('=');
            // Match the legacy second pass on escaped reserved characters.
            values[key] = value.replace(/%u([\da-fA-F]{4})|%([\da-fA-F]{2})/g,
                (_, wide, byte) => String.fromCharCode(parseInt(wide || byte, 16)));
        }
    } else {
        new URLSearchParams(query).forEach((value, key) => {
            if (!(key in values)) values[key] = value;
        });
    }
    return values;
}

function getParameterByName(name) {
    return params[name] || null;
}

function setStatus(message = '', kind = '') {
    statusLine.textContent = message;
    statusLine.dataset.kind = kind;
}

function isTokenType() {
    return typeSelect.value === 'liffToken' || typeSelect.value === 'genToken';
}

function updateControls() {
    const token = isTokenType();
    const connecting = !ready && byId('retry').hidden;
    const locked = connecting || busy || sent;
    typeSelect.disabled = locked;
    share.disabled = locked || token;
    fields.querySelectorAll('input, textarea, button').forEach(el => { el.disabled = locked; });
    const scan = byId('scanAgain');
    if (scan) scan.hidden = !ready || !loggedIn || !inClient || typeof sdk.scanCode !== 'function';
    form.setAttribute('aria-busy', String(connecting || busy));
    byId('sharing').hidden = token;
    byId('destination').textContent = share.checked
        ? '傳送前可選擇好友或群組' : '傳送至目前的 LINE 聊天室';
    byId('liffLogin').hidden = !ready || loggedIn || inClient;
    byId('liffLogout').hidden = !ready || !loggedIn || inClient;
    submit.hidden = !connecting && (!ready || !loggedIn);
    submit.disabled = !ready || !loggedIn || locked || typeSelect.value === 'choose' || (!inClient && !token);
    submit.querySelector('svg').toggleAttribute('hidden', token);
    let label = share.checked ? '選擇對象並分享' : '傳送訊息';
    if (token) label = byId('liffToken').value ? '隱藏憑證'
        : typeSelect.value === 'genToken' ? '生成 LIFF token' : '查看 LIFF token';
    if (connecting) label = '連線中…';
    if (busy) label = '處理中…';
    if (sent) label = '已傳送';
    submit.querySelector('span').textContent = label;
}

function addField(id, title, placeholder, kind = 'text') {
    const group = document.createElement('div');
    group.className = 'field';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = title;
    const control = document.createElement(kind === 'textarea' ? 'textarea' : 'input');
    if (kind === 'textarea') {
        control.rows = id === 'messages' ? 5 : 3;
    } else {
        control.type = kind;
    }
    control.id = id;
    control.placeholder = placeholder;
    control.required = id !== 'liffToken';
    control.spellcheck = false;
    control.autocomplete = 'off';
    if (id !== 'qrResult' && id !== 'liffToken') control.value = params[id] || '';
    group.append(label, control);
    fields.appendChild(group);
    return control;
}

function initContent() {
    fields.textContent = '';
    const type = typeSelect.value;
    switch (type) {
        case 'text':
            addField('text', '文字訊息', '輸入要傳送的訊息', 'textarea');
            break;
        case 'image':
        case 'video':
        case 'audio':
            addField('downloadUrl', '下載網址', 'https://…', 'url');
            if (type !== 'audio') addField('previewUrl', '預覽網址', 'https://…', 'url');
            break;
        case 'sticker':
        case 'stickerimage': {
            addField('packageId', '貼圖包編號', '例如 446').inputMode = 'numeric';
            addField('stickerId', '貼圖編號', '例如 1988').inputMode = 'numeric';
            const animation = document.createElement('label');
            animation.className = 'toggle';
            animation.textContent = '動態貼圖';
            animation.hidden = type !== 'stickerimage';
            const toggle = document.createElement('input');
            toggle.type = 'checkbox';
            toggle.id = 'animation';
            toggle.checked = params.animation === 'yes';
            animation.appendChild(toggle);
            fields.appendChild(animation);
            break;
        }
        case 'messages':
            addField('messages', '訊息內容（JSON）', '[{"type":"text","text":"你好"}]', 'textarea');
            break;
        case 'messagesUrl':
            addField('messagesUrl', '訊息 JSON 網址', 'https://…/messages.json', 'url');
            break;
        case 'scanQr': {
            addField('qrResult', '掃描結果', '掃描二維碼或輸入內容', 'textarea');
            const scan = document.createElement('button');
            scan.id = 'scanAgain';
            scan.type = 'button';
            scan.className = 'link';
            scan.textContent = '重新掃描';
            scan.addEventListener('click', () => scanCodeQr(false));
            fields.appendChild(scan);
            break;
        }
        case 'genToken':
            addField('lineAuthKey', '驗證密鑰', 'Line Auth Key', 'password');
            // Both token modes use the same local-only result field.
        case 'liffToken':
            addField('liffToken', 'LIFF token', '憑證尚未顯示').readOnly = true;
            break;
    }
}

function showContext() {
    if (!ready) return;
    if (!loggedIn) {
        setStatus(inClient ? '請從 LINE 聊天室重新開啟。' : '請從 LINE 聊天室開啟此工具，才能傳送訊息。');
    } else if (isTokenType()) {
        setStatus('憑證只會顯示在此頁，不會傳送到聊天室。請勿分享給他人。');
    } else if (!inClient) {
        setStatus('請從 LINE 聊天室開啟此工具，才能傳送訊息。');
    } else {
        setStatus();
    }
}

function changeType() {
    initContent();
    showContext();
    updateControls();
    if (typeSelect.value === 'scanQr') scanCodeQr(false);
}

class InputError extends Error {}

function invalid(id, message) {
    byId(id).setAttribute('aria-invalid', 'true');
    throw new InputError(message);
}

function validateFields() {
    for (const input of fields.querySelectorAll('[required]')) {
        if (!input.value.trim()) invalid(input.id, '請填寫' + input.labels[0].textContent + '。');
        if (input.type === 'url') {
            try {
                const url = new URL(input.value, input.id === 'messagesUrl' ? location.href : undefined);
                if (!['https:', 'http:'].includes(url.protocol)) throw new Error();
            } catch {
                invalid(input.id, '請確認' + input.labels[0].textContent + '的格式。');
            }
        }
    }
}

function parseMessages(value, id) {
    let messages;
    try {
        messages = JSON.parse(value);
    } catch {
        invalid(id, '無法解析 JSON，請檢查訊息內容。');
    }
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 5 ||
        messages.some(item => !item || typeof item.type !== 'string' || !item.type.trim())) {
        invalid(id, '請提供含 1 至 5 則訊息的 JSON 陣列，每則訊息都需要 type。');
    }
    return messages;
}

function getText(url) {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('GET', url, true);
        request.timeout = 15000;
        request.onload = () => {
            if (request.status >= 200 && request.status < 300) {
                resolve(request.responseText);
            } else {
                reject(new InputError('讀取失敗（HTTP ' + request.status + '），請確認網址或服務狀態。'));
            }
        };
        request.ontimeout = () => reject(new InputError('讀取逾時，請稍後再試。'));
        request.onerror = request.onabort = () => reject(new InputError('無法讀取資料，請確認網路與網址存取權限。'));
        request.send();
    });
}

function withTimeout(promise, ms) {
    let timer;
    const limit = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timeout')), ms);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

async function getProfile() {
    try {
        return await withTimeout(sdk.getProfile(), 3000);
    } catch {
        return {};
    }
}

// Retain the deployed V2 profile template and its own deep links. The existing
// selector does not expose profile, so a URL alone cannot trigger this action.
function profileMessage(profile) {
    const name = profile.displayName || 'Unknown';
    const picture = profile.pictureUrl || 'https://i.imgur.com/ZD6XFET.png';
    const app = 'line://app/1657022499-njBkN1k3?auto=yes&type=';
    return {
        type: 'flex', altText: 'Profile ' + name,
        contents: {
            type: 'bubble',
            hero: {
                type: 'image', url: picture, size: 'full', aspectRatio: '1:1', aspectMode: 'cover',
                action: { type: 'uri', uri: app + 'image&downloadUrl=' + picture + '&previewUrl=' + picture }
            },
            body: {
                type: 'box', layout: 'vertical', contents: [
                    { type: 'text', text: name, align: 'center', weight: 'bold', size: 'xl' },
                    {
                        type: 'box', layout: 'vertical', margin: 'lg', spacing: 'sm',
                        contents: [{ type: 'text', text: profile.statusMessage || '', wrap: true,
                            color: '#666666', size: 'sm', maxLines: 5, flex: 5 }]
                    }
                ]
            },
            footer: {
                type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
                    { type: 'button', style: 'primary', height: 'sm', color: '#02afff',
                        action: { type: 'uri', label: 'Open Chat', uri: 'https://line.me/ti/g2/JGUODBE4RE' } },
                    { type: 'button', style: 'primary', height: 'sm',
                        action: { type: 'uri', label: 'Profile', uri: app + 'profile' } },
                    { type: 'spacer', size: 'sm' }
                ]
            }
        }
    };
}

async function buildMessages(type) {
    switch (type) {
        case 'text':
        case 'scanQr':
            return [{ type: 'text', text: byId(type === 'text' ? 'text' : 'qrResult').value }];
        case 'image':
        case 'video':
            return [{ type, originalContentUrl: byId('downloadUrl').value, previewImageUrl: byId('previewUrl').value }];
        case 'audio':
            return [{ type, originalContentUrl: byId('downloadUrl').value, duration: 60000 }];
        case 'sticker':
            return [{ type, packageId: byId('packageId').value, stickerId: byId('stickerId').value }];
        case 'stickerimage': {
            const file = byId('animation').checked ? 'sticker_animation' : 'sticker';
            const imageUrl = 'https://stickershop.line-scdn.net/stickershop/v1/sticker/' +
                byId('stickerId').value + '/IOS/' + file + '@2x.png';
            const uri = 'line://shop/sticker/detail/' + byId('packageId').value;
            const profile = await getProfile();
            return [{
                type: 'template',
                altText: (profile.displayName || 'Unknown') + ' sent a sticker.',
                template: { type: 'image_carousel', columns: [{ imageUrl, action: { type: 'uri', uri } }] }
            }];
        }
        case 'messages':
            return parseMessages(byId('messages').value, type);
        case 'messagesUrl':
            return parseMessages(await getText(byId('messagesUrl').value), type);
        case 'profile':
            return [profileMessage(await getProfile())];
        default:
            throw new InputError('請先選擇訊息類型。');
    }
}

async function sendLiffMessage() {
    if (!ready || !loggedIn || !inClient || busy || sent || isTokenType()) return;
    const usePicker = share.checked;
    busy = true;
    try {
        validateFields();
        if (usePicker && !sdk.isApiAvailable('shareTargetPicker')) {
            throw new InputError('目前無法選擇分享對象，請確認 LINE 版本與分享權限。');
        }
        updateControls();
        setStatus(usePicker ? '正在準備分享…' : '正在傳送訊息…');
        const messages = await buildMessages(typeSelect.value);
        if (usePicker) {
            const result = await sdk.shareTargetPicker(messages);
            if (result && result.status === 'success') setStatus('已分享訊息。', 'success');
            else setStatus('分享視窗已關閉。');
        } else {
            await sdk.sendMessages(messages);
            sent = true;
            setStatus('訊息已傳送。', 'success');
            try {
                await sdk.closeWindow();
            } catch {
                setStatus('訊息已傳送，請手動關閉視窗。', 'success');
            }
        }
    } catch (error) {
        const fallback = usePicker ? '分享失敗，請稍後再試。'
            : '傳送失敗，請確認已從 LINE 聊天室開啟，並允許傳送訊息。';
        setStatus(error instanceof InputError ? error.message : fallback, 'error');
    } finally {
        busy = false;
        updateControls();
        const invalidField = fields.querySelector('[aria-invalid]');
        if (invalidField) invalidField.focus();
    }
}

async function scanCodeQr(autoSend) {
    if (!ready || !loggedIn || !inClient || busy || sent) return;
    const result = byId('qrResult');
    if (typeof sdk.scanCode !== 'function') {
        setStatus('目前的 LINE 版本不支援掃描，請手動輸入內容。', 'error');
        return;
    }
    busy = true;
    updateControls();
    setStatus('等待掃描二維碼…');
    try {
        const scan = await withTimeout(sdk.scanCode(), 60000);
        if (!scan || !scan.value) {
            setStatus('已取消掃描。');
            return;
        }
        result.value = scan.value;
        result.removeAttribute('aria-invalid');
        setStatus();
    } catch {
        setStatus('掃描未完成，請重新掃描或手動輸入。', 'error');
        return;
    } finally {
        busy = false;
        updateControls();
    }
    if (autoSend) await sendLiffMessage();
}

// Credentials are only revealed by a manual action, never passed to chat APIs.
async function toggleToken() {
    if (!ready || !loggedIn || busy || !isTokenType()) return;
    const output = byId('liffToken');
    if (output.value) {
        output.value = '';
        updateControls();
        return;
    }
    busy = true;
    try {
        validateFields();
        updateControls();
        const token = typeSelect.value === 'genToken'
            ? await getText('generateToken.php?lineAuthKey=' + encodeURIComponent(byId('lineAuthKey').value))
            : sdk.getAccessToken();
        if (!token || !token.trim() || /^\s*</.test(token)) throw new InputError('無法取得憑證，請確認登入或服務狀態。');
        if (!document.hidden) output.value = token;
        showContext();
    } catch (error) {
        setStatus(error instanceof InputError ? error.message : '無法取得憑證。', 'error');
    } finally {
        busy = false;
        updateControls();
    }
}

async function initLiff(id) {
    try {
        await withTimeout(sdk.init({ liffId: id }), 15000);
        loggedIn = sdk.isLoggedIn();
        inClient = sdk.isInClient();
    } catch {
        connection.dataset.state = 'error';
        connection.textContent = '尚未連線';
        setStatus('無法連線至 LINE，請確認網路後再試。', 'error');
        byId('retry').hidden = false;
        updateControls();
        return;
    }

    ready = true;
    connection.dataset.state = loggedIn ? 'ready' : '';
    connection.textContent = !loggedIn ? '尚未登入 LINE' : inClient ? '已連線至 LINE' : '已登入 LINE・外部瀏覽器';
    updateControls();
    showContext();
    if (params.type && typeSelect.value === 'choose') {
        setStatus('不支援此訊息類型，請重新選擇。', 'error');
        return;
    }
    if (!loggedIn || !inClient || isTokenType()) return;
    const autoSend = params.auto === 'yes' && typeSelect.value !== 'choose';
    if (typeSelect.value === 'scanQr') await scanCodeQr(autoSend);
    else if (autoSend) await sendLiffMessage();
}

function registerButtonHandlers() {
    typeSelect.addEventListener('change', changeType);
    share.addEventListener('change', () => {
        updateControls();
        showContext();
    });
    fields.addEventListener('input', event => {
        event.target.removeAttribute('aria-invalid');
        if (event.target.id === 'lineAuthKey') {
            byId('liffToken').value = '';
            updateControls();
        }
        showContext();
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (isTokenType()) toggleToken();
        else sendLiffMessage();
    });
    byId('liffLogin').addEventListener('click', async () => {
        try {
            if (!loggedIn && !inClient) await sdk.login();
        } catch {
            setStatus('無法登入 LINE，請稍後再試。', 'error');
        }
    });
    byId('liffLogout').addEventListener('click', async () => {
        if (!loggedIn || inClient) return;
        try {
            await sdk.logout();
            location.reload();
        } catch {
            setStatus('無法登出 LINE，請稍後再試。', 'error');
        }
    });
    byId('retry').addEventListener('click', () => location.reload());
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && isTokenType()) {
            byId('liffToken').value = '';
            updateControls();
        }
    });
}

liffId = getParameterByName('liffId') || liffId;
typeSelect.value = getParameterByName('type') || 'choose';
if (typeSelect.selectedIndex < 0) typeSelect.value = 'choose';
share.checked = params.share === 'yes';
initContent();
updateControls();
registerButtonHandlers();
initLiff(liffId);

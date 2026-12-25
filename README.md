# LINE LIFF 自動發訊息工具

正式入口為 `index.html`，使用 LIFF SDK `2.11.1`，預設 LIFF ID 為 `2002176325-KPVblQZJ`。使用 PHP 入口時，`index.php` 會把原始查詢字串帶到 `/index.html`。

## 現有連結

| 參數 | 行為 |
| --- | --- |
| `liffId` | 非空值會覆寫預設 ID |
| `type` | 指定下表中的模式，未指定時由使用者選擇 |
| `auto=yes` | 在 LINE 內完成初始化和登入後，自動處理指定的訊息。掃碼會等到有結果才傳送 |
| `share=yes` | 開啟分享對象選擇器。取消或失敗時不會改送到目前聊天室 |
| `animation=yes` | 貼圖圖片使用動態圖檔 |

| `type` | 內容 |
| --- | --- |
| `text` | `text` |
| `image`、`video` | `downloadUrl`、`previewUrl` |
| `audio` | `downloadUrl`，沿用 60000 毫秒 |
| `sticker`、`stickerimage` | `packageId`、`stickerId` |
| `messages` | `messages` 為含 1 至 5 則訊息的 JSON 陣列，每則需要 `type`。詳見 [LINE 訊息格式](https://developers.line.biz/en/reference/liff/#send-messages) |
| `messagesUrl` | `messagesUrl` 以 GET 讀取同格式的 JSON。跨來源時需要對方允許存取 |
| `scanQr` | 掃描後填入 `qrResult`。現行版本使用 [scanCode](https://developers.line.biz/en/reference/liff/#scan-code)，不支援時可手動輸入 |
| `liffToken`、`genToken` | 手動查看憑證。`genToken` 保留原有 `lineAuthKey` 參數與後端介面 |

一般訊息直送成功後自動關窗。使用分享選擇器時保留頁面。請從 LINE 聊天室開啟並確認已授予傳送權限。

建立新連結時，請對每個參數值使用 `encodeURIComponent`，尤其是含有查詢字串的媒體網址、JSON、空格與加號。舊連結的兩種解析規則仍保留，一般文字中的裸 `+` 會保留，含 JSON 引號等特殊格式時則依表單編碼視為空格。

## 上線注意事項

- **憑證行為有變更。** `liffToken` 和 `genToken` 只允許手動在頁面查看，`auto=yes` 與 `share=yes` 不會取得或轉送憑證。若有依賴舊版自動傳送憑證的流程，部署前須先確認影響。
- 手動生成憑證仍會向同站的 `generateToken.php` 傳送 GET 請求。此專案沒有附該服務。保留主機既有端點，避免將真實密鑰寫進可分享的網址、測試資料或存取紀錄。
- 請一起發佈 `index.html`、`app.css` 和 `liff-starter-V2.min.js`。有使用 PHP 入口的主機也需更新 `index.php`。若使用 CDN，請同步更新入口快取。回復舊版時也需一併回復入口與腳本。
- 網頁不需要 Node.js。舊版 `liff-starter.js`、`liff-starter.min.js` 和第三方檔案保留在原路徑，V2 頁面不會載入它們。

## 維護與測試

修改 `liff-starter-V2.js` 或 `app.css` 後執行建置，產生 V2 壓縮檔並同步 HTML 內的檔案版本。請勿手動編輯壓縮檔。

```sh
npm --prefix tests ci
(cd tests && npx playwright install chromium webkit firefox)
npm --prefix tests run build
npm --prefix tests test
BROWSER=webkit npm --prefix tests test
BROWSER=firefox npm --prefix tests test
```

測試直接載入正式入口和壓縮檔，攔截所有網頁請求，以模擬的 LIFF、外部 JSON 和憑證回應驗證流程。測試不會登入真實帳號或傳送訊息。上線前仍建議在測試聊天室以實機驗證授權、分享、掃碼及自動關窗。

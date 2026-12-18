# IP 地址詳情查詢

免註冊、免 API Key 的 IP 地址詳情與純淨度查詢工具。純前端（HTML + CSS + 原生 JavaScript），不需要建置步驟，也不需要任何伺服器端程式，可直接放到 Cloudflare Pages、Vercel、Netlify、GitHub Pages 等靜態託管平台。

## 功能

- **自動偵測**：開啟頁面即顯示目前連線的 IP 資訊
- **手動查詢**：輸入任一 IPv4 / IPv6 地址
- **一鍵重新查詢**、**一鍵複製**（IP 或全部欄位）、**分享連結**（`?ip=…&lang=…&tab=…`）
- **純淨度檢測**：多來源綜合評分（見下方）
- **批量查詢**：一次最多 50 個 IP，可匯出 CSV
- **查詢歷史**（localStorage，最多 30 筆）與**隱私模式**（開啟後不記錄）
- **卡片 / 表格**兩種呈現方式、**淺色 / 深色 / 跟隨系統**主題
- **地圖**（OpenStreetMap 嵌入，另附 Google 地圖連結）、**國旗圖示**
- **離線**：Service Worker 快取介面檔案，離線時顯示上次結果；查詢資料一律即時取得，不快取
- **自動重試**：每個來源逾時 4 秒、失敗重試一次，再依序換下一個來源；錯誤會顯示 HTTP 狀態碼
- **響應式**：桌面版側邊欄 + 卡片；行動版垂直堆疊、按鈕觸控友善

## 顯示欄位

| 欄位 | 來源 |
| --- | --- |
| IP、國家代碼、國家/地區、州/省、城市、經緯度、時區、ASN、組織 | 地理資料來源（依序備援） |
| 時間戳記、IATA、HTTP 版本、TLS/SSL 版本、User Agent | Cloudflare `/cdn-cgi/trace`（僅限本機連線） |

國家名稱用瀏覽器內建的 `Intl.DisplayNames` 依介面語言顯示；時間依使用者所在時區格式化。

## 多語言

正體中文、English、日本語、한국어、Español、Français、Deutsch、Português、Русский、Tiếng Việt、ไทย、Bahasa Indonesia。

- 介面文字在 `i18n/<語言>.json`，缺字時退回英文
- 語言判定順序：網址 `?lang=` → 使用者上次選擇 → 瀏覽器語言 → 正體中文
- 所有中文語系（`zh`、`zh-*`）一律使用正體中文
- 新增語言：複製 `i18n/en.json` 翻譯後，在 `js/i18n.js` 的 `LANGS` 與 `sw.js` 的 `SHELL` 各加一行；`node scripts/check-i18n.mjs` 會檢查鍵值是否齊全

## 資料來源

全部免 API Key、支援 CORS，由瀏覽器直接呼叫：

| 用途 | 來源 |
| --- | --- |
| 連線資訊 | 同網域 `/cdn-cgi/trace`（部署在 Cloudflare 時）→ `www.cloudflare.com` → `1.1.1.1` → `one.one.one.one` |
| 地理資料 | [ipwho.is](https://ipwhois.io/) → [ipquery.io](https://ipquery.io/) → [geojs.io](https://www.geojs.io/) → [freeipapi.com](https://freeipapi.com/) → [ipinfo.io](https://ipinfo.io/) |
| 純淨度 | [ipquery.io](https://ipquery.io/)、[iplocate.io](https://www.iplocate.io/)、[freeipapi.com](https://freeipapi.com/) |
| 黑名單（DNSBL） | 經 DNS-over-HTTPS（Cloudflare，備援 Google）查詢：dan.me.uk Tor exit、DroneBL、SpamCop、Barracuda、UCEPROTECT L1、PSBL、s5h.net |

各來源的免費額度與使用條款以其官網為準（例如 ipwho.is 免費方案限非商業用途）。Spamhaus 會拒絕來自公共 DNS 解析器的查詢，所以不列入。

## 純淨度評分

每個來源先各自算分（滿分 100）：Tor −45、代理 −25、VPN −25、機房/主機商 −30、濫用紀錄 −20；ipquery.io 另以其風險分數設上限。之後依權重平均（freeipapi.com 只有代理一項，權重 0.5），每列入一個 DNSBL 再扣 8 分（最多扣 30）；任一來源判定為 Tor 時總分上限 40。

| 分數 | 等級 |
| --- | --- |
| 85–100 | 純淨 |
| 65–84 | 低風險 |
| 40–64 | 中度風險 |
| 0–39 | 高風險 |

各資料庫判定標準不同，結果僅供參考。

## 本機預覽

```bash
python3 -m http.server 8000
# 開啟 http://localhost:8000
```

需要用 HTTP 伺服器開啟（直接開檔案會讀不到 `i18n/*.json`）。本機沒有 `/cdn-cgi/trace`，會自動改用 Cloudflare 公開端點。

## 部署

整個資料夾就是輸出，沒有建置步驟。

- **Cloudflare Pages**：建置指令留空、輸出目錄 `/`。同網域 `/cdn-cgi/trace` 可用，連線資訊最準確。`_headers` 會套用 HSTS 等安全標頭。
- **Netlify**：發佈目錄 `/`，`_headers` 同樣有效。
- **Vercel**：Framework 選 Other、輸出目錄 `.`，標頭設定在 `vercel.json`。
- **GitHub Pages**：Settings → Pages → Source 選 GitHub Actions，再手動執行 `Deploy to GitHub Pages (manual)`。

自訂網域與 HTTPS 憑證在各平台後台設定；頁面另有 `upgrade-insecure-requests`，平台也都預設強制 HTTPS。

### GitHub Actions

- `ci.yml`：push / PR 時檢查 JS 語法與 i18n 檔，**不部署**
- `deploy-cloudflare-pages.yml`、`deploy-github-pages.yml`：**目前只能手動觸發**。要改成 push 自動部署與 PR 預覽，把檔案開頭註解裡的 `push` / `pull_request` 加進 `on:`，並設定 Secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`，Variables：`CF_PAGES_PROJECT`

## 安全與隱私

- 不儲存任何敏感資訊；歷史只存在使用者自己的瀏覽器，隱私模式下完全不寫入
- 無伺服器端程式、無 API Key
- Content-Security-Policy 只允許上列資料來源

## 檔案結構

```
index.html               頁面
css/style.css            樣式（含深色主題、響應式）
js/i18n.js               多語言載入
js/sources.js            資料來源、重試、純淨度、DNSBL
js/app.js                介面邏輯
i18n/*.json              各語言文字
sw.js                    Service Worker（離線快取）
manifest.webmanifest     PWA 設定
_headers / vercel.json   安全標頭
scripts/check-i18n.mjs   i18n 檢查
```

## 擴充方向

- [x] 批量查詢
- [x] 隱私模式
- [x] 深色模式
- [x] IP 純淨度多來源檢測
- [ ] 歷史資料庫（伺服器端儲存）
- [ ] 對外 REST API（需伺服器端，與純前端定位不同）

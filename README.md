<div align="center">

🇻🇳 **Tiếng Việt** · [🇬🇧 English](README.en.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg">
  <img src="docs/media/logo-light.svg" alt="Logo MarketLens" width="88" height="88">
</picture>

# MarketLens

### Terminal giao dịch mã nguồn mở: biểu đồ kiểu TradingView, Market Replay và thực thi MT5 đa tài khoản

Phân tích, luyện tập, quản trị rủi ro, đặt lệnh và đánh giá kết quả trong một workspace duy nhất.

[![Live](https://img.shields.io/badge/Live-tradingterminal.io.vn-00C853?style=flat-square)](https://tradingterminal.io.vn)
[![CI](https://github.com/DEVfancybear/MarketLens/actions/workflows/ci.yml/badge.svg)](https://github.com/DEVfancybear/MarketLens/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/DEVfancybear/MarketLens?style=flat-square)](https://github.com/DEVfancybear/MarketLens/stargazers)

![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Go](https://img.shields.io/badge/Go-00ADD8?style=flat-square&logo=go&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-000000?style=flat-square&logo=rust&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)

[**Dùng thử**](https://tradingterminal.io.vn) · [Tính năng](#tính-năng) · [Kiến trúc](#kiến-trúc) · [Chạy trên máy](#chạy-trên-máy) · [Đóng góp](#đóng-góp)

<img src="docs/media/demo.gif" alt="Vẽ Fib Retracement và Long Position trên dữ liệu BTCUSD thật, mở menu công cụ mô hình và bảng cảnh báo" width="100%">

</div>

---

## MarketLens là gì?

Trader thường phân tích trên một nền tảng, luyện tập trên một nền tảng khác, đặt lệnh
trên MetaTrader rồi ghi chép bằng bảng tính. MarketLens gộp cả vòng đó vào một ứng dụng web:

**Vẽ ý tưởng trên biểu đồ → chạy lại bằng Replay → lập kế hoạch Long/Short → kiểm tra rủi ro
→ gửi lệnh tới một hoặc nhiều tài khoản MT5 → nhận cảnh báo → xem lại trong nhật ký và thống kê.**

Phần biểu đồ được dựng trên [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts)
với giao diện và thao tác bám sát TradingView. Lệnh được kiểm tra rủi ro ở backend Rust
trước khi tới MetaTrader 5.

> Nếu dự án hữu ích với bạn, hãy để lại một ⭐. Đó là cách nhanh nhất để nhiều người tìm thấy dự án.

## Điểm nổi bật

| | |
| --- | --- |
| 🖊️ **87 công cụ vẽ** | Trendline, kênh, Fibonacci, Gann, Pitchfork, Elliott, mô hình hài hòa XABCD, Anchored VWAP, Volume Profile, Long/Short Position… |
| ⏪ **Market Replay** | Phát lại dữ liệu lịch sử từng nến và giao dịch mô phỏng ngay trong lúc replay |
| 📐 **Long/Short Position → lệnh thật** | Kéo entry, SL, TP trên biểu đồ, tính khối lượng theo rủi ro rồi gửi lệnh |
| 🛡️ **Rủi ro kiểm tra ở server** | Gateway Rust kiểm tra rủi ro, định tuyến copy-trade và chống gửi lệnh trùng |
| 👥 **Nhiều tài khoản MT5** | Một EA dùng chung cho mọi broker MT5 (FTMO, Exness…), mỗi tài khoản giữ trạng thái và giới hạn riêng |
| 🔔 **Cảnh báo giá và hình vẽ** | Báo qua ứng dụng, push trình duyệt, Telegram, Discord và webhook, kể cả khi đã đóng tab |
| 📓 **Nhật ký và thống kê** | P/L, win rate, profit factor, drawdown, expectancy, đường equity |
| 📜 **Trình soạn chỉ báo kiểu Pine** | Viết và thêm chỉ báo tùy biến lên biểu đồ |
| 🌐 **Song ngữ, desktop và mobile** | Tiếng Việt và tiếng Anh, có giao diện riêng cho điện thoại |

## Ảnh chụp

![Biểu đồ BTCUSD khung 5 phút với EMA 21, Fib Retracement, Long Position và watchlist](docs/media/terminal.png)

| Công cụ vẽ | Chỉ báo | Cảnh báo |
| --- | --- | --- |
| ![Menu công cụ mô hình: ABCD, XABCD, Head and Shoulders, Elliott](docs/media/drawing-tools.png) | ![Hộp thoại Indicators, metrics and strategies](docs/media/indicators.png) | ![Bảng tạo cảnh báo với các kênh thông báo](docs/media/alerts.png) |

Tất cả ảnh được chụp từ bản live [tradingterminal.io.vn](https://tradingterminal.io.vn) với dữ liệu thị trường thật.

## Tính năng

<details open>
<summary><b>Biểu đồ và phân tích</b></summary>

- Biểu đồ đa khung thời gian, nhiều tab và layout, lưu template và workspace theo tài khoản.
- Dữ liệu realtime từ **Binance, OANDA, FXCM, IC Markets, TwelveData và MT5**, với đúng một
  subscription cho mỗi symbol.
- Thư viện chỉ báo, trình soạn chỉ báo kiểu Pine, watchlist và object tree.
- Giao diện mô phỏng sát khung Supercharts của TradingView, có theme sáng và tối.

</details>

<details>
<summary><b>87 công cụ vẽ</b></summary>

| Nhóm | Công cụ |
| --- | --- |
| Đường | Trendline, Ray, Extended Line, Trend Angle, Horizontal Line và Ray, Vertical, Cross Line, Info Line |
| Kênh | Parallel Channel, Flat Top/Bottom, Disjoint Channel, Regression Trend |
| Fibonacci | Retracement, Extension, Channel, Time Zone, Speed Fan, Speed Arcs, Circles, Spiral, Wedge, Trend-based Fib Time |
| Gann và Pitchfork | Gann Fan, Gann Square, Gann Box, Pitchfork, Schiff, Modified Schiff, Inside Pitchfork, Pitchfan |
| Mô hình | ABCD, XABCD, Triangle, Three Drives, Head & Shoulders, Elliott Impulse, Correction, Triangle, Double và Triple Combo |
| Dự phóng và khối lượng | Long và Short Position, Price/Date Range, Forecast, Bars Pattern, Ghost Feed, Anchored VWAP, Fixed và Anchored Volume Profile |
| Hình và chú thích | Rectangle, Rotated Rectangle, Circle, Ellipse, Triangle, Arc, Curve, Path, Polyline, Brush, Highlighter, Text, Note, Callout, Comment, Signpost, Flag, Arrow, Emoji, Table, Image… |

Các công cụ vẽ có snapshot test bằng Playwright để giữ hình vẽ ổn định qua từng bản cập nhật.

</details>

<details>
<summary><b>Replay, mô phỏng và giao dịch</b></summary>

- Market Replay đồng bộ với backend, chạy theo từng nến, có lệnh mô phỏng.
- Ticket giao dịch tính khối lượng theo số tiền rủi ro, kèm xác nhận và giới hạn khối lượng phía client.
- Một Expert Advisor MQL5 dùng chung cho mọi broker. EA ghép cặp với backend bằng token dùng một lần,
  không cần nhập mật khẩu broker vào trình duyệt.
- Gateway Rust xử lý định tuyến, sizing, kiểm tra rủi ro và vòng đời lệnh idempotent cho từng đích copy.
- Tài khoản Demo và Live đi cùng một luồng. Mọi lỗi đều dừng lệnh (fail-closed).

</details>

<details>
<summary><b>Cảnh báo, nhật ký và thống kê</b></summary>

- Cảnh báo theo giá và theo vùng hình học đã vẽ. Bộ đánh giá phía server tiếp tục chạy khi trình duyệt đã đóng.
- Kênh nhận cảnh báo: thông báo trong ứng dụng, Firebase push, Telegram, Discord và webhook.
- Nhật ký giao dịch và trang thống kê hiệu suất có đường equity.

</details>

## Kiến trúc

```mermaid
flowchart LR
    subgraph Browser["Trình duyệt · Next.js 16 / React 19"]
        UI[Chart · Drawing · Replay · Trade]
        MDS[MarketDataService]
    end
    subgraph Providers["Dữ liệu thị trường"]
        P[Binance · OANDA · FXCM<br/>IC Markets · TwelveData]
    end
    subgraph Backend["Backend"]
        GO[Go API / BFF :8080]
        RS[Rust execution gateway<br/>:8790 / :8791 loopback]
        PG[(PostgreSQL)]
        PY[Python MT5 sidecar :8765]
    end
    MT5[MetaTrader 5 + MarketLens EA<br/>mỗi tài khoản một terminal]

    MDS <-- WebSocket --> P
    UI -- session --> GO
    GO --> PG
    GO -- loopback admin --> RS
    RS --> PG
    MT5 -- HTTPS /execution-ea --> GO
    PY -- ws loopback --> GO
```

- **Go** là ranh giới bảo mật với trình duyệt: xác thực, gắn chủ sở hữu, CRUD, replay, alert.
- **Rust** là nơi duy nhất quyết định việc thực thi: rủi ro, định tuyến và trạng thái lệnh.
  Cả hai cổng Rust chỉ lắng nghe trên loopback.
- **Trình duyệt** không bao giờ thấy admin token hay mật khẩu broker. Thông tin đăng nhập broker
  của tài khoản managed nằm trong Windows Credential Manager, không lưu trong PostgreSQL.

Chi tiết: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) ·
[frontend/docs/ARCHITECTURE.md](frontend/docs/ARCHITECTURE.md) ·
[backend/README.md](backend/README.md)

## Công nghệ

| Phần | Công nghệ |
| --- | --- |
| Frontend | Next.js 16, React 19, TypeScript strict, Jotai, TanStack Query, Tailwind CSS, Lightweight Charts 5 |
| API | Go, PostgreSQL, migration forward-only, sqlc |
| Thực thi | Rust workspace: `execution-domain`, `execution-engine`, `execution-adapters`, `execution-gateway` |
| MT5 | Expert Advisor MQL5, sidecar Python dùng package `MetaTrader5` |
| Xác thực và thông báo | Firebase Auth đổi sang session backend, Firebase Cloud Messaging |
| Kiểm thử | Node test runner, Playwright (snapshot công cụ vẽ), `go test`, `cargo test`, GitHub Actions |

## Chạy trên máy

### Cách nhanh: chỉ frontend

Cần **Node.js 22** trở lên.

```bash
git clone https://github.com/DEVfancybear/MarketLens.git
cd MarketLens/frontend
npm install
npm run dev
# mở http://localhost:3000
```

Ở chế độ này, `npm run dev` proxy HTTP và WebSocket tới API đang chạy tại
`api.tradingterminal.io.vn`. Bạn không cần dựng Go, PostgreSQL hay Rust để làm việc với giao diện,
biểu đồ và công cụ vẽ. Khi đăng nhập, mọi thao tác dùng tài khoản thật trên server đó.

### Chạy đầy đủ backend

Cần **Go** (phiên bản trong `backend/go.mod`), **PostgreSQL** và **Rust stable**.
Phần MT5 cần thêm **Windows**, **Python** và **MetaTrader 5**.

```bash
# 1. Cấu hình
cp backend/.env.example backend/.env        # đặt DATABASE_URL, AUTH_JWT_SECRET, ...
cp frontend/.env.example frontend/.env.local

# 2. Go API
cd backend
make migrate-up
make run                                    # http://127.0.0.1:8080

# 3. Rust execution gateway (terminal khác)
cd backend/execution
cargo run -p execution-gateway

# 4. Frontend trỏ về backend local
#    thêm DEV_API_UPSTREAM=http://127.0.0.1:8080 vào frontend/.env.local
cd frontend && npm run dev
```

Toàn bộ biến môi trường được mô tả trong [backend/docs/CONFIGURATION.md](backend/docs/CONFIGURATION.md).
Cách kết nối tài khoản MT5 xem tại [backend/README.md](backend/README.md#mt5-account-setup).

### Kiểm thử

```bash
cd frontend && npm run typecheck && npm run lint && npm run test:drawing && npm run test:replay
cd backend && go test ./... && go vet ./...
cd backend/execution && cargo test --workspace
```

## Cấu trúc thư mục

```text
frontend/                 Ứng dụng Next.js (chart, drawing, replay, trade, alerts, journal)
  src/components/chart/   Biểu đồ và engine vẽ (ToolRegistry, renderer, interaction)
  src/services/           Market data, replay, alert engine, execution client
  src/store/              Jotai stores (chartStore, marketDataStore, alertStore, ...)
backend/
  cmd/                    api, migrate, mt5-stream
  internal/               Domain, repository, HTTP của Go
  migrations/             Lịch sử schema PostgreSQL
  execution/              Rust workspace: domain, engine, adapters, gateway, mt5-vm-agent
  bridge/                 MT5 EA (MQL5) và các sidecar Python
docs/                     Kiến trúc, tiến độ, lộ trình, known issues, changelog
```

## Lộ trình

Công việc đang làm và sắp làm được cập nhật liên tục trong [docs/NEXT_TASKS.md](docs/NEXT_TASKS.md).
Các tính năng đã hoàn thành nằm trong [docs/CURRENT_PROGRESS.md](docs/CURRENT_PROGRESS.md) và
[docs/CHANGELOG.md](docs/CHANGELOG.md). Các lỗi đã biết nằm trong [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md).

## Đóng góp

Mọi đóng góp đều được hoan nghênh: báo lỗi, đề xuất tính năng, thêm công cụ vẽ, thêm nhà cung
cấp dữ liệu hay sửa tài liệu.

1. Mở [issue](https://github.com/DEVfancybear/MarketLens/issues) để mô tả lỗi hoặc ý tưởng.
2. Fork repo, tạo branch và gửi pull request.
3. Trước khi gửi, chạy `npm run typecheck` và các test liên quan. CI sẽ chạy frontend, Go và Rust.

Một số hướng dễ bắt đầu: thêm provider trong `frontend/src/services/market-data/providers/`,
thêm công cụ vẽ trong `frontend/src/components/chart/drawing/tools/plugins/`, hoặc dịch giao diện.

## Bảo mật

Nếu phát hiện lỗ hổng bảo mật, vui lòng không mở issue công khai mà báo cáo riêng qua
[GitHub Security Advisories](https://github.com/DEVfancybear/MarketLens/security/advisories/new).
Mô hình bảo mật được mô tả trong [docs/SECURITY.md](docs/SECURITY.md).

## Tuyên bố miễn trừ

MarketLens là công cụ hỗ trợ phân tích và thực thi, không phải lời khuyên đầu tư và không hứa hẹn
lợi nhuận. Giao dịch có đòn bẩy có rủi ro mất vốn. Hãy thử trên tài khoản Demo trước khi dùng
tài khoản thật.

## Giấy phép

Phát hành theo [MIT License](LICENSE).

## Lịch sử star

[![Star History Chart](https://api.star-history.com/svg?repos=DEVfancybear/MarketLens&type=Date)](https://star-history.com/#DEVfancybear/MarketLens&Date)

# Đo độ trễ khi đổi khung thời gian và mã

Ngày 12/12/2026, Edge headless trên Windows, viewport 1440 × 900. Mỗi lượt dùng phiên khách mới với dữ liệu thật, đủ 8 chỉ báo tích hợp và 40 trendline trên **mỗi** mã EURUSDm, USDJPYm, AUDJPYm. Nạp trước lịch sử 1m, 5m, 15m. Mỗi lượt đổi khung thời gian 15 lần rồi đổi mã 15 lần. Chờ 150 ms giữa các thao tác, khoảng cách thực giữa hai lần nhấn có thêm thời gian xử lý của trình duyệt và Playwright.

## Kết quả khung hình

Ba lượt độc lập cho mỗi môi trường, tổng cộng 90 lần chuyển mỗi bên. Bản build cục bộ dùng cùng API live qua proxy loopback. Máy chủ live chưa nhận các thay đổi FE hoặc Go trong bản sửa này. Kết quả phản ánh cả tải máy và môi trường chạy. Thị trường ngoại hối đang nghỉ nên số liệu chưa bao quát tải tick dày.

| Môi trường | Thao tác | P95 từng lượt (ms) | Khung dài nhất từng lượt (ms) | Trung vị thời gian đổi tiêu đề từng lượt (ms) |
| --- | --- | --- | --- | --- |
| Live | Khung thời gian | 33,4 · 33,3 · 33,3 | 116,7 · 50,1 · 133,4 | 51,9 · 44,5 · 43,7 |
| Build sau sửa | Khung thời gian | 16,9 · 16,9 · 16,9 | 66,5 · 49,9 · 66,7 | 25,2 · 27,7 · 29,4 |
| Live | Mã | 33,3 · 50,0 · 16,9 | 83,3 · 133,4 · 49,9 | 43,7 · 57,8 · 33,9 |
| Build sau sửa | Mã | 16,9 · 16,9 · 16,9 | 33,3 · 50,5 · 33,3 | 23,2 · 21,1 · 25,8 |

- Khoảng cách giữa hai callback `requestAnimationFrame` có trung vị 16,7 ms. Live có 48/1.319 khoảng trên 33,4 ms (3,64%). Bản build cục bộ có 10/1.311 (0,76%). Tính ngưỡng trên số liệu thô trước khi làm tròn.
- Độ trễ tiêu đề đo từ `pointerdown` tới khung đầu tiên thấy tiêu đề chart thay đổi. Dữ liệu mạng và việc vẽ toàn bộ có thể hoàn tất sau đó.
- Kiểm tra mã trên giá hiện tại, khung thời gian, 8 nút ẩn chỉ báo, 3 pane phụ, các giá trị legend và số hình trong Object tree. Sau khi chuyển, đưa con trỏ qua hai nến rồi quay lại và kiểm tra giá trị legend thay đổi rồi trở về như cũ.
- Trình duyệt còn ghi nhận một số tác vụ dài. Qua Long Animation Frames API, khoảng dài nhất là 88 ms, trong đó JavaScript chiếm 68 ms. Khoảng này bao gồm công việc trước khi trình duyệt bắt đầu render nên khác phép đo giữa hai callback khung hình.
- So sánh ảnh sau khi quay lại EURUSDm 15m trên bản build cuối với ảnh lấy từ lượt kiểm tra hình ảnh trên live cho kết quả 0/847.060 pixel khác nhau. So sánh này chỉ bao phủ đúng cảnh đó.

## Bấm liên tiếp

Chạy thêm một phiên trên bản build cuối với `CHART_SWITCH_BURST=1`, bỏ thời gian chờ 150 ms. Ghi nhận đủ 15 lần đổi tiêu đề theo timeframe và 15 lần theo mã. Khoảng cách trung vị giữa các lần nhấn lần lượt là 88,2 và 71,8 ms. Trong 139 khoảng khung hình, giá trị lớn nhất là 18,1 ms. Đây là một lượt ngắn, tách riêng khỏi ba lượt trong bảng trên.

## Số lần thực thi trên frontend

Cùng bản dev với `?chartPerf=1`, đo sau khi đã vẽ và nạp dữ liệu. Bảng đếm số lần component chạy hoặc lệnh được gọi cho mỗi nhóm 15 thao tác. Bộ đếm legend chỉ tính phần điều khiển. Các giá trị vẫn cập nhật riêng theo con trỏ.

| Thao tác | PriceChart | DrawingLayer | Điều khiển legend | setData chỉ báo | applyOptions chỉ báo |
| --- | --- | --- | --- | --- | --- |
| Đổi khung thời gian | 45 → 30 | 30 → 15 | 60 → 0 | 885 → 315 | 885 → 0 |
| Đổi mã | 60 → 30 | 30 → 30 | 60 → 0 | 765 → 210 | 1.050 → 200 |

- Chart chỉ cập nhật định dạng giữa nhóm khung trong ngày và nhóm ngày trở lên khi đổi timeframe. Đổi múi giờ vẫn làm mới định dạng. Điểm đã chiếu lên trục thời gian được dùng lại nếu dữ liệu và các vị trí ngắt đường vẫn giữ nguyên.
- Dùng Map và Set để chọn series, lập thứ tự vẽ và tạo danh sách chuyển pane theo nhóm. Phần lập kế hoạch từ bậc hai xuống tuyến tính. Thư viện biểu đồ vẫn chịu chi phí thực hiện từng thay đổi.
- Khi kết thúc kéo k hình trong n hình, tra cứu theo ID từ O(n × k) xuống O(n + k). Chỉ tạo danh sách điểm nam châm của chỉ báo khi dùng.
- Chia sẻ chỉ mục thời gian cho các output thưa trên cùng bộ nến. Với dải hình Pine liên tiếp trên pane giá, dùng hai series chứa cực trị theo từng mốc thời gian và vẽ theo thứ tự gốc. Tập hợp cực trị mất O(p + t log t) với p điểm và t mốc khác nhau do cần sắp xếp mốc. Giữ cách vẽ riêng khi có giới hạn Replay hoặc thang giá riêng.

## Backend Go

Trung vị ba lần benchmark trên máy Windows dùng i7-10750H. Đây là thời gian tính cục bộ của bộ thực thi Pine, độc lập với phép đo trình duyệt. Kết quả có thể thay đổi theo tải máy.

| Bài đo | Trước | Sau |
| --- | --- | --- |
| VM tính đồng thời SMA, EMA, RMA, WMA, VWMA trên 2.000 nến, chu kỳ 50 | 1.140,28 ms | 8,20 ms |
| Bộ nhớ cấp phát trong bài VM | 88,06 MB | 3,35 MB |
| SMA trên 20.000 nến, chu kỳ 1.000 | 43,29 ms | 0,45 ms |

- Với chu kỳ L cố định, tính SMA, WMA và VWMA theo cửa sổ trượt từ O(n × L) xuống O(n). VM tái sử dụng trạng thái sau từng nến thay cho việc tính lại toàn bộ tiền tố. Với EMA, RMA chi phí VM từ O(n²) xuống O(n). VM lưu lịch sử để có thể xử lý khi đổi chu kỳ.
- Khi L thay đổi, VM dựng lại cửa sổ tương ứng. EMA và RMA cần duyệt lại phần lịch sử trước nến hiện tại. Trường hợp đổi chu kỳ ở mọi nến vẫn có thể là O(n²).
- Kiểm tra kết quả bằng cách đối chiếu với phép tính trực tiếp, bao gồm thiếu nến, lặp lại cùng một nến, đổi chu kỳ, khối lượng bằng 0 và khối lượng phân số chênh lệch nhiều bậc.

## Đo với đủ công cụ vẽ (22/12/2026)

`tests/browser/chartStress.spec.ts`: 87 hình (mỗi công cụ một hình), 8 chỉ báo tích hợp, dữ liệu thật. So bản trước (ad9175e4) và sau khi sửa, hai lượt xen kẽ, cùng máy.

Từ lúc nhấn tới khung đầu tiên đủ nến và chỉ báo, trung vị (CPU bình thường):

| Thao tác | Trước (ms) | Sau (ms) |
| --- | --- | --- |
| Chọn All/5Y/1Y… lần đầu | 317 · 198 | 34 · 59 |
| Chọn lại khoảng đã xem | 32 · 32 | 32 · 30 |
| Chọn mã khác sau khi chart đứng yên 5 giây | 382 · 159 | 24 · 13 |

Thời gian mất khung hình (ms) khi CPU chậm 4 lần, trong ngoặc là số khung trên 100 ms:

| Thao tác | Trước | Sau |
| --- | --- | --- |
| Rê chuột trên hình vẽ | 8.806 (24) · 9.812 (26) | 2.099 (0) · 1.906 (0) |
| Kéo và zoom | 5.715 (28) · 9.608 (20) | 4.770 (1) · 4.649 (1) |
| Bấm nhanh các khoảng đã xem | 2.093 (7) · 1.994 (8) | 1.534 (5) · 895 (5) |
| Bấm nhanh khung thời gian | 2.074 (7) · 3.476 (24) | 1.927 (7) · 2.696 (19) |
| Bấm nhanh các mã | 2.992 (23) · 3.843 (23) | 2.653 (20) · 3.210 (24) |

- Mã mà máy chủ chưa có dữ liệu vẫn mất khoảng 310–330 ms ở cả hai bản cho tới khi backend mới được triển khai.
- Production sau 320dc82d (phiên khách, một lượt, bấm ngay không dừng chuột): chọn khoảng lần đầu 84–402 ms, chọn lại 13–34 ms, mã chưa đọc 443 và 636 ms, mã sau khi chart đứng yên 5 giây 14 và 20 ms. Rê chuột không có khung nào trên 34 ms. Không có số đo production trước khi sửa để so sánh.
- Một lượt chọn khoảng lần đầu có khung 838 ms. Sáu lượt chạy lại không lặp lại.
- Giới hạn của việc tách lớp vẽ (kéo và zoom, CPU chậm 4 lần): 0 hình mất 1.578 · 823 ms, 87 hình mất 2.747 · 2.498 ms, 261 hình mất 5.581 · 6.265 ms. Phần còn lại khi không có hình là của thư viện biểu đồ.
- Độ trễ sự kiện (`inputP95`) của trình duyệt ẩn báo tới 1 giây khi chỉ nút bấm đổi màu. Ghi hình màn hình cho thấy nút đổi màu ngay.

### Sau khi tối ưu engine chỉ báo và bớt lượt chờ (22/12/2026)

So với bản ngay trước (109c2749).

Thời gian tính trên 5.000 nến thật, một lần chạy (ms):

| Chỉ báo | Trước, 1m / 1H | Sau, 1m / 1H |
| --- | --- | --- |
| FVG | 262 / 226 | 57 / 51 |
| ADR | 46 / 103 | 6,7 / 14,4 |
| RSI | 14 / 12 | 6,4 / 6,7 |
| VSA | 8 / 9 | 4,9 / 2,7 |
| MACD | 8 / 8 | 3,8 / 2,5 |
| SMA, EMA, VWAP | 2–3 | 0,8–1,4 |

Yêu cầu 8 chỉ báo đầu tiên của một mã mới, 5m. Hai máy chủ chạy cục bộ với cầu nối giả lập: nến thật, độ trễ đọc nến như đo trên production. Trung vị 8 mã, hai lượt:

| Trạng thái máy chủ | Trước (ms) | Sau (ms) |
| --- | --- | --- |
| Chưa có nến ngày của mã | 272 · 312 | 171 · 177 |
| Đã có nến ngày (bộ làm ấm nạp sẵn) | 279 · 259 | 114 · 108 |

Trình duyệt, dữ liệu production, CPU bình thường, từ lúc nhấn tới khung đủ nến và chỉ báo (ms):

| Thao tác | Trước | Sau |
| --- | --- | --- |
| All lần đầu, bấm ngay | 366 · 190 | 298 · 128 |
| Các khoảng khác ngay sau đó, trung vị | 34 · 32 | 33 · 30 |
| Mã chưa đọc | 141 và 138 · 167 và 78 | 151 và 145 · 143 và 164 |

- Mã chưa đọc không nhanh hơn trong bảng này vì phép tính chạy trên máy chủ cục bộ không có MT5 ở cả hai bản. Phần lợi nằm ở bảng máy chủ phía trên; số đo production ở mục dưới.
- Bấm nhanh các mã, CPU chậm 4 lần, bốn cặp lượt xen kẽ: khung trên 100 ms từ 20, 22, 19, 21 xuống 16, 2, 5, 7; thời gian mất khung từ 4.711, 4.745, 3.109, 2.828 ms xuống 3.624, 1.725, 1.725, 1.776 ms. Cặp đầu đo khi máy đang bận.
- Rê chuột không đổi: trung bình bốn cặp 3.821 và 3.787 ms. Các lượt của cùng một bản lệch nhau tới 3 lần, nên một cặp đo riêng lẻ không nói lên gì.
- Khung 838 ms: không lặp lại sau khoảng 20 lượt. Tác vụ dài nhất của ứng dụng dùng khoảng 30 ms CPU thật. Ở bản cũ còn gặp khung 929 ms và 3.615 ms mà script chỉ chiếm dưới 170 ms, tức là máy đo không cấp CPU cho trình duyệt.
- Lúc chart đứng yên 20 giây, số lượt đọc nến tăng từ 13 lên 26, dữ liệu từ 172 lên 354 KB, một lần cho mỗi mã.

### Trên production, sau khi triển khai backend (22/12/2026)

Phiên khách, bấm ngay khi chart vừa mở, từ lúc nhấn tới khung đủ nến và chỉ báo (ms):

| Thao tác | 5f3b9f3c | 13094c44 | f3afef6c, bốn lượt |
| --- | --- | --- | --- |
| All | 179–212 | 197–214 | 190–232 |
| 5Y | 98–130 | 34–40 | 31–33 |
| 1Y | 49–98 | 27–38 | 46–50 |
| YTD | 73–85 | 4–9 | 5–9 |
| 6M | 280–328 | 262–290 | 263–280 |
| 3M | 106–165 | 75–116 | 48–85 |
| 1M | 61–126 | 26–30 | 25–50 |
| 5D | 76–252 | 25–29 | 28–136 |
| 1D | 71–186 | 27–30 | 85–124 |
| Mã chưa đọc | 209–325 | 263–316 | 276–368 |
| Mã đã xem | chưa ghi | 27–32 | 25–37 |
| Mã đã đọc sẵn, chart yên 5 giây | 11–25 | chưa đo | 14–33 |

- Bản đầu (320dc82d): các khoảng thời gian nằm trong 84–402 ms, mã chưa đọc 443 và 636 ms.
- Mã đã đọc sẵn: 81–131 ms trước f3afef6c, sau đó 14–33 ms. Lần bấm từng phải xin thêm nến cũ mà phần đọc sẵn chưa đọc, hoặc đọc lại chuỗi ngắn đã bị kho xoá.
- 5D và 1D dao động vì bài đo bấm các khoảng cách nhau khoảng 0,3 giây, còn đọc trước khoảng kế bên cần khoảng 0,4 giây. Năm cặp lượt xen kẽ trên cùng máy chủ, thêm cùng độ trễ: 13094c44 mất 27–47 ms, f3afef6c 24–49 ms.
- Máy chủ, 8 chỉ báo của mã mới trên 5m: 197–261 ms mỗi yêu cầu, trong đó chạy script 67–123 ms, chuẩn bị nến 1–2 ms. Không gửi `contextBars` thì mất 303–526 ms.
- All, 6M và mã chưa đọc vẫn phải chờ máy chủ một lượt nếu bấm ngay khi mở chart. Để chart yên vài giây thì không phải chờ nữa.

### React Compiler: Babel và Rust (22/12/2026)

| | Babel | Rust |
| --- | --- | --- |
| Bước biên dịch của `next build`, xoá `.next` trước | 22,6 giây | 5,2–8,5 giây |
| Cả lệnh build | 48 giây | 27 · 37 giây |
| Component và hook có bộ nhớ đệm | 430 | 431 |
| JavaScript, gzip | 1.013.177 byte | 1.013.061 byte |

Mở bản build có `NEXT_PUBLIC_CHART_BENCHMARK=true` rồi chạy `chartStress.spec.ts` với `CHART_SWITCH_BENCHMARK=build`. Tùy chọn: `CHART_STRESS_CPU=4`, `CHART_STRESS_PHASES=hover,pan-zoom`, `CHART_STRESS_COPIES=3`. `PLAYWRIGHT_PORT` đổi cổng.

## Lần bấm đầu tiên sau khi mở trang (22/12/2026)

Production, khách quay lại với 8 chỉ báo, chuột để yên rồi bấm đúng một lần. Thời gian từ lúc bấm tới lúc chart mới hiện, mỗi ô một lượt đo.

| Bấm sau khi chart hiện | All | 6M | Mã chưa mở |
| --- | --- | --- | --- |
| Ngay lập tức | 219 → 130 ms | 732 → 292 ms | 415 → 313 ms |
| 0,5 giây | 212 → 30 ms | 490 → 277 ms | 333 → 230 ms |
| 1 giây | 230 → 26 ms | 406 → 35 ms | 275 → 30 ms |
| 2 giây | 289 → 24 ms | 395 → 33 ms | 279 → 28 ms |

Số yêu cầu đọc nến và tính chỉ báo khi để yên trang, CPU chậm 4 lần: 24 → 45–46 trong 2 giây đầu, 58–59 → 48–50 sau 12 giây. Khung hình dài trên 100 ms: 1–2 → 1.

## Cách đo lại

Chạy PowerShell trong `frontend`, để trống cổng 3000, dùng một worker và tắt trace. Benchmark sẽ tạo 40 đường trên từng mã trong phiên khách riêng.

```powershell
$env:DEV_API_UPSTREAM='https://api.tradingterminal.io.vn'
$env:CHART_SWITCH_BENCHMARK='live'
npm.cmd run test:chart-browser -- tests/browser/chartSwitchBenchmark.spec.ts --workers=1 --repeat-each=3 --retries=0 --trace=off

$env:CHART_SWITCH_BENCHMARK='local'
npm.cmd run test:chart-browser -- tests/browser/chartSwitchBenchmark.spec.ts --workers=1 --repeat-each=3 --retries=0 --trace=off

$env:NEXT_PUBLIC_CHART_BENCHMARK='true'
npm.cmd run build
$env:CHART_SWITCH_BENCHMARK='build'
npm.cmd run test:chart-browser -- tests/browser/chartSwitchBenchmark.spec.ts --workers=1 --repeat-each=3 --retries=0 --trace=off

$env:CHART_SWITCH_BURST='1'
npm.cmd run test:chart-browser -- tests/browser/chartSwitchBenchmark.spec.ts --workers=1 --retries=0 --trace=off

Remove-Item Env:NEXT_PUBLIC_CHART_BENCHMARK, Env:CHART_SWITCH_BENCHMARK, Env:DEV_API_UPSTREAM, Env:CHART_SWITCH_BURST
```

Cờ build chỉ dành cho benchmark trên `http://127.0.0.1:3000` để dùng chung proxy HTTP và WebSocket với dev. Chạy lại `npm.cmd run build` khi cần trả về cấu hình build thông thường. Chỉ bản dev có bộ đếm React.

Chạy trong `backend` để đo Pine.

```powershell
go test ./internal/pineruntime -run '^$' -bench 'Benchmark(StatefulMovingAverages|RollingAverage)$' -benchmem -benchtime=300ms -count=3
```

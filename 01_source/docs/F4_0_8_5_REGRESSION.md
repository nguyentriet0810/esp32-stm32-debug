# Hồi quy F4/F411 trên firmware 0.8.5

Ngày 12/12/2026. **17 kiểm tra đạt; đã khôi phục đủ 512 KiB Flash gốc.**
Không chỉnh production hay nạp lại ESP32; dùng đúng binary 0.8.5 đã kiểm chứng
trên H503 và F1. Tất cả kết quả của lượt này nằm trong folder `01_source`.

| Thành phần | Giá trị |
|---|---|
| Probe | `magic-aca7042e2164`, COM9, LAN `192.168.137.175` |
| Firmware | 0.8.5, 1.095.088 byte |
| SHA-256 binary | `683c306dd30511286a75ac87db7d30ded7fb5e7b5f9d530dd66c8c5b1df669df` |
| SHA-256 ELF | `5e38debf3bbd1b7740837c634ec084d2cff9072a7fef06fdd152d002fe167868` |
| Client | Gói VSIX 0.8.3 đã giải nén trong folder 01 |
| Target | STM32F411, DEV_ID `0x431`, raw IDCODE `0x10006431` |
| CPUID | `0x410fc241` |
| UID | `004e002d4731500420313348` |
| Flash/RAM | 512 KiB / 128 KiB |
| Flash gốc | Có chương trình, 524.288 byte |
| SHA-256 Flash gốc | `5ccd2e3ab5d705784cd11a3cee931637a27cbd243ec0a50b422d7f7263f0f9fb` |

UID/map và dung lượng factory đã đối chiếu trước khi ghi. Backup đủ Flash được
lưu/xác minh trước khi chạy fixture. Mọi phiên dùng `connect_rst disable`, SWD
cấu hình 400 kHz. Không sửa option byte hay trạng thái bảo vệ.

## Kết quả đã kiểm tra

| Bài | Kết quả |
|---|---|
| Control/reconnect nhanh | Check → Scan, Scan → Inspect, Inspect → Inspect mỗi chuỗi 10/10; 20 inspect liên tiếp |
| Metadata | UID/CPUID/IDCODE/signature/map khớp console và raw GDB; descriptor schema 1 |
| Guard | UID/signature sai bị chặn trước load |
| Flash ownership | Erase sector cuối `0x08060000..0x08080000`; 10 Live Watch request và 5 query bị chặn khi Flash mode; phục hồi sau Done |
| Debug | Hai phiên scan/attach, thanh ghi 212 byte, đọc lặp Flash/RAM, biên SRAM tại `0x2001ffc0`, step/breakpoint/continue/interrupt |
| Sleep attached | WFI 53 và WFE 57 mẫu sleep; SRAM được bỏ qua an toàn, UID báo SLEEP/UNREAD; counter thật vẫn tiến khi kiểm lại lúc halt |
| Sleep standalone | WFI 45 và WFE 46 mẫu SRAM đúng; magic/counter ổn định, core không halt, mode được xác minh khi attach lại |
| Live Watch + GDB | 1.171 mẫu / 59,937 s, uptime tăng 59.604 ms; request trung bình 21,1 ms, tối đa 94 ms; core không halt |
| Reconnect recheck | Đủ 100 reconnect mỗi dịch vụ, TCP reset, idle 30 s đạt trên cùng firmware, không nới timeout |
| Transport | Partial/slow-drip/oversized timeout 5 s; scan cleanup F4 đúng 1 lần, explicit detach không lặp; paused target sống qua budget |
| Client VSIX | 48 mẫu / 2,929 s; uptime tăng 2.915 ms; direct RSP reset 229 ms |
| RAM sau đóng phiên | 10 batch đọc đầu/cuối RAM 128 KiB; ngoài map trả null, core không halt |
| Discovery | UDP unicast/broadcast, invalid datagram và busy → idle đạt |
| Offset | Nạp/verify tại `0x4000`; đủ 16 KiB đầu giữ nguyên từng byte |
| Restore | Backup độc lập đọc đủ 524.288 byte, khớp từng byte và SHA-256 với bản gốc |

[`f411-validation.json`](../.cache/firmware-0.8.5/release-2026-12-12/f411-validation.json)
ghi `passed=true`, `same_binary_as_h503_and_f1=true`, `production_changed=false`
và `probe_reflashed=false`. Hash các source firmware khớp gate 0.8.5; catalog chỉ
bổ sung bằng chứng phần cứng và đã audit lại với cùng ELF. Snapshot inventory ở
`f411-inventory.json`, không ghi đè bằng chứng H503/F1.

Trạng thái cuối: GDB/Live Watch idle, chương trình gốc tiếp tục chạy, `errors=0`,
`recoveries=0`, `fault=0`; heap free **174.200 byte**, minimum **147.016 byte**,
largest **131.072 byte**. Các TCP reset/reject/timeout chủ động của bài kiểm tra
được giữ trong counters, ngoài timeout kết nối ban đầu được mô tả bên dưới.

Ở hai mode standalone, S_SLEEP không được quan sát trong các mẫu DHCSR. Kết quả
xác nhận mode đã chọn, dữ liệu không sai, core không halt và counter tiếp tục
tiến; không dùng mode flag để khẳng định đã quan sát sleep ở từng mẫu.

## Timeout reconnect ban đầu

Lượt đầu đạt các bài Flash/debug/metadata/sleep/Live Watch, rồi timeout 4 giây
trong `socket.create_connection` tới TCP 2024 của vòng reconnect. Probe không
reset: uptime tiếp tục tăng, Live Watch không còn owner, `recoveries=0`,
`fault=0`. Harness đã restore và đối chiếu đủ 512 KiB gốc trước khi thử lại.
10 phép mở TCP/ping riêng trong lúc restore đều đạt, thời gian đo 0–62 ms.
Chưa có bằng chứng đủ để xác định nguyên nhân timeout ban đầu.

Giữ nguyên log/state trong `first-reconnect-timeout/`; không sửa firmware hoặc
nới timeout của bài thử. Bài reconnect được chạy lại riêng và đạt đủ 100 lần
mỗi dịch vụ, TCP reset và idle 30 s, chỉ đọc và không ghi Flash. Không coi một
lượt recheck đạt là bằng chứng đã sửa nguyên nhân timeout ban đầu.
Chỉ dùng `--resume` khi đã kiểm hash production/
binary, backup gốc và kết quả recheck. Resume giữ 9 kiểm tra đã đạt (gồm recheck
diagnostics), chạy lại hai guard, nạp lại fixture cho các bài client/offset còn
lại, rồi restore đầy đủ lần cuối. `resumeEvidence` ghi phần được giữ và bằng
chứng mới; kết quả không được mô tả là một lượt duy nhất không có timeout.

## Tái lập

Chạy harness có sẵn, chọn F4 và lấy geometry từ probe. Ảnh thử Cortex-M4/HSI
16 MHz tạo SysTick 1 ms. Tất cả thao tác nạp dùng service/ARM GDB của đúng VSIX.

```powershell
# Từ 01_source.
$env:MAGIC_EXTENSION_ROOT = "$PWD\.cache\extension-0.8.3\extension"
$env:MAGIC_EXTENSION_VERSION = '0.8.3'
$env:MAGIC_FIRMWARE_VERSION = '0.8.5'
node tools/test_extension_f4.cjs <probe-ip> --family f4 --expect-version 0.8.5 --output .cache/my-f411 --backup-only
node tools/test_extension_f4.cjs <probe-ip> --family f4 --expect-version 0.8.5 --output .cache/my-f411
```

Harness giữ backup gốc, kiểm lại UID/size/SHA trước ghi, restore toàn Flash trong
`finally`, rồi backup độc lập để so từng byte/SHA. Chỉ trạng thái
`acceptance-complete-original-restored` cùng `restored=true` xác nhận hoàn tất.
Bằng chứng ở `.cache/firmware-0.8.5/release-2026-12-12/f411-acceptance/`.

Kết quả của F411 này không thay nghiệm thu silicon cho mọi F4. F401 đã nghiệm thu
trên 0.8.4, còn cần cắm lại nếu muốn xác nhận chính model đó trên 0.8.5.
[H503](H503_0_8_5_ACCEPTANCE.md) và [F1](F1_0_8_5_REGRESSION.md) có bằng chứng riêng
trên cùng binary; không dùng kết quả của một board làm whitelist sản phẩm.

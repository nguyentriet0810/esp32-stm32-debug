# Nghiệm thu C5/C562 trên firmware 0.8.5

Ngày 12/12/2026. **13 kiểm tra đạt ngay lượt đầu; khôi phục đủ 512 KiB Flash gốc.**
Dùng đúng binary 0.8.5 đã kiểm chứng với H503, F1 và F411; không sửa production
hay nạp lại ESP32. Tất cả thay đổi của lượt này nằm trong folder `01_source`.

| Thành phần | Giá trị |
|---|---|
| Probe | `magic-aca7042e2164`, COM9, LAN `192.168.137.175` |
| Firmware | 0.8.5, 1.095.088 byte |
| SHA-256 binary | `683c306dd30511286a75ac87db7d30ded7fb5e7b5f9d530dd66c8c5b1df669df` |
| SHA-256 ELF | `5e38debf3bbd1b7740837c634ec084d2cff9072a7fef06fdd152d002fe167868` |
| Client | Gói VSIX 0.8.3 đã giải nén trong folder 01 |
| Target | STM32C5/C562, DEV_ID `0x44e`, IDCODE `0x1003644e` |
| CPUID | `0x410fd214`, Cortex-M33 |
| UID | `003700683335511735333837` |
| Flash | 512 KiB, hai bank 256 KiB, sector 8 KiB |
| RAM | Backend map 128 KiB: hai vùng physical 64 KiB, alias tại `0x20000000` |
| Flash gốc | Có chương trình, 524.288 byte |
| SHA-256 Flash gốc | `abf615751bb6ae6ebe40e1f84c172ef53a4ecd257da31620de83bd33458fb4b7` |

GPIO4 → PA13/SWDIO, GPIO5 → PA14/SWCLK, 3V3 và GND; **không nối nRST**.
Các phiên dùng `connect_rst disable`, reset qua SWD/AIRCR. SWD cấu hình 400 kHz.
Không sửa option byte, product state hay protection/security.

## Kết quả đã kiểm tra

| Bài | Kết quả |
|---|---|
| Metadata | UID/CPUID/IDCODE/size/map khớp raw GDB và backup; descriptor schema 1 |
| Guard | UID/signature sai bị chặn trước load |
| Flash đầy đủ | Nạp, compare và readback đủ 524.288 byte qua hai bank |
| Sector/binary RSP | Erase 8 KiB và write/verify 256 byte tại `0x0803e000`, `0x08040000`, `0x0807e000`; sample bank còn lại giữ nguyên; escape mọi byte binary |
| Ownership Flash | 15 request Live Watch bị chặn trong Flash mode; không phát owner read, phục hồi sau Done |
| RAM | Write/readback/Live Watch và alias tại `0x200003f0`, `0x2000fff0`, `0x2001ffe0`; qua TAR và SRAM1/2 |
| Debug/reset | Single-step, breakpoint phần cứng, continue/interrupt và reset `vRun;` qua SWD, không nối nRST |
| WFI/WFE | Quan sát S_SLEEP ở cả hai mode; mỗi mode bỏ qua an toàn 12 request SRAM, không phát giá trị 0 giả, core không halt |
| Live Watch + GDB | 1.160 mẫu / 59,968 s, tick tăng 45.233; request trung bình 22,659 ms, tối đa 172 ms; core không halt |
| Sau đóng phiên | Đọc xuyên ranh giới SRAM/alias đúng; 10 batch đọc biên map, địa chỉ ngoài map trả null |
| Client VSIX | 42 mẫu / 3,001 s, magic/CPUID ổn định, counter/tick tiếp tục tăng |
| Control | Check → Scan, Scan → Inspect, Inspect → Inspect mỗi chuỗi 10/10; 20 inspect liên tiếp |
| Reconnect | 100 lần mỗi dịch vụ, TCP reset và idle timeout 30 s đạt ngay lượt đầu |
| Transport | Partial/slow-drip/oversized timeout 5 s; scan cleanup bổ sung mong đợi 0 cho C5; explicit detach không lặp; paused target sống qua budget |
| Discovery | UDP unicast, busy → idle và bỏ datagram sai đạt |
| Restore | Backup độc lập đọc đủ 524.288 byte; khớp từng byte và SHA-256 với bản gốc |

[`c5-validation.json`](../.cache/firmware-0.8.5/release-2026-12-12/c5-validation.json)
ghi `passed=true`, `same_binary_as_h503_f1_f411=true`, `nrst_connected=false`,
`production_changed=false` và `probe_reflashed=false`. Hash source firmware và
ELF/binary khớp gate 0.8.5. Catalog chỉ bổ sung bằng chứng C5; inventory hiện tại
đã audit và lưu trong `c5-inventory.json`, các snapshot trước được giữ riêng.

Trạng thái cuối: GDB/Live Watch idle, core được tiếp tục sau detach, `errors=0`,
`recoveries=0`, `fault=0`; heap free **174.200 byte**, minimum **147.016 byte**,
largest **131.072 byte**. Các reset TCP/reject/timeout/invalid frame trong
counters được tạo chủ động bởi bài fault-injection.

## Bộ thử và bản gốc

Tái dùng harness/fixture Cortex-M33 của H503, thêm `--family c5`. Flash/RAM/stack,
vị trí marker và ranh giới RAM lấy theo geometry đã kiểm tra; không dùng stack
32 KiB hay hai bank 64 KiB của H503 cho C562. Fixture chỉ dùng core/NVIC/SysTick,
không đổi RCC, không coi tick là mili giây đã hiệu chuẩn.

Linker tạo một section nạp đủ 512 KiB, marker tại cuối bank 1, đầu/cuối bank 2.
Các bài raw RSP erase/write chọn sector `0x0803e000`, `0x08040000`, `0x0807e000`;
RAM đi qua TAR tại `0x200003f0`, ranh giới SRAM1/2 tại `0x2000fff0` và cuối RAM
`0x2001ffe0`, đối chiếu cả alias physical `0x0a000000`.

Backup gốc đã kiểm tra UID/size/SHA trước lần ghi đầu tiên, manifest tại đường
dẫn trong `.cache/firmware-0.8.5/release-2026-12-12/c5-preflight/backup.json`.
Harness restore đầy đủ trong `finally`, rồi backup độc lập để so từng byte/SHA.
Chỉ `acceptance-complete-original-restored` cùng `restored=true` xác nhận hoàn tất.

```powershell
# Từ 01_source; manifest phải là backup GỐC đã xác minh của đúng chip.
$env:MAGIC_EXTENSION_ROOT = "$PWD\.cache\extension-0.8.3\extension"
$env:MAGIC_EXTENSION_VERSION = '0.8.3'
$env:MAGIC_FIRMWARE_VERSION = '0.8.5'
node tools/test_extension_h503.cjs <probe-ip> --family c5 --expect-version 0.8.5 --backup-manifest <original-backup.json> --output .cache/my-c562
```

Đầu ra lượt này ở `.cache/firmware-0.8.5/release-2026-12-12/c5-acceptance/`.
Kết quả C562 không tự xác nhận mọi C5, security/protection/bank swap hoặc C5 khác
dung lượng. Các bản chứng minh H503/F1/F411 được giữ riêng trên cùng binary.

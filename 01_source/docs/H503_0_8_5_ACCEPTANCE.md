# Nghiệm thu NUCLEO-H503RB — firmware 0.8.5

Ngày 12/12/2026. **Đã nghiệm thu trên silicon và khôi phục toàn bộ Flash gốc.**
Tất cả thay đổi và bằng chứng của lượt này nằm trong folder `01_source`.

## Phần cứng và bản nạp

| Thành phần | Giá trị |
|---|---|
| Probe | ESP32-S3, `magic-aca7042e2164`, COM9, LAN `192.168.137.175` |
| Firmware | `0.8.5`, binary 1.095.088 byte |
| SHA-256 binary | `683c306dd30511286a75ac87db7d30ded7fb5e7b5f9d530dd66c8c5b1df669df` |
| SHA-256 ELF | `5e38debf3bbd1b7740837c634ec084d2cff9072a7fef06fdd152d002fe167868` |
| Client | Gói VSIX 0.8.3, SHA-256 `98bcfe8f584a67d4751afb9308455e3dacae7d904e1fbcb680002f53a5934804` |
| Target | STM32H503, Cortex-M33, CPUID `0x410fd214`, IDCODE `0x10036474` |
| UID | `005000723032510135343637` |
| Flash | 128 KiB, hai bank 64 KiB, sector 8 KiB |
| RAM | 32 KiB, SRAM1/2 mỗi vùng 16 KiB; alias `0x20000000` và `0x0a000000` |
| Flash gốc | Có chương trình; 131.072 byte, SHA-256 `2f4f30173e32a62ce527f5f99e0c254062e7c5ea376edc7ef2fac96e245e939d` |

GPIO4 → PA13/SWDIO; GPIO5 → PA14/SWCLK; nguồn 3V3/GND của probe.
**Không nối nRST**, mọi phiên dùng `connect_rst disable`; reset qua SWD/AIRCR.
Nucleo MB1814: rút USB CN1/CN3, JP5 trống, JP1 cắm 1–2, JP2/JP6 giữ cắm.
Không chỉnh option byte, product state, bank swap hay security.

Binary và bằng chứng ở `.cache/firmware-0.8.5/release-2026-12-12/`.
App-flash COM9 đã xác minh hash; không đổi bảng phân vùng/NVS.

## Lỗi phát hiện và sửa

0.8.4 đã nhận H503, UID và Flash map đúng; nạp/compare/readback đủ 128 KiB và
restore gốc đạt. Bài đọc 32 byte tại `0x20003ff0` và alias `0x0a003ff0` bị Live
Watch trả `null`: firmware yêu cầu cả request nằm trong một node RAM, còn backend
tách SRAM1/2 thành hai node liền nhau. GDB vẫn đọc/ghi đúng.

0.8.5 sửa `memory_range_allowed` để chứng minh toàn bộ request được phủ bởi các
vùng RAM hợp lệ liên tiếp, độc lập thứ tự danh sách. Không mở rộng map qua khoảng
trống, không bỏ kiểm tra wrap/overlap/UID/AP và không thêm ngoại lệ riêng cho H503.

Test mới tái hiện lỗi trên production trước bản sửa. Sau sửa, **573 ca MEM-AP**
đạt (thêm 68), gồm attached/detached, danh sách xuôi/ngược, ba vùng liền nhau,
khoảng trống, tối đa 64 vùng và overrun. **11 mutation MEM-AP** đều compile rồi
bị assertion bắt, gồm hai mutant cho lỗi vừa phát hiện. Toàn gate có **28 mutation**;
build strict/analyzer và các bộ session/controller/UID/codec/inventory đạt.

## Kết quả trên H503

| Bài | Kết quả |
|---|---|
| Metadata | UID/CPUID/IDCODE/size/map khớp raw GDB và backup; descriptor schema 1 |
| Control | Check → Scan, Scan → Inspect, Inspect → Inspect mỗi chuỗi 10/10; 20 inspect liên tiếp |
| Guard | UID và chữ ký dung lượng sai bị chặn trước load |
| Flash đầy đủ | Nạp, compare và đọc lại 131.072 byte, gồm bank 1 và bank 2 |
| Sector/binary RSP | Erase 8 KiB rồi write/verify 256 byte tại `0x0800e000`, `0x08010000`, `0x0801e000`; sample bank còn lại giữ nguyên; kiểm escape mọi byte binary |
| Ownership Flash | 15 request Live Watch bị chặn khi Flash mode, không phát owner read; phục hồi sau Done |
| RAM | Write/readback và alias tại `0x200003f0`, `0x20003ff0`, `0x20007fe0`; qua TAR và ranh giới SRAM1/2 |
| Debug/reset | Single-step, breakpoint phần cứng, continue/interrupt và `vRun;` reset qua SWD, không nối nRST |
| WFI/WFE | Cả hai mode quan sát core sleep, không halt; mỗi mode 12 request SRAM được bỏ qua an toàn, không phát giá trị 0 giả |
| Live Watch + GDB | 1.169 mẫu / 59,953 s; tick tăng 30.144, core không halt; request trung bình 22,941 ms, tối đa 141 ms |
| Sau đóng phiên | Đọc qua ranh giới SRAM/alias đúng; 10 batch đọc biên map, địa chỉ ngoài map trả null |
| Client của VSIX | 49 mẫu / 2,977 s; CPUID/magic ổn định, counter/tick tiếp tục tăng |
| Transport | 100 reconnect mỗi dịch vụ, TCP reset, idle 30 s, partial/slow-drip/oversized timeout 5 s; paused target sống qua budget; không detach lặp |
| Discovery | UDP unicast, busy → idle và bỏ datagram sai đạt |
| Restore | Đủ 131.072 byte khớp từng byte và SHA-256 với bản gốc; backup độc lập sau các bài chỉ đọc cuối cùng |

Counter fixture là tick, không dùng số tick làm mili giây. Core tiếp tục chạy
trong bài Live Watch; không suy tần số CPU từ giả định của fixture F4.

Trạng thái cuối: firmware 0.8.5, GDB/Live Watch idle, `errors=0`,
`recoveries=0`, `fault=0`. Heap free **174.200 byte**, minimum **149.020 byte**,
largest block **131.072 byte**. Các I/O reset, reject, timeout và malformed frame
được tạo có chủ đích bởi bài fault-injection. Target đã detach, chương trình gốc
được tiếp tục sau lần backup cuối.

[`validation.json`](../.cache/firmware-0.8.5/release-2026-12-12/validation.json)
ghi `passed=true`; [`artifact.json`](../.cache/firmware-0.8.5/release-2026-12-12/artifact.json)
ghi `accepted=true`. Gate cuối đủ **15 kiểm tra**, hash source/binary/ELF khớp.

## Bằng chứng và tái lập

- Bản gốc cố định: `.cache/h503-2026-12-12/preflight.json` và manifest trỏ trong đó.
- Lượt 0.8.4: `.cache/h503-2026-12-12/acceptance/`; lỗi RAM được giữ nguyên và
  Flash gốc đã restore/đối chiếu đủ byte trước khi nạp lại probe.
- Lượt đầu 0.8.5: `h503/`; RAM/TAR/alias/step/breakpoint đạt, script test dùng gói
  `r` nhưng chờ stop reply nên timeout. Backend xử lý `r` không gửi stop packet.
  Đã sửa client test sang `vRun;`, cùng gói extension dùng. Không đổi firmware;
  Flash gốc đã restore/đối chiếu đủ byte trước khi chạy lại.
- Lượt `h503-final/`: erase/write/readback ba sector hai bank, software reset,
  step/breakpoint và WFI/WFE đạt. Bài phụ sau `D` thử private MEM-AP khi socket GDB
  vẫn còn giữ owner nên nhận `NO_TARGET` đúng policy. Sửa harness đóng socket và
  chờ owner nhả trước khi đọc standalone; không sửa binary firmware.
- Lượt cuối cùng: `h503-acceptance/`; chỉ trạng thái
  `acceptance-complete-original-restored` cùng `restored=true` xác nhận hoàn tất.
- 11 bài đầu ở lượt này đạt, sau đó assertion cũ của `test_transport_limits.py`
  đòi scan cleanup F1/F4 trên H503 bị fail. Firmware chỉ cần workaround này cho
  F1/F4; đã sửa test xác định theo driver (H503 mong đợi 0), không nới assertion
  F1/F4. Giữ log/state fail, restore đủ Flash gốc; chạy lại transport và discovery
  **chỉ đọc** trên cùng SHA binary, rồi backup độc lập kiểm lại toàn Flash.
  `transport-budgets-recheck.json`, `state-after-restore-before-rechecks.json` và
  `readOnlyContinuation` ghi rõ 11 bài được giữ và phần hoàn thành sau restore.
  Trạng thái cuối có **13 kiểm tra harness đạt**, cộng restore từng byte/SHA.

[Fixture và cách chạy](../tests/fixtures/stm32h503/README.md) mô tả bộ thử,
vùng ghi tạm, backup bắt buộc và khôi phục trong `finally`.

Kết quả H503 không thay thế HIL H523/533/H56x/57x, bank swap, protection,
TrustZone hay các lõi khác. F401 vẫn có bằng chứng trên image 0.8.4 riêng;
không gắn nhãn đã nghiệm thu F401 trên binary 0.8.5 khi chưa cắm lại chip đó.

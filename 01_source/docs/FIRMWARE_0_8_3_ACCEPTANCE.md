# Nghiệm thu firmware 0.8.3 với extension 0.8.3

Ngày 11/12/2026. Toàn bộ thay đổi, harness và bằng chứng nằm trong folder 01.
Firmware đã nạp qua COM9; bộ nghiệm thu chính, 20 chu kỳ Flash ownership và
restore nonbootable/backup v1 đều đạt. Flash gốc đã khôi phục đủ byte.
Trạng thái cuối: `errors=0`, `recoveries=0`, GDB/Live Watch idle, heap 174.716 byte.

## Bản nạp và gói điều khiển

| Thành phần | Giá trị |
|---|---|
| Firmware | `0.8.3`, ESP32-S3 N16R8; ESP-IDF v6.1 / BMD v2.1.0 |
| Binary | `.cache/firmware-0.8.3/stm32_wifi_probe-0.8.3.bin`, 1.090.592 byte |
| SHA-256 firmware | `610c78b2fdc06de77f0fb70b634a19abc3e79ec5092d34b21741b8d280ff2bae` |
| VSIX | `04_extension_for_vscode/dist/magic-debugger-tool-0.8.3.vsix` |
| SHA-256 VSIX | `98bcfe8f584a67d4751afb9308455e3dacae7d904e1fbcb680002f53a5934804` |
| Nội dung VSIX | 42 file archive; 40 file dưới `extension/` khớp từng SHA, không có file cache thừa |
| Probe | `magic-aca7042e2164`, MAC `ac:a7:04:2e:21:64`, IP lúc thử `192.168.137.250` |
| Target | Backend `STM32F401E`, DEV_ID `0x433`, revision `0x1001`, CPUID `0x410fc241` |
| UID | `002300273138511739363432`, UID96 |
| Dung lượng thực đọc | Flash 384 KiB, SRAM chính 96 KiB; không suy package/SKU đầy đủ từ tên backend |
| Flash gốc | 393.216 byte toàn FF, SHA-256 `c97fce784428a2e10cd6d4ef97ccc756f2e4c1b146a9b9dc5415d4e3e245b70a` |

Esptool xác minh hash sau nạp. Binary trên là bản sửa chia gói JSON, khác candidate
0.8.3 bị cắt console trước lần tạm dừng. Các gói/bằng chứng 0.8.1 và 0.8.2 được giữ riêng.

## Kết quả tự động không cần phần cứng

- 454 ca MEM-AP; 53 ca vòng đời listener/owner/mailbox; 12 mutant compile được và
  bị assertion phát hiện, gồm lỗi cắt JSON ở giới hạn 511 ký tự/gói.
- 26 profile UID; 39 header ST ghim commit/hash; 468 ca monitor và 39 phản hồi
  legacy bị chặn đúng. UID64 đọc hai word, UID96 ba word; lỗi read/width/layout
  không được biến thành identity hoặc dung lượng hợp lệ.
- 500 kiểm tra guard tham chiếu, 506 kiểm tra bằng guard thực của VSIX 0.8.3;
  kế hoạch địa chỉ/độ rộng/mask/expected khớp nguồn ST và dữ liệu monitor production.
- 38 backup manifest v2 lưu rồi mở lại từ đĩa, giữ UID64/96, descriptor và geometry.
  MP15 no-Flash bị chặn. Các fixture này không chứng minh native driver WBA/WL3.
- 20 tổ hợp WB0 geometry/erase/write, 18 cấu hình F4; model, codec, discovery,
  inspector, build strict/analyzer và kiểm kê source/dispatch/strong symbols đạt.

## Kết quả phần cứng F401 — bộ chính

| Phép thử | Kết quả |
|---|---|
| Metadata | Legacy và `identity-v1` khớp raw UID/device/CPUID/signature/map; dòng metadata 648 byte trước newline nhận đủ qua nhiều RSP `O` |
| Vòng đời phiên | Check → Scan, Scan → Inspect, Inspect → Inspect: mỗi chuỗi 10/10; 20 inspect liên tiếp, không thêm delay chuyển phiên |
| Guard trước load | UID sai và signature sai đều abort trước load/readback |
| Nạp/verify | Fixture theo Flash/SRAM thực; backup trước ghi, load, compare-sections, readback và reset/breakpoint đạt |
| Flash ownership | Khi xóa sector cuối: 10 Live Watch + 5 query bị chặn; owner không đọc trong Flash mode; metadata chặn Flash; sau Done đọc lại đúng UID |
| Debug/core | Hai phiên attach, registers, biên SRAM, step, hardware breakpoint, continue/interrupt đạt |
| Sleep | WFI/WFE và guard dữ liệu ngủ đạt; không công bố signature giả |
| Live Watch cùng GDB | 1.154 mẫu / 59,953 s; uptime tăng 59.153 ms; request trung bình 22,289 ms, tối đa 172 ms |
| Reconnect/timeout | 100 reconnect mỗi dịch vụ, TCP reset, idle/partial-frame/drip/oversized timeout đạt |
| Client thực của VSIX | 5 kiểm tra hợp đồng đạt; 46 mẫu / 2,924 s, uptime tăng 2.880 ms, CPU không halt |
| Reset MCU trực tiếp | `probeResetTarget()` qua RSP reset rồi resume; latency 588 ms, uptime fixture khởi tạo lại |
| LAN discovery | UDP 2023 unicast/broadcast đúng ID/version; TCP 2022 GDB và TCP 2024 Live Watch hoạt động |
| Offset | Nạp/verify ở `0x4000`, đủ 16 KiB đầu giữ nguyên từng byte |
| Khôi phục | Managed restore ảnh toàn FF và backup độc lập: đủ 393.216 byte khớp gốc/SHA-256 |

## Bài bổ sung — chuyển trạng thái Flash và tương thích backup

- **20/20 chu kỳ** xóa sector cuối `0x08040000..0x08060000` rồi Done: 200 Live Watch
  reads và 100 query bị chặn đúng trong Flash mode; owner không thực hiện đọc.
  Chu kỳ 4 có một `SWD_BUSY` sau Done, sau đó đọc đúng UID; không có fault/sleep/UID sai
  được chấp nhận. Trạng thái bận ngắn cần được xử lý theo giao thức thay vì so một
  UID chưa sẵn sàng với UID thật.
- Restore ảnh không bootable, vector toàn FF và pattern 64 byte cuối Flash:
  backup độc lập đọc đủ bank khớp từng byte. Ảnh thử dùng manifest **v2**.
- Restore backup gốc **manifest v1** từ 0.8.2 bằng service của VSIX 0.8.3;
  đọc lại đủ 393.216 byte toàn FF, SHA-256 đúng gốc.
- Cả hai script restore có guard, compare/readback và không có `hbreak`/`run`;
  Flash ELF thông thường tiếp tục từ chối vector không hợp lệ. UID/checksum sai bị chặn.
- Audit **20 manifest thật**: cùng UID/device/CPUID, đúng address/length và checksum;
  Flash gốc cuối cùng khớp byte độc lập.

Các kết quả tích lũy trên cùng binary và đúng VSIX đã ghim hash. Sau mỗi lần bài
thử dừng, harness khôi phục và đọc lại toàn Flash trước khi tiếp tục. Các bước đã
đạt của cùng bản nạp được giữ lại khi sửa harness, không ghi thành một lần chạy
liên tục không có lỗi.

## Các điểm được phát hiện khi tích hợp

- Một query ngay sau `vFlashDone` không trả UID mong đợi; assertion cũ không ghi
  trạng thái nên chưa đủ bằng chứng kết luận nguyên nhân. Harness mới ghi trạng
  thái, chỉ retry **SWD_BUSY** tối đa 1 s; fault/sleep/UID khác vẫn thất bại. Lần
  chạy chính hoàn tất trả đúng UID ngay, không retry; bài lặp bổ sung đã quan sát
  được một lần BUSY đúng giao thức và phục hồi đúng UID. Log ban đầu vẫn được giữ.
- VSIX release bỏ developer `tools/compliance-check.js`. Harness được sửa dùng
  [probe_contract.cjs](../tools/probe_contract.cjs) với module production của chính
  VSIX, xác minh contract/Live Watch/Reset mà không phụ thuộc source folder 04.

## Bằng chứng và giới hạn

Thư mục `.cache/firmware-0.8.3/extension-0.8.3-acceptance/` chứa `extension.json`,
`vsix-content-audit.json`, `regression/host-gate.json`, `f401/state.json`, log từng
bài và manifest/ảnh backup. `f401.log` kết thúc bằng
`acceptance-complete-original-restored`; state có `restored=true`.
`restore-and-ownership.log` kết thúc bằng `complete-original-restored`, state cũng
có `restored=true`. `final-probe.json`, `backup-audit.json` và `validation.json`
ghi trạng thái cuối và liên kết toàn bộ bằng chứng.

F401 là phần cứng được nghiệm thu trên 0.8.3; F103/F411 có bằng chứng ở phiên bản
trước, chưa hồi quy 0.8.3 trên các board đó. Các dòng mới còn là coverage host/driver;
WBA/WL3 thiếu native Flash driver, MP15 chỉ UID/debug miền M4, N6 ngoài phạm vi.
ADIv6, security/TrustZone, hai bank, boot media MPU, SWIM, STOP/STANDBY, soak hai giờ
và thao tác UI/F5 đầy đủ trong hai IDE vẫn là các mục cần nghiệm thu riêng.

Xem [ma trận STM32](STM32_SUPPORT.md), [hướng dẫn hồi quy](REGRESSION.md) và
[hợp đồng UID](UID_PROFILE_PROTOCOL.md).

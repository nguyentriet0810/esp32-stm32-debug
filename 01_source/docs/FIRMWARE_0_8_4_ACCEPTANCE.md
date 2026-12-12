# Nghiệm thu firmware 0.8.4 — LAN

Ngày 12/12/2026. **Đã chốt image, nạp COM9 và nghiệm thu F401 với VSIX 0.8.3.**
Flash gốc đã khôi phục đầy đủ, đối chiếu từng byte và SHA-256 khớp.
Tất cả mã, test, tài liệu và bằng chứng của phiên nằm trong `01_source`.

## Phạm vi bản này

Chốt firmware cho GDB/SWD và Live Watch trên LAN, tương thích VSIX 0.8.3 và
descriptor schema 1. IDE/ARM GDB tiếp tục xử lý source, ELF, breakpoint, Watch
và call stack. ESP32 chạy BMD, sở hữu SWD và thực thi thao tác của backend.

Các hướng remote Internet, SD/nạp độc lập, OTA, USB/trace, STM8/SWIM và MPU boot
media không phải điều kiện phát hành LAN này. N6 tiếp tục bỏ qua.

## Image và phần cứng

| Thành phần | Giá trị |
|---|---|
| Firmware | `0.8.4`, ESP32-S3 N16R8, ESP-IDF v6.1 / backend BMD ghim |
| Binary | `.cache/firmware-0.8.4/release-2026-12-12/stm32_wifi_probe-0.8.4.bin` |
| Kích thước | 1.095.024 byte |
| SHA-256 binary | `0d583faaa5cd7c16b8ed1c50927c5e9f18ee72bc8322755c281da3e31ccbba69` |
| SHA-256 ELF | `2ff9ba8a69e07d010a1bc5c496f52a906af26b219b1af91ead4a9817471c24a7` |
| VSIX | `magic-debugger-tool-0.8.3.vsix` |
| SHA-256 VSIX | `98bcfe8f584a67d4751afb9308455e3dacae7d904e1fbcb680002f53a5934804` |
| Probe | `magic-aca7042e2164`, COM9; IP khi thử `192.168.137.175` |
| Target | F401, DEV_ID `0x433`, Flash factory 384 KiB, RAM 96 KiB |
| UID F401 | `002300273138511739363432` |
| Flash gốc | 393.216 byte toàn FF; SHA-256 `c97fce784428a2e10cd6d4ef97ccc756f2e4c1b146a9b9dc5415d4e3e245b70a` |

Esptool đã xác minh sau app-flash; hash binary build khớp image lưu trong artifact.
Probe cần 4,297 giây để sẵn sàng sau reboot trong lần này. DHCP hiện cấp `.175`,
khác `.250` của phiên trước. `wait_probe_ready.py` đọc IP thực qua serial rồi đối
chiếu discovery/ID/version trước khi chạy test; không coi IP cũ là định danh probe.

## Thay đổi firmware

- Hoàn thiện RAM map/APSEL/CSW và UID64/96 cho Live Watch sau detach; không giữ
  pointer backend, không tự scan/halt CPU để lấy mẫu. Inspect UID/layout thất bại
  không để lại context cũ.
- Sửa M4 H7/MP15: dùng metadata của AP/target đã xác nhận, tránh địa chỉ DBGMCU
  F1/F4. Có coverage attached/private và console identify, sleep/PPB/đổi UID.
- Native Flash WBA2/5/6 và WL3; WBA6 G/I dùng RAM thực theo RM0515 thay vì SRAM1
  tối đa trong CMSIS. [Giới hạn controller](CONTROLLERS.md) ghi rõ phần NS,
  protection, geometry và RAM WBA2/5.
- Bàn giao control ACK/FIN có giới hạn 200 ms, không lấy quyền của owner cũ.
  GDB và Live Watch vẫn giữ một owner SWD.

## Kết quả host/build

- 505 ca MEM-AP; 73 ca vòng đời phiên; 1.432 ca toàn bộ driver WBA/WL3;
  36 ca callback H5/C5.
- 26 mutation compile được rồi bị assertion phát hiện: 9 MEM-AP, 5 session,
  5 WBA/WL3, 2 H5/C5, 4 UID/metadata và 1 WB0.
- 26 profile UID, 39 header ST, 468 ca monitor + 39 legacy; 506 kiểm tra guard
  của VSIX và 38 manifest v2 lưu/mở lại; các bộ geometry/model/codec đạt.
- Build strict/analyzer và audit ELF: 14 strong probe ST, 26 nhóm MCU/biến thể
  cùng miền M4 MP15. Đây không phải số SKU đã nghiệm thu phần cứng.

Gate và hash source nằm trong `release-2026-12-12/regression/host-gate.json`.
Các candidate 11/12 được giữ riêng; không dùng kết quả cũ thay kết quả image này.

## Bàn giao ACK/FIN trên mạch thật

`test_handoff_grace.py` giữ ACK của phiên control, tạo successor rồi mới đóng
owner cũ. Nhả tại 79/100/125 ms đều thành công; thời gian phản hồi đo từ client
lần lượt 94/140/156 ms. Khi giữ owner cũ, successor bị từ chối sau 188 ms tính từ
lúc client bắt đầu request; phiên gốc vẫn nhận ACK và trả OK. Deadline server
tính từ accept, tối đa 200 ms. Không tăng recovery backend.

## GDB chuẩn và UID

Đường GDB chuẩn là RSP `vFlashErase/vFlashWrite/vFlashDone` tới driver BMD.
Không có bước cấp phép bằng UID được thêm vào đường này. Backend vẫn cần driver,
geometry và trạng thái truy cập Flash phù hợp với target.

`magic_info` và guard UID phục vụ **luồng managed flash/backup/restore của
extension**: xác nhận vẫn là con chip đã inspect/backup trước khi xóa/ghi hoặc
khôi phục. `can_flash` của metadata báo điều kiện cho luồng managed đó. UID không
là xác thực mạng, cũng không biết người dùng đã chọn nhầm board ngay từ đầu.
Live Watch dùng UID để tránh tái sử dụng map/AP của chip trước sau khi thay target.

## Kết quả F401 trên image cuối

| Phép thử | Kết quả |
|---|---|
| Control/rapid sessions | Check → Scan, Scan → Inspect, Inspect → Inspect mỗi chuỗi 10/10; 20 inspect liên tiếp |
| Flash/verify và guard | Nạp fixture theo geometry thật, compare/readback đạt; UID/signature sai bị chặn trước load |
| Flash ownership | Raw RSP vFlash giữ độc quyền; Live Watch/query bị chặn trong Flash mode, phục hồi sau Done |
| Debug | Hai phiên core/register/RAM/step/breakpoint/continue/interrupt đạt |
| Metadata | UID/signature/map/descriptor khớp raw GDB và console |
| Sleep | WFI/WFE attached và standalone đạt; không có mẫu SRAM sai, core counter tiến |
| Live Watch + GDB | 1.112 mẫu / 59,984 s; counter tăng 59.275 ms; request trung bình 28,885 ms, tối đa 250 ms |
| Reconnect và transport | 100 reconnect mỗi dịch vụ; TCP reset, idle/partial/oversized/drip timeout đạt |
| Client của VSIX | 49 mẫu / 3,006 s, uptime tăng 3.018 ms; direct RSP reset 600 ms |
| Discovery | UDP 2023 unicast/broadcast; busy → idle và bỏ datagram sai đạt |
| Offset | Nạp/verify ở `0x4000`; đủ 16 KiB đầu giữ nguyên từng byte |
| Restore | Đọc lại đủ 393.216 byte toàn FF, khớp byte/SHA với backup gốc |
| RAM map sau detach | 10 batch; `0x20000000/0x20017ffc` đọc được, `0x20018000/0x2004fffc` trả null; core không halt |

Trạng thái cuối: GDB/Live Watch idle, `errors=0`, `recoveries=0`, `fault=0`;
heap free **174.172 byte**, minimum **146.992 byte**, largest **126.976 byte**.
Counters reset/timeout/reject/invalid frame được các bài fault-injection tạo chủ động.

Lần đầu bài discovery unicast timeout một datagram khi kiểm tra busy. Trong lúc
restore, 20 truy vấn bổ sung đều được trả lời (0–78 ms). Client test hiện thử lại
tối đa ba lần **chỉ khi truy vấn UDP hợp lệ timeout**; dữ liệu/ID/version sai vẫn
fail ngay và datagram âm tính không retry. Log gốc nằm trong `first-discovery-timeout/`.
Sau khi restore an toàn, harness tiếp tục trên **cùng SHA image**, giữ 11 bài đã
đạt; discovery, offset, restore và RAM bounds hoàn tất. Không thay firmware giữa
các kết quả được dùng lại.

Bằng chứng đầy đủ ở `.cache/firmware-0.8.4/release-2026-12-12/`:
`validation.json`, `artifact.json`, `regression/host-gate.json`, `f401/state.json`,
`handoff-grace.json`, `live-map.json`, `final-probe.json` và các log/backup.

## Giới hạn đã công bố

- WBA/WL3 mới có coverage host, chưa có silicon HIL. Bảo vệ RDP/TZEN/SWD-disable
  bị chặn đúng theo driver; không công bố khả năng bypass hoặc lập trình secure.
- WBA2/5 còn RAM map bảo thủ vì DEV_ID/density không xác định duy nhất SKU RAM.
  Có thể chặn ELF dùng stack ngoài phần RAM đã xác nhận.
- Detached ADIv6/multidrop chưa triển khai; attached dùng AP của backend.
- F401 không thay thế HIL hai bank, nhiều lõi hoặc TrustZone. Soak 2 giờ,
  STOP/STANDBY và luồng giao diện hai IDE trên image mới chưa nghiệm thu ở phiên này.

Phạm vi này cho phép chốt bản LAN có bằng chứng cụ thể, đồng thời giữ các hướng
mở rộng tách khỏi điều kiện hoàn thành bản hiện tại.

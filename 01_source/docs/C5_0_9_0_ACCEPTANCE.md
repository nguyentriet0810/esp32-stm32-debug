# Nghiệm thu LAN 0.9.0 trên NUCLEO-C562RE

Ngày 12/12/2026. ESP32-S3 N16R8, ESP-IDF v6.1, COM9, SWD 400 kHz,
không nối nRST. Dùng module từ gói VSIX đã giải nén và ARM GDB thật.
Phạm vi gồm dịch vụ trên LAN và C562 DEV_ID `0x44e` Cortex-M33.

**Đạt 15/15 bài C562** và [bài LAN bổ sung](../.cache/firmware-0.9.0/release-2026-12-12/lan.json)
sau khi sửa bộ thử. [Báo cáo tổng hợp](../.cache/firmware-0.9.0/release-2026-12-12/c5-validation.json)
xác nhận chương trình gốc đã khôi phục. Ảnh đọc lại khi restore và bản
sao độc lập sau đó cùng khớp từng byte với bản gốc 524.288 byte.

| Thành phần | Kết quả |
|---|---|
| Firmware 0.9.0 | 1.095.152 byte, tăng 64 byte so với 0.8.5, chiếm 26,1% phân vùng 4 MiB |
| SHA-256 ứng dụng | `9ca1d1ff29c544391049d89a9e2a8d81a6ed2eb992bc86fd6243bd5f59152386` |
| SHA-256 ELF | `62b44c6a251d7cf7a9b6f7890477cadc8c6f536a7939d802859af3f465ce1572` |
| SHA-256 VSIX 0.9.0 | `0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239` |
| SHA-256 bản gốc C562 | `abf615751bb6ae6ebe40e1f84c172ef53a4ecd257da31620de83bd33458fb4b7` |

## Thay đổi và phép đối chứng

Giữ ICD v1.4, Discovery v1, Live Watch v1 và metadata schema 1.
Extension xác minh ID trước từng kết nối. Firmware lấy RSSI trực tiếp thay
vì sao chép toàn bộ thông tin AP, đọc cờ `busy` và cổng Live Watch ngay
trước khi mã hóa UDP. Khi phiên Live Watch kết thúc, worker bỏ lần chờ
một tick trước khi đóng socket và nhả quyền. Cơ chế một chủ SWD được giữ nguyên.

Với 0.8.5 và VSIX 0.9.0, đã kiểm tra ID, UID, hai vùng xóa, sao lưu
524.288 byte và kiểm tra khả năng khôi phục. Hash đúng bản gốc của
[lượt 0.8.5](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4/01_source/docs/C5_0_8_5_ACCEPTANCE.md). Esptool ghi riêng app tại
`0x20000` và xác minh hash. Probe khởi động lại với cùng ID và IP.
Với 0.9.0, bản sao ngay trước khi nạp ảnh thử có cùng SHA-256.

## Kết quả đo

- 15/15 nhóm trên máy phát triển gồm build và kiểm kê ELF. 573 ca MEM-AP,
  73 ca vòng đời phiên, 506 phép kiểm guard của VSIX, 38 manifest v2 mở lại.
- Metadata trùng với raw UID, IDCODE, CPUID và signature. Hai vùng 256 KiB,
  mỗi sector 8 KiB. RAM 128 KiB. UID sai và signature sai bị chặn trước load.
- Nạp, compare-sections và đọc lại đủ 512 KiB. Xóa 8 KiB, ghi và đọc lại
  256 byte ở `0x0803e000`, `0x08040000`, `0x0807e000`. Mẫu ở bank lân cận
  được giữ nguyên. 15 yêu cầu đọc khi Flash bận bị chặn.
- Đạt kiểm tra RAM qua ranh giới TAR và SRAM, alias sau detach, single-step,
  breakpoint phần cứng, continue/interrupt và reset qua SWD.
  WFI và WFE mỗi chế độ bỏ qua an toàn 12 lần đọc RAM.
- GDB cùng Live Watch thu 1.132 mẫu trong 59,953 s, trung bình 24,758 ms,
  tối đa 141 ms. Bộ đếm tăng 45.233 tick. Khi giữ lệnh GDB, SWD_BUSY về sau 16 ms.
- Client VSIX nhận 45 mẫu trước khi ngắt socket chủ động. Mẫu mới đầu tiên
  sau 565 ms, bộ đếm tiếp tục tăng. Đây là phép thử mất socket trên cùng IP.
- 5/5 kiểm tra giao tiếp đạt. Check → Scan, Scan → Inspect, Inspect → Inspect
  mỗi chuỗi 10/10. 20 phiên inspect liên tiếp mất 12,144 s. Lượt 0.8.5 với
  VSIX 0.8.3 mất 9,113 s khi dùng IP trực tiếp. Khác client, kiểm tra ID và
  điều kiện mạng nên chưa thể kết luận tốc độ riêng của firmware.
- Đạt 100 lần kết nối lại mỗi dịch vụ, TCP reset, idle timeout 30 s.
  GDB im lặng bị đóng sau 4,985 s. Gói GDB dở dang bị đóng sau 5 s.
  Live Watch thiếu newline khi gửi nhỏ giọt hoặc quá kích thước bị đóng
  sau 5,610 s và 5,016 s. Target đang dừng vẫn giữ được phiên hợp lệ.
- UDP trả đúng phiên bản và ID trong lúc GDB bận, về trạng thái rảnh sau
  khi đóng và bỏ qua gói sai định dạng.
- Khi đặt IP cũ giả lập là loopback và sai cả hai cổng, VSIX tìm lại đúng
  probe qua broadcast LAN thật. Sai ID không mở TCP. Khi có chủ GDB,
  client từ chối phiên thứ hai sau 220 ms, Live Watch vẫn ping được.
  Chủ cũ trả lời và phiên mới mở được sau khi đóng chủ cũ.
- Lượt LAN bổ sung đầu tiên timeout do bộ thử tự so chuỗi checksum
  `9a` với `9A`. Đổi sang BootstrapClient của VSIX, chạy lại toàn bộ
  bài LAN và ghi được `+$OK#9A`. Giữ nguyên binary ESP32-S3.
- Trạng thái cuối có 213/213 phiên GDB và 115/115 phiên Live Watch
  đã đóng, errors=0, recoveries=0, fault=0. Heap còn 174.300 byte,
  thấp nhất 147.344 byte. Bài thử chủ động gây TCP reset và timeout.

## Phạm vi và bằng chứng

Xem [cách chạy](REGRESSION.md), [bản nạp và hash](../.cache/firmware-0.9.0/release-2026-12-12/artifact.json),
[kiểm thử host](../.cache/firmware-0.9.0/release-2026-12-12/regression/host-gate.json)
và [trạng thái từng bài](../.cache/firmware-0.9.0/release-2026-12-12/c5-acceptance/state.json).
Các đường dẫn vào `.cache` dùng trên máy thử, gồm cả dữ liệu Flash gốc cần giữ riêng.
Catalog trước nghiệm thu được lưu tại `regression/stm32_catalog.json` trong thư mục
release để đối chiếu với hash của lượt build. Catalog sau đó bổ sung bằng chứng C562.

Chưa kiểm thử đổi DHCP thật giữa hai probe, F5/Attach qua giao diện hai adapter,
Dashboard/CSV, chạy dài giờ, bank swap hay thay đổi bảo vệ. Các kết quả F1,
F4 và H5 của những firmware trước vẫn thuộc đúng phiên bản đã thử.

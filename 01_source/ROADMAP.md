# Firmware · Việc tiếp theo sau 0.9.0

[Cấu hình hiện hành](README.md) · [Nghiệm thu C562](docs/C5_0_9_0_ACCEPTANCE.md) ·
[Kiểm thử](docs/REGRESSION.md) · [Phần việc trên PC](../04_extension_for_vscode/docs/ROADMAP.md)

## P0 · Điều tra lỗi kết nối

- [ ] [WBA6x 2 MiB](docs/WBA6_0_9_0_ACCEPTANCE.md) báo lỗi khi ghi ảnh thử
  và khi Restore ở 2 MHz. Ghi lại địa chỉ, bước đầu tiên thất bại, NSSR,
  ECC và lỗi SWD ngay trong driver trước khi xóa cờ. Kiểm tra thời gian
  xử lý mỗi 16 byte, giới hạn chờ GDB và thử lại toàn ảnh sau khi có số đo.
  Ba trang qua ở 1 MHz chưa đủ để kết luận hạ tốc độ khắc phục lỗi.
- [ ] [U575/585, ảnh 2 MiB](docs/U5_0_9_0_ACCEPTANCE.md) gặp lỗi ghi một lần ở
  4 MHz. Thu trạng thái Flash và lỗi SWD ngay khi ghi lỗi, so với 2 MHz.
  Phối hợp với extension về timeout cho ảnh lớn. Lượt nạp và kiểm tra
  2 MiB ở 2 MHz mất khoảng 213 giây, vượt mặc định 120 giây của VSIX.
- [ ] [G47 sau khi xóa Flash](docs/G4_0_9_0_DEBUG.md) trả `E01` ở lần attach đầu.
  Kiểm tra xử lý HardFault khi attach và thử lại quy trình Restore từ chip trắng
  bằng VSIX nguyên bản, không cần kịch bản hỗ trợ và không nối nRST.
- [ ] Thử tái hiện timeout TCP 2024 từng gặp trên F411. Ghi IP, ID, thời điểm,
  trạng thái phiên và `diag` trước/sau lỗi. Theo dõi riêng kết quả khi chưa tái hiện được.
- [ ] Ngắt Wi-Fi, đổi target và rút kết nối trong phiên thử. Kiểm tra probe nhả
  quyền SWD, từ chối thao tác sai UID và cho phép nối lại trên đúng board.

## P1 · Nghiệm thu bản LAN

- [ ] Chạy lại F103, F401, F411 và H503 với firmware và VSIX 0.9.0. Lưu hash
  của binary/ELF/VSIX, xác minh backup, đọc đối chiếu và phục hồi từng board.
- [ ] Thử DHCP đổi IP, AP dự phòng và router chặn broadcast. Phối hợp kiểm tra
  F5, Attach, Restart, Disconnect trên cả Cortex-Debug và adapter ST.
- [ ] Kiểm tra Live Watch khi reset, chuyển phiên GDB, mất kết nối và nạp Flash.
- [ ] Thử encoder, Back, lưu mức OLED, khởi động khi thiếu màn hình và chạy
  UI cùng debugger. Nối cài đặt SWD còn ở model UI với task sở hữu SWD và NVS.
- [ ] Thử SD đầy, tháo/lắp, mất nguồn và đọc ghi đồng thời với debug.

## P2 · Mở rộng kiểm chứng STM32

- [x] [G03/4 32 KiB, DEV_ID 0x466](docs/G0_0_9_0_ACCEPTANCE.md) trên 0.9.0.
  Đã thử giới hạn dung lượng theo chữ ký, nạp, debug, Live Watch và xóa đủ 16 trang.
- [ ] Khi có board, thử thêm G05/6, G07/8 và G0B/C với cấu hình bộ nhớ khác.
- [ ] Bổ sung F1 XL, value/connectivity, F4 hai bank, STOP/STANDBY, WBA6 1 MiB và WL3.
- [ ] Kiểm tra geometry, UID, Flash controller, RAM theo SKU WBA2/5 và các vùng
  SRAM/CCM ngoài phạm vi Live Watch. Đối chiếu [danh mục](docs/STM32_SUPPORT.md).
- [ ] Bổ sung ca biên cho bank, sector, alias, vùng nhớ liền nhau và vùng trống.
  Kiểm tra ADIv6 detached, multidrop, nhiều lõi và TrustZone trên board phù hợp.

## P3 · Độ ổn định và hiệu năng

- [ ] Chạy liên tục hai giờ, ghi độ trễ, số lần reconnect, heap và watchdog.
- [ ] Đo timing SWD, tốc độ đọc/nạp và ảnh hưởng của kích thước batch Live Watch
  lên ứng dụng STM32 ở từng mức clock.

## P4 · Hướng mở rộng cần chốt phạm vi

- [ ] Xác định nhu cầu nạp độc lập từ SD và OTA ESP32 có rollback, giữ NVS.
- [ ] Đánh giá mDNS, MCUViewer, SWO/trace, USB/CMSIS-DAP, RTT/RTOS và SWIM.
- [ ] Chỉ mở lại kế hoạch remote Internet sau khi thống nhất giao thức, xác thực
  và quyền điều khiển với phía extension.

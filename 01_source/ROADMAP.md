# Firmware · Việc tiếp theo sau 0.9.0

[Cấu hình hiện hành](README.md) · [Nghiệm thu C562](docs/C5_0_9_0_ACCEPTANCE.md) ·
[Kiểm thử](docs/REGRESSION.md) · [Phần việc trên PC](../04_extension_for_vscode/docs/ROADMAP.md)

## P0 · Điều tra lỗi kết nối

- [x] [WBA65 2 MiB](docs/WBA6_0_9_0_ACCEPTANCE.md) đạt nạp, xóa và Restore
  toàn ảnh tại 2 MHz sau khi chuyển sang burst 128 byte. Đã thêm chẩn đoán
  lỗi ghi trên console và kiểm thử hồi quy với vùng trống xen dữ liệu.
- [ ] Phối hợp với extension về thời gian chờ cho WBA65. Nạp và xác minh
  2 MiB mất khoảng 259 giây trên mạng thử, vượt mặc định 120 giây.
- [ ] [U575/585, ảnh 2 MiB](docs/U5_0_9_0_ACCEPTANCE.md) gặp lỗi ghi một lần ở
  4 MHz. Thu trạng thái Flash và lỗi SWD ngay khi ghi lỗi, so với 2 MHz.
  Phối hợp với extension về timeout cho ảnh lớn. Lượt nạp và kiểm tra
  2 MiB ở 2 MHz mất khoảng 213 giây, vượt mặc định 120 giây của VSIX.
- [x] [WB35/55](docs/WB_0_9_0_ACCEPTANCE.md) đã attach và Restore từ Flash
  ứng dụng trắng sau khi sửa xử lý HardFault. Không cần thử lại attach hay nRST.
- [x] [G47](docs/G4_0_9_0_DEBUG.md) đã attach ngay lần đầu ở cả bốn tốc độ
  trên Flash trắng và Restore 512 KiB ở 1 MHz với cùng bản sửa E01 như WB.
- [ ] WB35/55 có vùng bảo vệ CPU2. Phối hợp với extension để giới hạn
  Erase theo `flash_usable_kib`, kiểm tra lại SFSA ngay trước thao tác
  và từ chối khi ranh giới thay đổi. VSIX 0.9.0 vẫn phát `erase_mass`.
  Kiểm tra riêng đường GDB thô vì map vật lý vẫn có cả vùng bảo vệ.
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

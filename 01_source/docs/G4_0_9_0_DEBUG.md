# STM32G4 · Debug, nạp, xóa và khôi phục ngày 17/12/2026

**Đã khôi phục đúng 524.288 byte chương trình gốc trên một mẫu STM32G47.**
Nạp và xóa thành công. Restore khi Flash trắng cần thử lại thao tác attach
trong cùng phiên. Chưa nghiệm thu Restore tự động từ chip trắng với bộ 0.9.0
nguyên bản hoặc F5 từ giao diện VS Code. Không nối nRST.

## Cấu hình và nhận diện

Dùng firmware MAGIC 0.9.0 trên ESP32-S3, các module từ VSIX 0.9.0 và ARM GDB.
Sau khi PC và probe cùng mạng LAN, UDP 2023 xác nhận đúng probe.
Qua TCP 2022, SWD nhận ra một Cortex-M4 với CPUID `0x410fc241`,
IDCODE `0x20036469`, DEV_ID `0x469`. Driver báo `STM32G47`.
UID 96 bit khớp giữa các phiên. Chưa xác định mã đặt hàng đầy đủ của chip.

## Lượt đầu · Debug và sao lưu, không reset

| Bài thử | Bằng chứng |
|---|---|
| Memory Map | Map và chữ ký đều báo 512 KiB. Hai vùng xóa 256 KiB tại `0x08000000` và `0x08040000`, mỗi trang 2 KiB. |
| Attach tại 100 kHz | PC `0x08004092`, SP `0x200027a8`. Hai word đầu Flash là `0x200027f0` và `0x080002c1`. |
| Step và breakpoint | `stepi` từ `0x080040a2` đến `0x080040a4`. CPU chạy tiếp và dừng đúng breakpoint phần cứng tạm tại `0x080009ce`, sau đó detach. |
| Backup tại 400 kHz | Đọc đủ 524.288 byte từ `0x08000000` đến `0x0807ffff`. Bank đầu có 16.825 byte khác `FF`. Bank sau toàn `FF`. SHA-256 tính lại từ tệp khớp manifest. |
| Live Watch trên TCP 2024 | 20 mẫu CPUID và DHCSR ở 100 kHz. Sau backup, thêm 20 mẫu ở 400 kHz có cả SRAM tại `0x20000000`. Cả 40 mẫu có CPUID khớp và S_HALT bằng 0. |
| Kết thúc | GDB đóng 9/9 phiên, Live Watch đóng 2/2 phiên. Đọc thành công 40/40 yêu cầu, 100/100 giá trị hợp lệ, không ghi nhận lỗi I/O hoặc timeout. Probe ở trạng thái IDLE. |

SHA-256 của bản sao là `6d6ed140c71bbd1e1cbc70dfbd8310f97e5f995d247c494e4938798d953d7769`.
Log và backup lưu cục bộ trong `.cache/stm32-20261217-01/`.
`verified-backup.json` ghi đường dẫn manifest. Giữ `backup.json` cùng
`backup.bin` nếu cần sử dụng sau này.

## Lượt hai · Nạp, xóa và Restore qua hai bank

Ba ảnh gốc đọc ở 400 kHz và 1 MHz khớp từng byte trước khi ghi. Phiên nạp
và khôi phục dùng SWD 1 MHz, có reset qua GDB. Các lệnh ghi và xóa có
kiểm tra UID, CPUID, IDCODE và chữ ký dung lượng trong phiên thao tác.
Chỉ thử Flash chính từ `0x08000000` đến `0x0807ffff`.

| Phép thử | Kết quả |
|---|---|
| Nạp ELF 512 KiB | `compare-sections` khớp. Đọc lại đủ 256 trang × 2 KiB và đối chiếu với ảnh thử, bao gồm dấu riêng từng trang ở hai bank. |
| Chạy chương trình thử | Dừng tại `0x08000100`, chạy tiếp đến vòng lặp `0x08000108`. RAM tại `0x20000000` chứa `0x0469cafe`. |
| Xóa theo vùng | `monitor erase_range 0x08000000 0x80000` và `vFlashDone`. Sau khi kết nối lại, bản sao trước Restore có 524.288/524.288 byte là `FF`. |
| Restore qua ProbeService | Sau khi thử lại attach, GDB nạp bản gốc, so sánh khớp và dừng tại reset handler `0x080002c0`. Đọc lại từng byte khớp ảnh ban đầu. |
| Kiểm tra độc lập | Dữ liệu gốc chỉ nằm ở 9 trang đầu. Đã xóa lại 247 trang trống từ `0x08004800` đến hết Flash. Mở phiên mới, attach bình thường, thấy PC tại `0x080009aa` và đọc lại 512 KiB khớp bản gốc. |
| Kết thúc | Live Watch báo CPU không halt trong 20/20 mẫu. Bộ đếm từ lúc khởi động ghi 33/33 phiên GDB và 3/3 phiên Live Watch đã đóng. SWD đã trả về 400 kHz. |

### Lỗi cần xử lý khi Flash trắng

Ngay sau khi xóa và detach, `swd_scan` thấy STM32G47 nhưng `vAttach;1` trả
`E01`. Cả 1 MHz, 400 kHz và 100 kHz đều gặp lỗi. Bắt đầu lại từ bước quét
vẫn gặp lỗi. Thử lại `vAttach;1` ngay trên cùng kết nối, không quét lại,
trả `T05thread:1;`. GDB thấy PC `0x00000000`, SP `0xfffffff8`, xPSR
`0x01000003` (HardFault). Chưa kết luận nguyên nhân bên trong firmware.

Kịch bản khôi phục tạm thời thêm một lần attach cho client RSP và gửi
`maintenance packet vAttach;1` trước `attach 1` trong hai batch GDB
sao lưu và nạp lại. Toàn bộ kiểm tra danh tính vẫn chạy. Không có thay đổi
trong firmware hoặc VSIX. Sau khi nạp lại, đã bỏ bước bổ sung này.

### Bằng chứng lưu cục bộ

Trong cùng thư mục log, `g4-state.json` ghi lần thất bại khi chuẩn bị Restore.
`g4-recovery.json` giữ lịch sử lỗi cùng kết quả cuối `original-verified`.
`repeat-attach-output.log` ghi lần attach thứ hai thành công. `released.json`
ghi trạng thái cuối của probe. Ảnh gốc và cả hai lần đọc lại sau Restore
có cùng SHA-256 nêu ở lượt đầu.

| Ảnh đối chiếu | SHA-256 |
|---|---|
| Ảnh thử dạng BIN và dữ liệu đọc lại | `704424ffa298d1600aa6a951ef58088831739f3aaf7b28d656aa424b40a45834` |
| 512 KiB sau khi xóa | `043e238a765f7cfbc62596a50e53c8ffb6b188a99357b0ebede251725d67589f` |

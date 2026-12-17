# STM32WBA6x 2 MiB · Kiểm thử ngày 17/12/2026

**Debug đạt. Nạp và Restore toàn ảnh ở 2 MHz chưa đạt.** Sau lỗi Restore,
đã xác nhận bằng một lượt đọc độc lập rằng toàn bộ Flash chính khớp bản gốc.

## Nhận diện và bản sửa

Trước khi sửa, GDB thấy `Unknown ARM Cortex-M Designer 0x20 Part ID 0x4b00 M33`.
Đọc trực tiếp cho thấy CPUID `0x410fd214`, DBGMCU_IDCODE `0x100164b0` và
DEV_ID `0x4b0`. Driver trước đó loại target ngay ở bước kiểm tra part.

Trong [stm32wba_probe](../components/probe_bmd/targets/probe_stm32wba.c),
chỉ quy đổi part `0x4b00` thành `0x4b0` trong biến cục bộ. Vẫn yêu cầu
DBGMCU khớp trước khi đăng ký bộ nhớ. Bộ [test controller](../tests/controllers_test.c)
bổ sung trường hợp part hợp lệ, part gần giống, TZEN bật và DEV_ID khác.

Sau khi nạp lại ứng dụng ESP32-S3, module từ VSIX 0.9.0 đọc được UID 96 bit,
Flash 2 MiB và RAM 512 KiB qua `identity-v1`. Kết quả xác nhận nhóm WBA6x.
Chưa xác nhận mã đặt hàng cụ thể trên vỏ chip.

## Cấu hình và giới hạn

- Kết nối qua LAN, Local Bridge và ARM GDB, không dùng nRST. Chưa thử F5
  trong giao diện VS Code.
- Flash chính `0x08000000` đến `0x081fffff`. Mỗi bank có 128 trang 8 KiB.
  Extension thấy một vùng xóa liên tục, driver xử lý ranh giới tại `0x08100000`.
- `FLASH_OPTR = 0x1feff8aa`, hai bank, không hoán đổi bank, TZEN tắt,
  RDP `0xaa`. Bốn thanh ghi WRP đều đọc được `0xff80ffff`. Tham chiếu
  [CMSIS của ST](https://raw.githubusercontent.com/STMicroelectronics/cmsis-device-wba/main/Include/stm32wba65xx.h)
  và [phạm vi driver](CONTROLLERS.md). Kịch bản kiểm tra thêm OPTR và WRP
  trước khi ghi hoặc xóa. Không ghi OTP hay option bytes.
- Khi thử Flash, đặt SWD 2 MHz và thời gian chờ phản hồi GDB 85 giây.
  Kịch bản cho phép mỗi tiến trình GDB chạy tối đa 1.800 giây để tránh ngắt
  giữa chừng. VSIX 0.9.0 mặc định 120 giây và giới hạn cấu hình ở 600 giây.
  Không sửa gói VSIX.

## Debug và bảo toàn dữ liệu

Ở 100 kHz, `stepi` đưa PC từ `0x08013e86` tới `0x08000800`.
Breakpoint phần cứng tạm dừng đúng tại `0x080007f8`. Sau detach, Live Watch
đọc đủ 20/20 mẫu CPUID, DHCSR và SRAM, không có mẫu nào báo S_HALT.

Trước khi cập nhật probe, đã đọc toàn bộ Flash qua GDB. Bản backup do
extension tạo sau cập nhật và bản tự động trước khi nạp cùng khớp từng byte.
Ảnh gốc có SP `0x20070000`, reset vector `0x0800c439`. Có 237.262 byte
khác `FF` nằm trong 30 trang đầu. Từ `0x0803c000` trở đi có 226 trang trống.

Đã thử riêng trang cuối bank 2 ở `0x081fe000`. Trang ban đầu toàn `FF`,
đọc lại đúng 8.192 byte mẫu sau ghi, rồi trở về toàn `FF` sau xóa.

## Hai lượt ghi toàn ảnh ở 2 MHz

1. Ảnh thử dùng reset handler tại `0x08000100`. Từ trang 1 đến 255,
   mỗi trang lặp một từ 32 bit bằng `0x4b000000` cộng số thứ tự trang.
   Sau khoảng 331 giây, GDB báo `Error writing data to flash` trong
   `load`. Không chạy tiếp bước xóa toàn chip riêng.
2. Bản sao tự động trước Restore cho thấy 1.159.424 byte đầu khớp ảnh thử.
   Tại `0x0811b100` có 16 byte toàn `FF`, sau đó 1.280 byte khớp tiếp.
   Từ `0x0811b610` tới cuối Flash đều là `FF`. Địa chỉ đầu tiên lệch
   nằm ở trang 141, thuộc bank 2. CPU dừng ở `0x08000108` khi attach lại.
3. Restore từ backup gốc cũng báo `Error writing data to flash` trong
   `load`. Đọc riêng 30 trang có dữ liệu, sau đó tạo backup mới trong một
   phiên độc lập. Cả 245.760 byte đầu và toàn ảnh 2 MiB đều khớp bản gốc.
   Đọc khớp các byte `FF` không cho biết lệnh ghi nào đã thất bại.
4. Đưa 226 trang vốn trống về trạng thái xóa bằng `erase_range` rồi
   `vFlashDone`. GDB thấy PC `0x08013e50` trong ứng dụng gốc. OPTR và
   bốn thanh ghi WRP vẫn như lúc bắt đầu.

Khi kiểm tra sau lỗi, NSSR và thanh ghi ECC tại `0x40022030` đều bằng 0.
Chưa ghi được trạng thái đúng lúc lỗi. Hai lượt đều dừng trước giới hạn
chờ. Không đủ dữ liệu để quy nguyên nhân cho tốc độ SWD, đường truyền hay
controller. Cần ghi lại lỗi đầu tiên trong driver trước khi thử lại toàn ảnh.

## Thử lại từng vùng ở 1 MHz

| Trang | Bắt đầu | Số byte | Đọc trước, ghi, đọc đối chiếu, xóa và đọc lại |
|---|---|---:|---|
| 141, chứa địa chỉ lệch | `0x0811a000` | 8.192 | Đạt |
| 127 và 128, qua ranh giới hai bank | `0x080fe000` | 16.384 | Đạt |

Không ghi lại 30 trang ứng dụng ở lượt này. Chưa thử toàn ảnh ở 1 MHz.

## Trạng thái bàn giao

Phiên đọc độc lập cuối cùng khớp 2.097.152/2.097.152 byte và SHA-256 gốc.
Live Watch sau khôi phục đạt 20/20 mẫu, S_HALT bằng 0. Đã trả SWD về
400 kHz. Console báo GDB IDLE, đã đóng 42/42 phiên GDB và 2/2 phiên
Live Watch. Không có lỗi I/O hay timeout giao thức trong các bộ đếm này.

Bằng chứng cục bộ ở `.cache/stm32-20261217-03/`. Xem `verified-backup.json`
để tìm bản gốc. `wba-state.json` ghi hai lỗi ở lượt toàn ảnh. Các bước
kiểm tra độc lập và khôi phục tiếp theo được ghi riêng ở `restore-check.json`,
`cleanup.json`, `wba-retry.json`, `wba-verified-final.json` và `released.json`.
Giữ `backup.bin` cạnh `backup.json` khi lưu bản sao.

## Kiểm thử trên PC

Đã chạy các bộ `tools/test_*_host.py` với GCC. Bộ controller WBA/WL3
đạt 1.436 ca, phát hiện đủ 6 lỗi cài thử, kể cả trường hợp bỏ qua DEV_ID
khi part là `0x4b00`. Các bộ UID (468 ca monitor), magic_info, MEM-AP
(573 ca), Live Watch và vòng đời phiên (73 ca) đều đạt. Các thử nghiệm
trên mô hình không xác nhận hoạt động trên các biến thể WBA khác.

## SHA-256

| Dữ liệu | SHA-256 |
|---|---|
| Firmware ESP32-S3 0.9.0 sau sửa | `83e1cf9941259fcce4f5557c466ab640cb7bf4b43980e70775366374d2c81697` |
| VSIX 0.9.0 | `0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239` |
| Flash gốc | `190454fe7e7ac9ed55abe7f675c46a0b3ca1cb2b375b3a0917ab780dfcacecb0` |
| Ảnh thử dạng BIN | `7f702a5092d05390197ff420a0ccfb2fe0b7938cd93e6ecf40f98be9d447c7a1` |
| Sau lỗi nạp, trước Restore | `4a6f0d7570dc5ca1bfb15d8c2d3889d9be685478aae4505c295a6138487ddb95` |

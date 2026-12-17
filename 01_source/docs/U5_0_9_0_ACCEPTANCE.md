# STM32U575/585 · Thử nghiệm ngày 17/12/2026

**Đạt chu trình nạp, xóa, Restore ở SWD 2 MHz.** Bản đọc độc lập cuối
cùng khớp 2.097.152 byte gốc. Lượt ghi ảnh thử ở 4 MHz bị lỗi một phần
và đã được khôi phục trước khi thử lại.

## Cấu hình

Thử một board có sẵn ứng dụng. Driver nhận diện nhóm STM32U575/585,
Cortex-M33, CPUID `0x410fd214`, IDCODE `0x30076482`, DEV_ID `0x482`.
Chưa xác nhận mã đặt hàng trên vỏ chip. Dùng ESP32-S3 chạy MAGIC 0.9.0,
các module từ VSIX 0.9.0 và ARM GDB qua LAN, không nối nRST.

- Map và chữ ký đều báo 2 MiB từ `0x08000000` đến `0x081fffff`.
  Mỗi bank có 128 trang × 8 KiB. Bank 2 bắt đầu tại `0x08100000`.
- Đọc `FLASH_OPTR = 0x1feff8aa`. Cấu hình hiện tại có hai bank, không
  hoán đổi bank, TZEN bằng 0. Đã đối chiếu các trường thanh ghi với
  [định nghĩa CMSIS của ST](https://raw.githubusercontent.com/STMicroelectronics/cmsis-device-u5/master/Include/stm32u585xx.h).
  Các kịch bản kiểm tra UID, dung lượng, OPTR và bốn thanh ghi WRP trước
  khi ghi hoặc xóa. Không sửa option bytes hay OTP.
- Đặt timeout cho từng tiến trình GDB ở lượt nạp và Restore là 600 giây.
  Chưa kiểm tra F5 trong VS Code, cấu hình TrustZone bật hay mẫu U5 khác.

## Debug và sao lưu

Ở 100 kHz, `stepi` chuyển PC từ `0x0800033a` đến `0x0800033e`.
Breakpoint phần cứng tạm dừng đúng tại `0x08000342`. Sau detach, Live Watch
đọc được 20/20 mẫu CPUID, DHCSR và SRAM. Các mẫu đều có S_HALT bằng 0.

Ảnh gốc có SP ban đầu `0x20002fb8`, reset vector `0x0800024d` và 31.303 byte
khác `FF`, chỉ nằm trong bốn trang đầu. Hai bản sao 2 MiB ở 2 và 4 MHz khớp
từng byte. Extension còn tạo backup trước mỗi lần nạp và Restore.

## Lượt 4 MHz

1. Đọc, ghi, đọc đối chiếu và xóa trang cuối bank 2 tại `0x081fe000`.
   8.192 byte sau xóa khớp trang trắng ban đầu. ELF một trang dùng để
   ghi dữ liệu có địa chỉ vào do objcopy dịch sai thành `0x101fe24c`.
   Không dùng ELF này để chạy ứng dụng. Sau khi xóa trang và kết thúc
   chế độ Flash, đã xác nhận PC trong chương trình gốc tại `0x080075b6`.
2. Ảnh thử toàn bộ 2 MiB có reset handler tại `0x08000100`. GDB báo
   `Error writing data to flash` trong `load`. Bản đọc sau lỗi khớp chính xác
   40.944 byte đầu ảnh thử, phần còn lại toàn `FF`. Bỏ qua bước xóa riêng.
3. Restore từ ảnh gốc ở cùng 4 MHz thành công. GDB dừng tại reset handler
   `0x0800024c`. Cả bản đọc sau ghi và bản sao độc lập ở phiên mới đều
   khớp 2.097.152 byte gốc. Chưa xác định nguyên nhân lỗi ghi.

## Lượt 2 MHz

Giữ nguyên board, UID và ảnh thử. So từng byte bản sao tự động với ảnh gốc
trước khi cho phép ghi. Kiểm tra lại thanh ghi trong phiên GDB thực hiện
thao tác. Không có thay đổi trong firmware hoặc VSIX.

| Hạng mục | Kết quả |
|---|---|
| Nạp và xác minh | GDB báo 33 KB/s ở bước `load`. Dừng tại `0x08000100`. Cả `compare-sections` và bản đọc lại bằng GDB đều khớp, bao gồm dấu riêng từng trang ở hai bank. |
| Thực thi | Khi attach lại thấy PC `0x08000108`, SP `0x20001000`, RAM tại `0x20000000` chứa `0x0482cafe`. |
| Xóa | `erase_range` trên 256 trang Flash chính, sau đó `vFlashDone`. Đọc lại qua bản sao trước Restore, 2.097.152/2.097.152 byte là `FF`. |
| Restore | Attach từ Flash trắng thành công ngay lần đầu. Không kích hoạt nhánh thử lại dành cho lỗi `E01`. Tốc độ `load` do GDB báo là 34 KB/s. Dừng tại `0x0800024c`, đối chiếu khớp toàn bộ 2 MiB. |
| Vùng trống | Đưa 252 trang gốc không có dữ liệu từ `0x08008000` đến hết Flash về trạng thái xóa. Phiên kế tiếp thấy PC tại `0x0800195a`. |
| Kiểm tra cuối | Sao lưu lại trong phiên mới, đối chiếu từng byte và SHA-256 khớp với bản gốc. Live Watch đọc 20/20 mẫu sau Restore, S_HALT bằng 0. Đã nhả CPU và trả SWD về 400 kHz. |

Lượt nạp kèm so sánh và đọc lại mất khoảng 213 giây. Giai đoạn tương ứng
khi Restore mất khoảng 202 giây. Cả hai số đo đều chưa gồm thời gian
sao lưu tự động. VSIX 0.9.0 đặt `magicProbe.operationTimeoutSeconds` mặc
định 120 giây cho một tiến trình GDB. Khi tái hiện với ảnh 2 MiB trên
cấu hình này, chọn 600 giây để tránh ngắt giữa phiên.

## Bằng chứng cục bộ

Lưu trong `.cache/stm32-20261217-02/`. Xem `verified-backup.json` để tìm
bản gốc. Giữ `backup.bin` cạnh `backup.json`. Lịch sử 4 MHz nằm trong
`u5-state.json`, lượt 2 MHz nằm trong `u5-retry.json`. Tốc độ trong báo cáo
là giá trị SWD đặt qua GDB, chưa đo dạng sóng trên chân SWCLK.

| Dữ liệu | SHA-256 |
|---|---|
| Gốc | `cc2f7df1bb8cac631716a908c93a5783488ca53a3dc9acaaaf2025dcd9a2ef1a` |
| Ảnh thử dạng BIN | `0385e4dd17cf8c57fc4a6d0d2e356e000a173e3868e0fa566ee2e1053276d7e1` |
| Ảnh trắng | `4bda3a28f4ffe603c0ec1258c0034d65a1a0d35ab7bd523a834608adabf03cc5` |

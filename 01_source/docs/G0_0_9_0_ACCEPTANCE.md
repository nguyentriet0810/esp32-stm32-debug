# STM32G03/4 · Nghiệm thu ngày 14/12/2026

**Đạt trên một mẫu 32 KiB.** Sau khi thử, cả 32.768 byte Flash chính đều
là `FF`, giống trạng thái ban đầu. Không ghi OTP hoặc option bytes.

## Cấu hình

- ESP32-S3 `magic-aca7042e2164`, firmware 0.9.0 xác nhận qua COM9, UDP và
  `magic_info`. Dùng bản đang chạy trên probe.
- Extension MAGIC 0.9.0 giải nén từ VSIX, gọi ProbeService, ARM GDB qua Local
  Bridge và LiveWatchClient. Các cổng LAN là UDP 2023, TCP 2022 và TCP 2024.
- SWD 100 kHz do đầu dây cắm hờ. Không nối nRST. GDB vẫn có thể khởi động
  lại ứng dụng bằng lệnh `run`.
- Cortex-M0+, CPUID `0x410cc601`, IDCODE `0x10016466`, DEV_ID `0x466`.
  Driver nhận diện nhóm STM32G03/4. Chưa xác định mã đầy đủ trên vỏ chip.
  UID đối chiếu trong các phiên là `004e009d4634501220353233`.

## Bằng chứng

| Phép thử | Kết quả thực tế |
|---|---|
| Nhận diện | `identity-v1`, UID hợp lệ, `map_valid=true`, `can_flash=true`. Map chung báo 64 KiB. Chữ ký báo 32 KiB, extension giới hạn đúng 32 KiB. |
| Sao lưu | Hai lần đọc độc lập trước bài thử và lần kiểm tra sát lúc nạp đều cho ảnh trắng. Extension còn tự lưu bản sao trước `load`. |
| Nạp | [Ảnh thử](../tests/fixtures/stm32g0/main.S) phủ 16 trang × 2 KiB, có dấu riêng theo trang. GDB `compare-sections` khớp, đọc lại và so từng byte với ảnh tạo từ ELF đều khớp. |
| Debug | Dừng ở `Reset_Handler` tại `0x080000c0`. Attach lại, breakpoint phần cứng tại `0x080000ca`, sau `stepi` PC là `0x080000cc`, SP là `0x20002000`. |
| Live Watch | Sau detach, thu đủ 30 mẫu ở mức đặt 10 Hz. Tại `0x20000000` luôn thấy `0x0466cafe`, bộ đếm tại `0x20000004` có 30 giá trị khác nhau, từ 1.381.092 tới 11.571.882. Bit S_HALT của DHCSR luôn bằng 0. |
| Trả chip về trắng | Kiểm tra lại UID và dung lượng ngay trong phiên xóa. `erase_range 0x08000000 0x8000`, `vFlashDone` trả `OK`. Mở phiên mới đọc cả vùng `0x08000000–0x08007fff`, xác nhận 32.768/32.768 byte là `FF`. |

Sau bài thử, probe báo `gdb=IDLE`, `target=NONE`, `errors=0`. Từ cuối lượt
thăm dò đến cuối lượt nghiệm thu, số phiên GDB mở/đóng tăng từ 5/5 lên
19/19, Live Watch từ 2/2 lên 3/3. Số yêu cầu đọc thành công tăng từ 69/69
lên 99/99, không có lỗi đọc. Bộ đếm `DIAG_LIVE.io_errors` từng ghi nhận
1 lỗi ở lượt thăm dò trước và vẫn là 1 sau nghiệm thu. Chưa xác định nguyên nhân.

## SHA-256

| Dữ liệu | SHA-256 |
|---|---|
| VSIX 0.9.0 | `0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239` |
| Ảnh thử dạng BIN và ảnh đọc lại sau nạp | `4a9eef1cb721d0f7fee91b300b7c4866db637700e5b10e1e3c5b893965ca25ef` |
| Flash trắng ban đầu và sau khi xóa | `2d864c0b789a43214eee8524d3182075125e5ca2cd527f3582ec87ffd94076bc` |

## Phạm vi và chạy lại

Kết quả chỉ áp dụng cho mẫu trên. Chưa thử F5 từ giao diện VS Code, khôi
phục ảnh có dữ liệu, clock cao hơn hay các biến thể G0 khác.
Sau lượt thử thật, đã bổ sung điều kiện xóa khi nạp lỗi và kiểm tra bằng
mô phỏng 5 trường hợp gồm chip vẫn trắng, dữ liệu lạ, ghi dở, UID đổi
và chip có dữ liệu từ đầu. Chưa thử rút dây giữa lúc nạp trên mạch thật.
Xem [quy trình chạy lại](REGRESSION.md#thử-trên-g034-trắng-32-kib).
Log và backup lưu cục bộ trong `.cache/g0-20261214-01/`, gồm
`acceptance/state.json`, `acceptance/service.log`, `acceptance/debug-output.log`,
`acceptance/blank-output.log`, `final.json` và `post-acceptance.json`.

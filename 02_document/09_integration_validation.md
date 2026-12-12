# Kiểm chứng tích hợp MAGIC 0.9.0

**Phạm vi phần cứng đã xác nhận cho cặp 0.9.0 là NUCLEO-C562RE.**
Lượt thử ngày 12/12/2026 dùng ESP32-S3 N16R8 trên COM9, SWD 400 kHz,
không nối nRST, ARM GDB và module từ VSIX. Cần thử F5 trực tiếp trên từng adapter.

## Bằng chứng theo từng lớp

| Phép kiểm | Kết quả | Phạm vi |
|---|---|---|
| Hồi quy firmware sau khi dọn | 14/14 nhóm đạt | Chạy trên PC với VSIX 0.9.0, dùng ELF sẵn có, không build lại hoặc truy cập board |
| Extension sau khi dọn | 89/89 test đạt, 0 bỏ qua | `npm.cmd run verify` gồm kiểm tra cấu trúc và unit test |
| KiCad và cấu hình Debug | 14 GPIO và các đầu nối OLED, debug, SD khớp | Netlist xuất từ AI_PCB đối chiếu với Kconfig, defaults và `sdkconfig.vscode` |
| Phát hành firmware 0.9.0 | 15/15 nhóm trên PC | Lượt phát hành có cả bước build và kiểm kê ELF |
| C562 trên mạch | 15/15 bài và bài LAN bổ sung đạt | Đọc, nạp, kiểm tra hai bank, debug, Live Watch, reconnect và restore |
| IDE trên mạch | Còn mở | Chạy F5/Attach với từng adapter và router đổi IP thực |

Các hàng là những lần chạy khác nhau. Số nhóm của lượt phát hành có thêm
bước build so với lần chạy lại. Kết quả thuộc đúng ảnh đã đo. Một lần kiểm kê
ELF có sẵn không xác nhận mọi thay đổi trong cây nguồn đã được biên dịch.

## NUCLEO-C562RE

Xem [báo cáo C562 và SHA-256 của từng ảnh](../01_source/docs/C5_0_9_0_ACCEPTANCE.md).

- DEV_ID `0x44e`, Flash 512 KiB chia hai bank, RAM 128 KiB. Đã đọc lại và
  đối chiếu đủ 524.288 byte sau khi phục hồi. UID hoặc signature sai bị chặn.
- Live Watch thu 1.132 mẫu trong 59,953 giây khi có GDB. Sau khi chủ động ngắt
  socket, client nhận mẫu mới sau 565 ms trên cùng IP.
- Đạt 100 lần kết nối lại mỗi dịch vụ. Địa chỉ cũ được giả lập với loopback,
  sau đó tìm lại probe qua broadcast LAN thật. Còn phải thử DHCP đổi IP thực.
- Kết thúc lượt thử, 213/213 phiên GDB và 115/115 phiên Live Watch đã đóng.
  Đây là số đo của cấu hình thử, không phải cam kết thời gian đáp ứng.

## Bằng chứng giữ lại từ các phiên bản trước

| Board hoặc chức năng | Mốc có bằng chứng | Cần làm tiếp |
|---|---|---|
| F1 DEV_ID 0x410 | Firmware 0.8.5, VSIX 0.8.3, phục hồi 64 KiB | Chạy lại trên 0.9.0 |
| F411 DEV_ID 0x431 | 0.8.5, phục hồi 512 KiB, từng gặp timeout TCP 2024 | Điều tra cả khi 100 lần thử lại đã đạt |
| F401 DEV_ID 0x433 | 0.8.4 | Chạy lại các bài trên silicon |
| H503 | 0.8.5, hai bank, alias SRAM, phục hồi 128 KiB | Hồi quy trên 0.9.0 |
| OLED và microSD | PCB COM9 ngày 26/11 đã báo OLED online, SD mounted | Thử encoder, lưu NVS, I/O và tình huống lỗi khi có GDB |

Tra [báo cáo firmware cũ](https://github.com/nguyentriet0810/esp32-stm32-debug/tree/5ac13e4/01_source/docs)
và [nhật ký phần cứng tháng 11](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4/02_document/09_integration_validation.md).
[Báo cáo extension](../04_extension_for_vscode/docs/VALIDATION_0_9_0.md) ghi riêng
các lượt giả lập và kiểm thử trên PC trong giai đoạn bàn giao.

## Chạy lại trên PC

Từ gốc repo, dùng gói VSIX 0.9.0 gốc trong `04_extension_for_vscode/dist/`,
GCC host, môi trường Python dự án, Node.js và dependency của extension.

```powershell
npm.cmd --prefix .\04_extension_for_vscode run verify
if ($LASTEXITCODE) { throw 'Kiểm tra extension thất bại' }
& .\01_source\.tooling\python-env\Scripts\python.exe .\01_source\tools\run_regression.py --cc C:/MinGW/bin/gcc.exe
if ($LASTEXITCODE) { throw 'Kiểm tra firmware thất bại' }
```

Điều chỉnh đường dẫn GCC theo máy. Thêm `--build` nếu cần tạo lại ELF.
Báo cáo mặc định nằm ở `01_source/.cache/system-regression/host-gate.json`.
Dùng `--output` riêng khi giữ kết quả làm bằng chứng phát hành.
[Đối chiếu GPIO](02_build_and_tooling.md#đối-chiếu-gpio-với-kicad) và
[quy trình C562](../01_source/docs/REGRESSION.md) là hai phép thử riêng.
Bài C562 có ghi Flash và cần bản sao gốc đã xác minh.

# Debug STM32 bằng MAGIC 0.9.0 trong VS Code

Mở workspace của ứng dụng STM32. F5 trong workspace ESP32 sẽ debug chính probe.
Nếu cần quan sát chương trình đã có, chọn **Attach without flashing**.
**Launch có thể ghi Flash ngay khi bấm F5.**

## 1. Chuẩn bị

- Cài `magic-debugger-tool-0.9.0.vsix` từ `04_extension_for_vscode/dist/` bằng
  **Extensions → Install from VSIX…** nếu đã có gói bàn giao. Thư mục này được
  Git bỏ qua. Xem [hướng dẫn phát triển và đóng gói](../04_extension_for_vscode/README.md)
  khi làm việc từ source.
- Giữ debugger của project. Cortex-Debug dùng server external. Với bộ ST,
  cài thêm **STM32Cube Debug Generic GDB Server**. Kiểm tra ARM GDB, bước build
  và ELF của preset đang chọn.
- Cấp nguồn cho target và nối [GND, SWDIO, SWCLK](05_hardware_and_local_ui.md).
  Connect under reset cần dây nRST. Lượt C562 dùng 400 kHz, không nối nRST.
- Đưa PC và probe vào cùng LAN hoặc kết nối AP của probe. Gõ `status`
  trên console ESP32 để xác định IP hiện tại.

## 2. Dùng extension MAGIC

1. Chọn **Scan LAN** rồi chọn đúng probe theo ID. Nếu UDP bị chặn, dùng
   **Configure Probe** và nhập IP thủ công. Chế độ này không tự xác minh ID.
2. Chạy **Check Connection**, **Scan SWD** và **Inspect Target**.
   Kiểm tra đúng chip, dung lượng, UID và khả năng nạp.
3. Chọn **Use MAGIC Wi-Fi Probe in Project** rồi chọn cấu hình gốc.
   Extension tạo thêm cấu hình có hậu tố `(MAGIC Wi-Fi)`. Giữ bản có dây để đối chứng.
4. Kiểm tra các hook cũ. Nếu task build có cả lệnh nạp, tách thao tác nạp trước khi dùng Launch.
5. Để quan sát, chọn **Attach without flashing** với ELF khớp chương trình trên board.
   Để chạy Launch, chọn cấu hình MAGIC trong Run and Debug rồi bấm F5.

F5 giữ request của cấu hình đã chọn. Luồng nạp có quản lý hỗ trợ một ELF ARM,
tạo backup trước khi ghi và đọc lại các section sau nạp. Offset khác 0 phải là bội
1 KiB và đúng đầu sector. Xem [trình tự và điều kiện kiểm tra](10_project_logic.md).
Đường dẫn backup và log nằm trong **Output → MAGIC Probe**.

### Theo dõi RAM khi STM32 đang chạy

Khi debugger đang dừng, thêm biến vào Live Watch hoặc nhập địa chỉ RAM.
Chọn **Start Live Watch**, sau đó cho target tiếp tục chạy. Mở Plotter để
xem đồ thị. CSV chỉ chứa phần còn trong bộ đệm, tối đa 1.200 mẫu.
Kiểm tra lại địa chỉ sau khi đổi ELF. Phiên gắn ID có thể thử nối lại
Live Watch tối đa ba lần, không tự khởi động lại lệnh nạp.

### Kiểm tra bản sao trước khi phục hồi

Dùng **Create backup** để lưu Flash. Giữ `backup.bin` và `backup.json` cùng nhau.
**Browse backups → Verify backup offline** kiểm tra manifest, kích thước và SHA-256
trên đĩa. Khi Restore, kiểm tra thêm đúng board, UID nếu có, địa chỉ và dung lượng.
Nếu target generic thiếu UID, hai chip cùng loại có thể có cùng CPUID và layout.

## 3. Attach trực tiếp bằng Cortex-Debug

Dùng mẫu dưới đây khi cần kiểm tra GDB trực tiếp qua TCP 2022. Mẫu bỏ qua
gateway, Discovery, kiểm tra ID và luồng backup của MAGIC. Đóng phiên GDB khác trước.

Sao chép [launch.json mẫu](examples/vscode/launch.json) vào `.vscode/launch.json`
của **project STM32**. Nếu đã có file này, ghép configuration và inputs vào file hiện có.

Trong Run and Debug, chọn `STM32: Attach via ESP32 Wi-Fi`, nhấn F5 và nhập:

1. Đường dẫn ELF tính từ thư mục project đang mở, ví dụ `Debug/my_application.elf`
   hoặc `build/firmware.elf`. Dùng dấu `/` trong đường dẫn.
2. IP và cổng probe, ví dụ `192.168.4.1:2022`.

Cortex-Debug tự kết nối bằng `target extended-remote`. Sau đó mẫu chạy:

```text
set mem inaccessible-by-default off
monitor connect_rst disable
monitor frequency 400000
monitor swd_scan
attach 1
```

Mẫu dành cho một STM32 được scan thành target số 1. Scan phải nhận được target;
nếu scan thất bại thì dừng và kiểm tra SWD/nguồn, không coi việc mở được TCP là debug thành công.

## 4. Kiểm tra và xử lý lỗi

| Tình huống | Thao tác |
|---|---|
| Không tìm được probe | Xem `status`, kiểm tra UDP 2023 và mạng cô lập client |
| GDB kết nối được, scan trống | Kiểm tra nguồn target, GND, SWDIO/SWCLK và tần số |
| Không dừng đúng dòng | Đối chiếu ELF, symbol, preset và source mapping với ảnh thực trên chip |
| Live Watch mất mẫu | Kiểm tra TCP 2024, vùng RAM, trạng thái sleep và `diag` |
| Mất Wi-Fi trong lúc nạp | Giữ backup và log, kiểm tra lại UID cùng trạng thái Flash trước khi quyết định phục hồi |

Bài thử C562 đã kiểm tra giao tiếp và workflow qua module từ VSIX.
Để nghiệm thu IDE, chạy riêng hai adapter, Debug và Release, ghi lại số lần
build/nạp, breakpoint, Watch, Step, Restart và Stop. Kiểm tra Attach giữ nguyên Flash.
Xem [bảng kiểm chứng](09_integration_validation.md).

## 5. Tài liệu tham chiếu

- [Cortex-Debug: external GDB server](https://github.com/Marus/cortex-debug/wiki/External-gdb-server-configuration).
- [Thuộc tính cấu hình Cortex-Debug](https://github.com/Marus/cortex-debug/blob/v1.12.1/debug_attributes.md).
- [Trình tự kết nối/attach của external controller 1.12.1](https://github.com/Marus/cortex-debug/blob/v1.12.1/src/external.ts).
- [Logic GDB và SWD của dự án](10_project_logic.md).

# Demo STM32CubeIDE for VS Code + MAGIC Wi-Fi

Thiết lập bằng giao diện VS Code ngày 08/12/2026.

## Mở đúng môi trường

- Thư mục demo: `D:\esp32_debug\06_test\stm32f103_wifi_demo`.
- Profile riêng: **STM32 MAGIC Test**. Kiểm tra tên profile ở menu Manage góc trái dưới.
- STM32CubeIDE for Visual Studio Code **3.12.0**, publisher **STMicroelectronics**.
- MAGIC Debugger Tool **0.3.0**, cài từ `04_extension_for_vscode/dist/magic-debugger-tool-0.3.0.vsix`.

## Các bước đã thực hiện qua giao diện

1. Tạo folder `06_test` bằng File Explorer.
2. VS Code: Profiles > New Profile > tên `STM32 MAGIC Test`, Copy from `None`; gắn folder `06_test` với profile.
3. Extensions: tìm **STM32CubeIDE**, chọn gói chính thức của STMicroelectronics, bấm **Install**.
4. Extensions > menu ba chấm > **Install from VSIX...** > chọn gói MAGIC 0.3.0.
5. Thanh STM32Cube > **Create empty project**: tên `stm32f103_wifi_demo`, Device `STM32F103C8T6`, parent folder `06_test`, toolchain `GCC`, bấm **Create project**.
6. Mở folder project vừa tạo bằng profile trên; chọn configure preset **Debug**. ST tự thiết lập CMake và các gói công cụ.
7. Dùng chương trình PC13 từ `05_stm32/stm32f103_magic_cmake/Src/main.c` làm `Src/main.c` của project mới. LED đổi trạng thái mỗi 250 ms bằng HSI 8 MHz và SysTick.
8. Bấm nút **Build** ở thanh trạng thái; build Debug thành công.
9. Run and Debug > **create a launch.json file** > **STM32Cube: STM32 Launch STLink GDB Server** > lưu. Đây là cấu hình ST-LINK có dây gốc.
10. MAGIC Probe > bấm dòng địa chỉ: host `192.168.137.18`, TCP port `2022`; bấm **Check connection**. IP có thể đổi sau khi probe kết nối Wi-Fi lại.
11. MAGIC Probe > **Use MAGIC Wi-Fi probe in project** > chọn cấu hình ST-LINK vừa tạo. MAGIC thêm bản `(MAGIC Wi-Fi)` sử dụng debugger Generic GDB của ST.
12. Run and Debug > chọn **STM32Cube: Launch ST-Link GDB Server (MAGIC Wi-Fi)** > **F5**. MAGIC chuẩn bị backup/nạp/xác minh ELF rồi chạy debugger ST.
13. Thêm Watch `blink_edges`, `blink_uptime_ms`; đặt breakpoint tại `Src/main.c:81`. F5 để chạy tiếp, F10 để Step Over, Shift+F5 để ngắt phiên debug.

## Kết quả kiểm tra thực tế

- Debug build thành công, exit code 0.
- Probe Wi-Fi `192.168.137.18:2022` kết nối thành công.
- Debugger dừng tại `main.c:89` khi vào main.
- Breakpoint tại SysTick hoạt động: `blink_edges = 1`, `blink_uptime_ms = 250`; lần tiếp theo là `2` và `500`.
- Step Over bằng F10 hoạt động.
- Cấu hình ST-LINK gốc được giữ lại trong `.vscode/launch.json`.

## Hạn chế quan sát được

Bảng **STM32Cube Fault Status Registers** báo không đọc được địa chỉ `0xe000ed38` và `0xe000ed2c` khi dừng. Breakpoint, Watch và Step Over vẫn chạy; chức năng bảng thanh ghi lỗi này chưa được xác nhận tương thích với probe. Live Watch, SWO/RTT và RTOS proxy chưa được MAGIC hỗ trợ.

Gateway debug trên máy chỉ lắng nghe localhost; kết nối từ máy tới ESP32 dùng Wi-Fi LAN. Luồng launch/flash có quản lý hiện dành cho STM32F103 medium density; demo này dùng F103C8 64 KiB.

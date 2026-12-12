# STM32F103C8 — project CMake nghiệm thu MAGIC

Project được tạo bằng CLI chính thức `cube ide-project-create` (ide-project-creator
1.2.0, pack STMicroelectronics.stm32f1xx_dfp 1.2.0). Khung CMake, startup, linker và
metadata `.settings/ide.store.json` do ST sinh; giữ nguyên thông báo bản quyền của ST.
`Src/main.c` dùng ứng dụng PC13 500 ms của repo, thêm `SystemInit` cho startup của ST.

Đây là firmware chạy trên **STM32F103C8T6 64 KiB flash / 20 KiB SRAM**, không phải ESP32.
Debug và Release có ELF khác nhau, Release tối ưu nhưng giữ symbol `-g3` để kiểm tra.
Build không tự nạp target.

Preset khai báo ARM toolchain rõ ràng cho CMake Tools. Workspace tắt
`cmake.buildBeforeRun` vì cấu hình Cortex đã có task build riêng; tránh gọi build
thêm khi giải biến ELF. Cấu hình dùng `${command:cmake.getLaunchTargetPath}` để
lấy artifact của preset hiện tại, không kích hoạt build. `cmake.launchTargetPath`
của CMake Tools 1.26.0 giữ cache ngắn theo tên target; đổi preset nhanh có thể trả
đường dẫn preset trước trong khoảng cache đó.

```powershell
cd D:\esp32_debug\05_stm32\stm32f103_magic_cmake
cmake --preset Debug
cmake --build --preset Debug
cmake --preset Release
cmake --build --preset Release
```

Cần CMake, Ninja và ARM GNU toolchain trên PATH (CubeCLT hoặc bundle ST phù hợp).
Artifact nằm trong `build/Debug` và `build/Release`, được Git ignore.

Mở `stm32f103-magic.code-workspace`, chọn configure/build preset và target
`stm32f103_magic_cmake`. Hai cấu hình có dây chuẩn được cung cấp trong workspace;
chúng cần probe ST-LINK/OpenOCD tương ứng nếu chạy trực tiếp.

Để dùng ESP32 Wi-Fi, cấu hình endpoint trong MAGIC, chọn **Use MAGIC Wi-Fi Probe
in Project**, chọn một cấu hình chuẩn rồi bấm F5 trên profile MAGIC được thêm vào
`.vscode/launch.json`. Cấu hình gốc vẫn giữ nguyên. Luồng Cortex dùng CMake Tools
để lấy ELF/build, luồng ST dùng các command project/build/toolchain của chính bộ ST.
Các file `.vscode` do người dùng/extension tạo không cần commit.

F5 launch **ghi chương trình lên STM32**; dùng attach khi chỉ muốn quan sát firmware
đã có. Xem giới hạn và hướng dẫn backup/restore trong
[extension README](../../04_extension_for_vscode/README.md).

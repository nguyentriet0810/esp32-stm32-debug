# Project STM32

Thư mục này chứa firmware STM32 và các project dùng kiểm thử probe Wi-Fi cùng
extension VS Code. `01_source` dành cho firmware ESP32 của probe.

- [stm32f103_magic_cmake](stm32f103_magic_cmake/README.md): project STM32F103C8T6
  do công cụ ST sinh, dùng CMake/Ninja, có preset Debug/Release và cấu hình chuẩn
  cho Cortex-Debug, STM32CubeIDE for VS Code.
- [stm32f103_pc13_blink](stm32f103_pc13_blink/README.md): ví dụ bare-metal PC13
  dùng cho kiểm thử ban đầu; đã chuyển từ `01_source/examples` sang đây.

Mỗi project giữ source, linker, startup và workspace riêng; thư mục build được ignore.

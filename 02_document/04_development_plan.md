# Kế hoạch sau MAGIC 0.9.0

Mốc đối chiếu là [kết quả đã đo](09_integration_validation.md). Hai danh sách công việc
chi tiết nằm ở [firmware](../01_source/ROADMAP.md) và [extension](../04_extension_for_vscode/docs/ROADMAP.md).
Tài liệu này tập trung vào các bài cần phối hợp giữa probe, PC và board đích.

## Công việc kế tiếp

| Ưu tiên | Phép thử | Điều kiện hoàn thành |
|---|---|---|
| P0 | Điều tra timeout TCP 2024 từng gặp trên F411 | Ghi ID, IP, thời điểm, trạng thái GDB và `diag` trước/sau. Nếu chưa tái hiện, ghi số lượt và điều kiện thử |
| P0 | Ngắt kết nối khi nạp trên board thử có bản gốc | Tìm lại được backup, chặn UID sai, báo rõ trạng thái và kiểm tra được dữ liệu sau phục hồi |
| P1 | Hồi quy trên F103, F401, F411 và H503 | Ghi riêng từng board với cặp 0.9.0, đối chiếu ảnh gốc sau thử |
| P1 | F5 thật trên Cortex-Debug và ST | Mỗi adapter qua Debug/Release, chọn đúng ELF, một lần build/nạp, breakpoint, Step, Watch, Restart, Stop và Attach giữ nguyên Flash |
| P1 | Router đổi IP thật, AP dự phòng, mạng chặn broadcast | Xác nhận probe theo ID, từ chối thiết bị khác ở IP cũ, ghi cách xử lý khi UDP bị chặn |
| P1 | OLED, encoder và microSD khi debug | Kiểm tra lưu mức sáng qua reset, thao tác menu, mất/tháo thẻ, lỗi I/O, độ trễ và watchdog |
| P2 | Mở rộng STM32 theo cơ chế bộ nhớ | Kiểm tra F1 XL, F4 hai bank, WBA/WL3, biên sector, alias RAM, sleep và quyền truy cập trên board đại diện |
| P3 | Đo phiên liên tục hai giờ | Lưu số mẫu, khoảng trễ, số lần nối lại, heap tối thiểu, lỗi, timing SWD và cấu hình đo |
| P4 | Các hướng mở rộng | Chốt nhu cầu SD độc lập, OTA, mDNS, trace, USB, MCUViewer và remote trước khi xếp lịch |

## Trình tự một lượt nghiệm thu

1. Ghi board, phiên bản, hash firmware/ELF/VSIX, IDE, adapter, SWD clock và trạng thái nRST.
2. Chạy [hồi quy trên PC](../01_source/docs/REGRESSION.md) và kiểm thử extension.
3. Thử kết nối, inspect, attach và đọc RAM. Đối chiếu UID và lưu ảnh gốc trước bài có ghi Flash.
4. Chạy từng kịch bản độc lập. Với lỗi gián đoạn, lưu log trước khi thử lại.
5. Đối chiếu kết quả, lưu bằng chứng theo phiên bản và cập nhật
   [bảng nghiệm thu](09_integration_validation.md). Phân biệt ca giả lập, ca dùng
   module từ VSIX và ca thao tác trực tiếp trong IDE.

[UI và pin](05_hardware_and_local_ui.md) · [Ma trận SD](11_sd_storage.md) ·
[Thao tác VS Code](12_vscode_debug.md) · [Kế hoạch trước 0.9.0](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4/02_document/04_development_plan.md)

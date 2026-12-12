# Từ VS Code đến STM32 qua MAGIC 0.9.0

Một task trên ESP32 sở hữu SWD. GDB và Live Watch nhận dữ liệu qua hai kết nối
TCP riêng rồi chuyển yêu cầu cho cùng task này. Discovery chạy qua UDP để client
tìm đúng probe ngay cả khi GDB đang bận.

## Sơ đồ kết nối

```mermaid
flowchart LR
    IDE["Cortex-Debug hoặc ST"] --> GDB["ARM GDB"]
    GDB --> GW["Gateway localhost"]
    GW -->|TCP 2022| RSP["GDB listener"]
    PC["MAGIC"] -->|UDP 2023| ID["Discovery"]
    PC -->|TCP 2024| LW["Live Watch"]
    RSP --> OWNER["Task sở hữu SWD"]
    LW -->|Yêu cầu đọc RAM| OWNER
    OWNER --> BMD["Black Magic Debug và MEM-AP"]
    BMD -->|SWD| TARGET["STM32"]
```

Gateway chạy trên PC. Địa chỉ localhost mà GDB nhận khác với IP của ESP32.
Khi kết nối GDB trực tiếp, client dùng IP của probe và bỏ qua gateway.

## 1. Khởi động và cấu hình mạng

[app_main](../01_source/main/main.c) kiểm tra board, khởi tạo NVS, mạng rồi GDB.
Nếu NVS hết trang trống hoặc có phiên bản không tương thích, firmware xóa rồi tạo lại
phân vùng NVS mặc định. Profile Wi-Fi và mức sáng đã lưu có thể mất trong trường hợp này.

Firmware khởi động Live Watch, Discovery và web cấu hình lần lượt. Nếu dịch vụ
nào khởi động lỗi, firmware ghi cảnh báo và tiếp tục. Tiếp theo là UI cục bộ,
microSD và console. Thiếu thẻ SD không chặn GDB.

[probe_network](../01_source/components/probe_network/) quản lý AP/STA và NVS.
[probe_wifi_setup](../01_source/components/probe_wifi_setup/) cung cấp web cấu hình,
quét Wi-Fi và ping gateway. Dùng `status` xem IP, `net` xem trạng thái web và
`diag` xem hoạt động GDB/Live Watch.

## 2. Tìm probe và mở phiên

1. [Discovery trên PC](../04_extension_for_vscode/src/probe/discovery.js) gửi yêu cầu UDP.
   [Responder](../01_source/components/probe_discovery/) trả thông tin probe và dịch vụ.
2. Khi đã lưu ID, [transport](../04_extension_for_vscode/src/probe/transport.js) kiểm tra lại
   ID trước kết nối TCP mới. Nếu IP đổi, client tìm lại địa chỉ theo ID. Chế độ
   nhập IP thủ công không có bước xác nhận này. Dùng trên LAN tin cậy.
3. [Controller](../04_extension_for_vscode/src/controller.js) nhận cấu hình debug đã chọn.
   [Gateway](../04_extension_for_vscode/src/probe/gateway.js) mở cổng cục bộ cho ARM GDB.
   Khóa trên PC giúp tránh tranh chấp giữa các phiên MAGIC.
4. [probe_debug.c](../01_source/components/probe_debug/probe_debug.c) nhận socket
   trên core 0 rồi bàn giao cho task core 1. Chỉ một client GDB sở hữu phiên.
   Các callback I/O chuyển gói RSP đến backend. [SWD port](../01_source/components/probe_debug/port/probe_swd.c)
   thực hiện giao dịch trên GPIO4/5.

## 3. Nhận dạng và nạp

**ID probe** xác định ESP32 trên LAN. **UID target** xác định STM32 đang nối
với probe. Đổi board có thể làm UID thay đổi dù IP và ID probe giữ nguyên.

[Client RSP](../04_extension_for_vscode/src/probe/rsp.js) lấy memory map và
`monitor magic_info identity-v1`. [Firmware](../01_source/components/probe_debug/port/probe_magic_info.c)
mô tả UID, dung lượng và cách kiểm tra nhận diện. Extension đối chiếu các thông tin
đó với ELF và layout Flash. Scan thành công chưa đủ để kết luận có thể ghi Flash.

| Thao tác | Trình tự |
|---|---|
| Attach without flashing | Dùng ELF đã có để đọc symbol, không build hoặc nạp |
| Launch có nạp | Build theo project, kiểm tra ELF, sao lưu toàn Flash, nạp ảnh cố định, compare-sections, đọc đối chiếu các section, reset-halt và bàn giao debugger |
| Restore | Đọc manifest, kiểm checksum, UID nếu có và geometry của chip đang nối, tạo bản dự phòng rồi phục hồi và đọc lại |

[Workflow](../04_extension_for_vscode/src/probe/workflows.js) điều phối thao tác.
[Backup](../04_extension_for_vscode/src/core/backup.js) hỗ trợ UID64/UID96 và manifest v2.
Với target generic thiếu UID, hai chip cùng loại có thể trùng CPUID và geometry.
Giữ ảnh và manifest cùng nhau. Khi mất kết nối giữa lúc ghi, xem Output và kiểm tra
lại chip trước lượt mới. Không mặc định rằng thao tác trước đã hoàn thành.

## 4. Live Watch và phân quyền SWD

- [Live Watch](../01_source/components/probe_live_watch/) nhận yêu cầu NDJSON trên TCP 2024.
  Task mạng chuyển bản sao batch đọc RAM cho task sở hữu SWD.
- Khi GDB đang giữ target, firmware dùng AP và RAM map của target đó.
  Khi đã detach, đường ADIv5 single-drop có thể dùng lại thông tin đã sao chép
  sau khi kiểm tra lại CPUID, device ID và UID.
- [MEM-AP](../01_source/components/probe_debug/port/probe_mem_ap.c) kiểm tra vùng hợp lệ.
  Một lượt có thể đi qua các vùng RAM liền nhau. Khoảng trống hoặc vượt biên bị từ chối.
  Khi SWD bận, client có thể nhận `SWD_BUSY` thay vì một mẫu.
- [Client](../04_extension_for_vscode/src/probe/live-watch.js) chuyển kết quả tới
  Live Watch, Plotter và Dashboard. Việc nối lại Live Watch không tiếp tục một lệnh nạp bị ngắt.

## 5. Khi có lỗi

| Dấu hiệu | Kiểm tra đầu tiên |
|---|---|
| GDB được nhưng không thấy probe khi quét | UDP 2023, cấu hình router, IP và ID probe |
| TCP 2022 bận | Phiên IDE, công cụ GDB trực tiếp hoặc thao tác khác đang giữ kết nối |
| Scan được nhưng không nạp được | Driver, UID, signature, Flash map, offset và ELF |
| Watch lỗi sau đổi board | Inspect lại khi target dừng, đối chiếu UID và địa chỉ RAM |
| Phiên bị ngắt | Đọc `diag`, log MAGIC và trạng thái target trước khi thử lại |

[Đọc mã firmware](../01_source/docs/DOC_MA_FIRMWARE.md) ·
[Giới hạn RAM](../01_source/docs/LIVE_WATCH_MEMORY.md) ·
[Kiến trúc extension](../04_extension_for_vscode/docs/ARCHITECTURE.md) ·
[ICD](../04_extension_for_vscode/docs/FIRMWARE_ICD.md) ·
[UI](05_hardware_and_local_ui.md) · [SD](11_sd_storage.md)

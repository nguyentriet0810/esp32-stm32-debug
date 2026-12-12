# Đọc mã firmware MAGIC Probe trên ESP32-S3

Để hiểu firmware LAN 0.9.0, hãy bắt đầu với câu hỏi **khi VS Code muốn đọc một biến trên
STM32 thì task nào thực sự điều khiển chân SWD?** Cả GDB và Live Watch đều đi qua
`debug_owner()` trên lõi 1 của ESP32-S3. Các task mạng trên lõi 0 nhận yêu cầu và chuyển
việc cho task này. Hai lõi ở đây thuộc ESP32-S3, độc lập với số lõi của STM32 đang được debug.

Trong VS Code, mở file bằng liên kết bên dưới rồi nhấn `Ctrl+Shift+O` và nhập tên hàm.
Đọc khai báo trong header để biết điều kiện gọi, quyền sở hữu bộ nhớ và ý nghĩa kết quả.
Đọc phần thân trong file C để hiểu thứ tự xử lý và các nhánh lỗi.

## 1. Từ lúc cấp nguồn đến khi VS Code tìm thấy probe

1. [main.c](../main/main.c) · `app_main()` kiểm tra board, mở NVS rồi khởi động các dịch vụ.
   Hai lỗi NVS đặc biệt dẫn đến xóa phân vùng NVS mặc định và khởi tạo lại. Cấu hình Wi-Fi
   và độ sáng đã lưu có thể mất. Lỗi Live Watch, discovery, web hoặc thẻ SD được ghi log
   và quá trình khởi động tiếp tục.
2. [probe_board.c](../components/probe_board/probe_board.c) · `probe_board_check()` kiểm tra
   ESP32-S3 hai lõi, Flash 16 MiB, PSRAM 8 MiB và các GPIO trùng hoặc thuộc nhóm dành riêng.
   Các chân và cổng mặc định nằm trong [Kconfig](../components/probe_board/Kconfig).
3. [probe_network.c](../components/probe_network/probe_network.c) · `probe_network_start()`
   mở Wi-Fi ở chế độ AP+STA. Điểm truy cập AP cho phép cấu hình tại chỗ. STA kết nối
   router theo cấu hình đã lưu. Chỉ khi nhận `IP_EVENT_STA_GOT_IP` thì `network_event()`
   mới công bố địa chỉ IP của STA. Khởi động Wi-Fi thành công vẫn có thể đang chờ DHCP.
4. [probe_discovery.c](../components/probe_discovery/probe_discovery.c) · `discovery_owner()`
   nhận gói UDP, lấy trạng thái và trả lời bên gửi. Phần [mã hóa gói tin](../components/probe_discovery/probe_discovery_protocol.c)
   dùng MAC gốc của ESP32 để tạo ID. Đổi địa chỉ IP hoặc thay STM32 vẫn giữ ID probe.

| Cổng mặc định | Công việc | Nơi bắt đầu đọc |
| --- | --- | --- |
| UDP 2023 | Tìm probe bằng `MAGIC_DISCOVER_V1`, xem trạng thái bận và cổng dịch vụ | `discovery_owner()` |
| TCP 2022 | Một phiên GDB, gồm nhận diện, nạp và debug | `debug_listener()` |
| TCP 2024 | Một client Live Watch, nhận JSON theo dòng | `live_accept()` |

UDP 2023 không giữ một phiên. Cờ `busy` trong phản hồi là trạng thái tại thời điểm trả lời.
Quyền dùng phiên GDB được kiểm tra lại khi nhận kết nối TCP.

## 2. Từ socket GDB đến hai chân SWD

Mở [probe_debug.c](../components/probe_debug/probe_debug.c) và lần theo các hàm sau.

| Hàm | Điều cần quan sát |
| --- | --- |
| `probe_debug_start()` | Tạo hàng đợi và chờ kết quả khởi tạo GPIO từ lõi 1 trước khi mở task nhận kết nối. |
| `debug_listener()` | Giành cờ `debug_busy` rồi đưa socket vào `command_queue`. Nếu giao việc thất bại, đóng socket và trả cờ. |
| `debug_owner()` | Giá trị socket từ 0 trở lên là một phiên GDB. `-1` yêu cầu đổi xung, `-2` đánh thức task để xem có lệnh đọc đang chờ hay không. |
| `debug_poll()` | Khi chip chạy, kiểm tra trạng thái và yêu cầu ngắt. Khi chờ gói GDB, cho phép xử lý Live Watch ở những thời điểm an toàn. |
| `gdb_main()` | Chuyển gói RSP, tức giao thức điều khiển từ xa của GDB, sang Black Magic Debug (BMD) để thực hiện lệnh. |

Khi client ngắt kết nối, xem đoạn gọi `probe_mem_ap_release_scan()` trong `debug_owner()`.
Danh sách target còn cần cho bước dọn trạng thái debug của F1/F4. Sau đó owner giải phóng
danh sách, nhả hai chân SWD, bỏ trạng thái bus cũ và trả quyền nhận phiên kế tiếp.

Đến tầng phần cứng, mở [probe_swd.c](../components/probe_debug/port/probe_swd.c).
`probe_port_init()` đo tốc độ vòng lặp khi hai chân đã nhả.
`swdptap_init()` gắn các hàm đọc và ghi bit vào bảng gọi của BMD.
`swd_turnaround()` dành một chu kỳ đổi bên điều khiển SWDIO để hai đầu tránh cùng lái dây.
`swd_wait()` dùng bộ đếm chu kỳ CPU để điều chỉnh từng nửa chu kỳ SWCLK.

Cấu hình hiện tại dùng GPIO4 cho SWDIO, GPIO5 cho SWCLK và xung mặc định 400 kHz.
GPIO7 được cấu hình cho nRST. Nếu không nối dây này, giá trị mà
[probe_platform.c](../components/probe_debug/port/probe_platform.c) trả về chỉ phản ánh
yêu cầu reset gần nhất. Firmware không đo được mức reset thật ở STM32.

## 3. Vì sao đã biết tên chip mà vẫn có thể chưa nạp được?

Theo lệnh `monitor magic_info identity-v1` trong [probe_monitor.c](../components/probe_debug/port/probe_monitor.c).
Hàm `monitor_snapshot()` yêu cầu đã attach, chip đã dừng và driver đang ở ngoài chế độ nạp.

- `probe_magic_profile()` trong [probe_magic_info.c](../components/probe_debug/port/probe_magic_info.c)
  dùng tên driver và mã thiết bị để chọn địa chỉ thanh ghi. Ví dụ, nếu chỉ so phần đầu
  tên `STM32WB` thì rất dễ lấy nhầm thông tin của WB0 hoặc WBA.
- `monitor_identity()` đọc CPUID, mã thiết bị, dung lượng và UID. UID thuộc về MCU đích.
  Mỗi profile quy định đọc hai hoặc ba word 32 bit. Khi xuất chuỗi hex, firmware giữ thứ tự
  các word và đảo thứ tự byte bên trong từng word theo cách biểu diễn little-endian.
- `monitor_map()` sao chép danh sách vùng RAM và Flash do driver BMD khai báo.
  `probe_magic_map()` kiểm tra vùng chồng lấn, đơn vị xóa và phạm vi Flash liên tục
  tính từ địa chỉ gốc. Một vùng ánh xạ khác của cùng Flash không được cộng lần nữa.

Ví dụ minh họa cho chip STM32 có driver khai báo 1.024 KiB, thanh ghi nhà máy báo 512 KiB.
Nếu các điều kiện khác hợp lệ, `flash_map_kib` là 1024, `flash_signature_kib` là 512 và
`flash_usable_kib` là 512. Nếu driver chỉ khai báo 256 KiB thì kiểm tra bản đồ thất bại.
Khi gặp `can_flash=false`, xem thêm `error`, `uid_status` và `map_valid` để phân biệt nguyên nhân.
Đây là thông tin cho quy trình nạp của extension. Các hàm kiểm tra tại driver vẫn có vai trò riêng.

Muốn xem ví dụ driver cụ thể, đọc [WBA](../components/probe_bmd/targets/probe_stm32wba.c)
từ `stm32wba_probe()` đến `wba_page_access()`. Theo dõi cách một trang logic đổi sang
bank vật lý khi bật hoán đổi bank và cách driver kiểm tra vùng chống ghi trước khi xóa.
Ở [WL3](../components/probe_bmd/targets/probe_stm32wl3.c), hãy để ý phép chia cho 4 khi
đổi khoảng cách tính bằng byte sang chỉ số word của bộ điều khiển Flash.
Các file [CMake tích hợp BMD](../components/probe_bmd/CMakeLists.txt) tạo bản nguồn trong
thư mục build để gắn driver vào bộ nhận diện mà vẫn giữ nguyên mã upstream.

## 4. Lần theo một lần đọc Live Watch

Giả sử cần đọc bốn byte tại `0x20000000` trên một chip có RAM tại đó.
Client gửi dòng JSON dưới đây, kết thúc bằng ký tự xuống dòng. Địa chỉ trên dây là số thập phân.

```json
{"op":"read","items":[{"addr":536870912,"len":4}]}
```

1. [probe_live_watch.c](../components/probe_live_watch/probe_live_watch.c) · `live_client()`
   ghép dữ liệu TCP đến khi đủ một dòng. Một lần gọi `recv()` có thể trả về nửa dòng hoặc
   nhiều dòng. Lệnh `ping` được trả lời ngay tại tầng mạng.
2. [probe_live_protocol.c](../components/probe_live_watch/probe_live_protocol.c) ·
   `probe_live_parse()` kiểm tra JSON và xếp các vùng vào [bộ đệm của yêu cầu](../components/probe_debug/include/probe_memory.h).
   `address` là địa chỉ trên STM32, `offset` là vị trí trong mảng dữ liệu của ESP32.
   Một lần đọc tối đa 32 vùng, 256 byte mỗi vùng và tổng cộng 1.024 byte.
3. [probe_debug.c](../components/probe_debug/probe_debug.c) · `debug_live_submit()` sao chép
   yêu cầu. Nếu sau khoảng 10 ms vẫn ở `LIVE_PENDING`, task gửi có thể hủy việc.
   Khi owner đã chuyển sang `LIVE_RUNNING`, task gửi phải chờ kết quả trước khi dùng lại bộ đệm.
4. [probe_mem_ap.c](../components/probe_debug/port/probe_mem_ap.c) · `memory_select()`
   chọn cổng truy cập bộ nhớ (MEM-AP) của target hiện tại. Khi không có phiên GDB, firmware
   có thể tự mở đường ADIv5. Trước lần kiểm tra chip đầu tiên, đường dự phòng chỉ nhận F1/F4.
   Sau khi đã kiểm tra, firmware dùng thông tin AP và bản đồ RAM đã sao chép. Với lượt đọc
   bộ nhớ hệ thống độc lập, `memory_verify_context()` đối chiếu lại danh tính để tránh dùng
   bản đồ của chip vừa tháo.
5. `memory_range_allowed()` kiểm tra phạm vi. `memory_read_item()` đọc từng đoạn tối đa
   32 byte, dùng chung hạn 500 ms cho vòng đọc các vùng. Nếu một vùng đọc không đủ,
   `probe_live_encode()` giữ đúng vị trí đó bằng `null` trong phản hồi thành công của cả nhóm.

Ví dụ nếu dữ liệu theo thứ tự địa chỉ là `78 56 34 12` thì chuỗi trả về là `"78563412"`.
Đọc cùng bốn byte dưới dạng số nguyên 32 bit little-endian sẽ được `0x12345678`.
Đừng nhầm cách mã hóa byte thô của Live Watch với cách in UID theo word ở phần trên.

## 5. Tra nhanh các chức năng còn lại

| Muốn tìm hiểu | Bắt đầu từ đâu |
| --- | --- |
| Xem probe đang làm gì | [Console](../components/probe_console/probe_console.c) xử lý `status`, `diag`, `target`. Hai lệnh đầu đọc bản sao [trạng thái](../components/probe_state/probe_state.c) và [bộ đếm](../components/probe_diagnostics/probe_diagnostics.c). |
| Vì sao `target` báo OTHER | [Mô hình chẩn đoán](../components/probe_debug/port/probe_target_model.c) chỉ phân loại F1/F4. Dùng đường `magic_info` để xem các họ khác. |
| Vì sao Live Watch báo bận | Xem `read_busy` và `read_sleep` trong bộ đếm. Cả hai có thể trả `SWD_BUSY` trên mạng. Với chip đang ngủ, đọc thêm trường `error`. |
| Cấu hình Wi-Fi từ điện thoại | [Trang web](../components/probe_wifi_setup/wifi_portal.html) gửi biểu mẫu qua [bộ giải mã](../components/probe_wifi_setup/probe_wifi_form.c). [Task cấu hình](../components/probe_wifi_setup/probe_wifi_setup.c) nhận bản sao và thực hiện sau. |
| Xoay núm, nhấn, giữ | [Lấy mẫu](../components/probe_encoder/probe_encoder.c) → [giải mã một nấc](../components/probe_encoder/probe_encoder_decode.c) → [task UI](../components/probe_local_ui/probe_local_ui.c) → [mô hình menu](../components/probe_local_ui/probe_ui_settings.c). |
| Đổi độ sáng OLED | [Trình điều khiển SH1106](../components/probe_oled/probe_oled.c) áp dụng mức xem trước. [Lớp NVS](../components/probe_local_ui/probe_ui_preferences.c) chỉ lưu mức đã chọn. Các lựa chọn Flash/Target/Link trong menu hiện chỉ thể hiện cấu hình trong RAM. |
| Thẻ SD được nhận nhưng chưa đọc được | [probe_sd.c](../components/probe_sd/probe_sd.c) tách trạng thái có thẻ khỏi trạng thái đã mount FAT. Đọc `sd_mount_locked()` và `sd_cleanup_locked()` theo thứ tự ngược nhau. |

Để phân biệt tính năng đã viết với phần đã xác nhận trên phần cứng, xem
[bảng hỗ trợ STM32](STM32_SUPPORT.md), [biên bản C562](C5_0_9_0_ACCEPTANCE.md)
và [quy trình kiểm thử](REGRESSION.md).

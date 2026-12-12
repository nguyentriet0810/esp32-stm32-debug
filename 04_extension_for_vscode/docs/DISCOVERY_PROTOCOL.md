# Đặc tả giao thức MAGIC LAN Discovery (v1)

Áp dụng cho VSIX 0.9.0 và firmware tham chiếu 0.8.5 trên LAN IPv4. Xem [bàn giao](PROBE_HANDOFF_0_9_0.md) và [nghiệm thu](PROBE_ACCEPTANCE_0_9_0.md).

## 1. Mục tiêu

* Không cần nhập tay IP mỗi khi router DHCP cấp lại địa chỉ cho ESP32.
* Hiển thị danh sách nhiều probe trong mạng LAN kèm độ mạnh Wi-Fi (`rssi`) và trạng thái bận (`busy`).
* Định danh mỗi probe bằng `probeId` bất biến (từ MAC eFuse) để tìm lại đúng probe. Firmware tiếp tục phân xử quyền GDB.

## 2. Cơ chế UDP Discovery (chính — 0 dependency trên Node.js)

* **Cổng lắng nghe trên ESP32**: UDP `2023` (có thể cấu hình nếu cần, mặc định `2023`).
* **Gói truy vấn (Extension → unicast tới IP đã biết hoặc LAN broadcast `255.255.255.255` + subnet broadcast trên từng card mạng IPv4)**:
  * Payload UTF-8 thuần, không có ký tự điều khiển: `MAGIC_DISCOVER_V1` (17 bytes).
* **Gói phản hồi (ESP32 → Unicast về IP:port nguồn của Extension)**:
  * Payload JSON UTF-8, kích thước tối đa **512 bytes**:

```json
{
    "proto": 1,
    "id": "magic-001122334455",
    "name": "MAGIC Probe 001122334455",
    "port": 2022,
    "fw": "0.8.5",
    "mode": "sta",
    "busy": false,
    "rssi": -54,
    "caps": ["swd", "connect-rst", "memory-map", "magic-info", "live-watch"],
    "liveWatchPort": 2024
}
```

### Quy ước các trường phản hồi

| Trường | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `proto` | integer | Có | Phiên bản giao thức discovery; hiện tại là `1` |
| `id` | string | Có | Firmware dùng `magic-` nối 12 hex thường từ MAC eFuse. Client nhận `^[a-zA-Z0-9][a-zA-Z0-9-]{2,31}$` và chuyển chữ thường |
| `name` | string | Có | Tên hiển thị ngắn (tối đa 48 ký tự in được, không ký tự điều khiển) |
| `port` | integer | Có | Cổng TCP GDB server trên probe (`1..65535`, mặc định `2022`) |
| `fw` | string | Tùy chọn | Phiên bản firmware probe (tối đa 32 ký tự) |
| `mode` | string | Tùy chọn | `"ap"`, `"sta"`, hoặc `"apsta"` |
| `busy` | boolean | Có | `true` khi quyền GDB đã được giữ, kể cả thời gian chuyển trạng thái |
| `rssi` | integer | Tùy chọn | Cường độ tín hiệu Wi-Fi (số nguyên `-120..0` dBm, bỏ qua nếu không có phép đo) |
| `caps` | `string[]` | Tùy chọn | Tối đa 16 mục, mỗi mục khớp `^[a-zA-Z0-9][a-zA-Z0-9-]{0,31}$`. Khả năng probe công bố (`"swd"`, `"connect-rst"`, `"memory-map"`, `"magic-info"`, `"live-watch"`) — xem [FIRMWARE_ICD.md](FIRMWARE_ICD.md) |
| `liveWatchPort` | integer | Tùy chọn | Cổng TCP của kênh Live Watch MEM-AP (`1..65535`, mặc định `2024`) |

### Quy tắc an toàn phía Extension

1. **Không tin trường IP trong JSON**: Địa chỉ kết nối luôn lấy từ `rinfo.address` của gói UDP thực nhận.
2. **Bỏ qua gói không hợp lệ**: Mọi gói > 512 bytes, sai `proto`, thiếu trường bắt buộc hoặc chứa ký tự điều khiển đều bị bỏ qua an toàn.
3. **Tự định vị lại khi DHCP đổi**. Từ 0.9.0, nếu có `magicProbe.probeId`, extension hỏi unicast tại địa chỉ đã biết trước mỗi kết nối TCP. Khi chưa xác nhận đúng ID sau 250 ms, extension quét broadcast trong 600 ms. Thiếu ID khớp sẽ dừng, kể cả khi IP cũ còn mở TCP.
4. **Tách kênh**. GDB dùng `port`, Live Watch dùng `liveWatchPort`. Cờ `busy` mô tả phiên GDB. Kênh Live Watch vẫn có thể hoạt động khi GDB chiếm probe, trừ các thời điểm firmware báo `SWD_BUSY`.
5. **Phạm vi**. Discovery không xác thực mật mã. Dùng trên LAN tin cậy. Nhập IP thủ công bỏ ràng buộc ID.

## 3. Thời gian chờ và tương thích 0.9.0

- Truy vấn từ cổng UDP tạm của máy tính. Trả về đúng địa chỉ và cổng nguồn. Dùng IP nguồn mà client có thể mở cả hai kênh TCP. Không thêm LF hoặc NUL vào request.
- Trong mỗi lượt tìm, client gửi lại một lần sau khoảng 1/3 thời gian chờ, tối đa 200 ms, nếu chưa thấy ID. Cache IP 5 phút chỉ giúp chọn nơi hỏi unicast đầu tiên.
- Nếu `busy=true` khi mở GDB, client đợi 210 ms rồi hỏi unicast lại trong 600 ms. Nếu vẫn bận hoặc không xác minh được ID, không mở TCP. Probe phải tiếp tục trả UDP khi đang phục vụ GDB.
- Khi danh sách `caps` có phần tử và thiếu `live-watch`, client có ID sẽ từ chối kênh Live Watch. Khi dịch vụ sẵn sàng, công bố cả cap và cổng. Thiếu `liveWatchPort` thì client dùng cổng live đã cấu hình, mặc định 2024. Không dùng `port` GDB để thay thế.
- `identity-metadata` được thương lượng trong `probe.caps` của `monitor magic_info` sau khi attach. Không yêu cầu cap này trong UDP. mDNS tùy chọn không thay thế xác minh UDP theo ID.

## 4. Cơ chế mDNS bổ trợ (tùy chọn trên ESP32)

* Service type: `_magic-probe._tcp.local`
* Hostname: `<id>.local` (ví dụ `magic-a1b2c3.local`)
* TXT records: `proto=1`, `id=magic-a1b2c3`, `fw=0.8.5`, `mode=sta`, `busy=0`
* Lưu ý: Extension vẫn hỗ trợ nhập tay IPv4/hostname làm fallback khi mạng doanh nghiệp chặn cả UDP broadcast và mDNS.

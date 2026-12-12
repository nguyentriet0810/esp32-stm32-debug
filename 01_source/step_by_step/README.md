# Tự viết firmware MAGIC Probe từng bước

Mở [bài 01](01_project.md) và bắt đầu bằng một project trống. Mục tiêu đầu tiên chỉ là
**tự build được file `probe_lab.bin`**. Đến bài 12, bạn sẽ tự thêm một tính năng báo
trạng thái GDB cho ứng dụng ESP32-S3 và viết kiểm thử cho chính tính năng đó.

Giáo trình dùng mã nguồn MAGIC Probe LAN 0.9.0 trong thư mục này. Bạn sẽ tự viết các phần
nhỏ để hiểu cơ chế, rồi ghép chúng với các component hiện có. Phần SWD, GDB và Flash
dùng bản mô phỏng để học trước khi liên kết driver thật. Không cần chip STM32 để làm bài.

## Lộ trình

| Bài | Bạn sẽ tự làm gì? | Kiểm tra bằng |
| --- | --- | --- |
| [01 · Project trống](01_project.md) | Viết hai file CMake và `app_main` | Build ESP32-S3 |
| [02 · GPIO](02_board.md) | Tách header, file C và viết test bắt lỗi trùng chân | PC + build ESP |
| [03 · FreeRTOS](03_queue.md) | Tạo task lõi 1, truyền lệnh đổi xung bằng queue | Build ESP |
| [04 · Wi-Fi](04_wifi.md) | Khởi tạo AP, lần theo STA và DHCP | Build ESP |
| [05 · UDP 2023](05_udp.md) | Nhận một datagram và trả lời đúng người gửi | Build ESP + test giao thức |
| [06 · GDB trên TCP 2022](06_rsp.md) | Ghép gói RSP từ từng byte và phát hiện sai checksum | PC |
| [07 · SWD](07_swd.md) | Dịch bit, tính parity, đọc timing SWCLK | PC |
| [08 · UID và Memory Map](08_identity.md) | Ghép word, thử sai dung lượng Flash | PC + mã thật |
| [09 · Live Watch trên TCP 2024](09_live.md) | Thay STM32 bằng một mảng RAM và trả JSON | PC + mã thật |
| [10 · Encoder và OLED](10_ui.md) | Quay núm mô phỏng, xem trước và hủy thay đổi | PC + mã thật |
| [11 · Ghép firmware](11_integration.md) | Khởi động dịch vụ thật trong ứng dụng của bạn | Build ESP |
| [12 · Bài tự làm](12_final.md) | Viết test trước, thêm task báo trạng thái GDB | PC + build ESP |
| [13 · Flash hai bank](13_flash.md) | Đổi địa chỉ thành bank và trang, kiểm tra biên | PC |

## Bố trí chỗ học

Mọi lệnh PowerShell đều bắt đầu tại `D:\esp32_debug\01_source`. Bài 01 hướng dẫn
tạo các thư mục và biến cần thiết. Mỗi khi mở terminal mới, chạy lại
[khối nạp môi trường](01_project.md#bước-5-build-đúng-project). Nếu chưa có bộ công cụ
cục bộ, xem [hướng dẫn môi trường](../tooling/README.md).

```text
01_source/
  main/                       ứng dụng chính để đối chiếu
  components/                 các thư viện thật của probe
  step_by_step/
    README.md                 mục lục này
    01_project.md ...         từng bài học
    practice/                 bạn tạo ở bài 01, giữ mã tự viết ở đây
      main/                   mã chạy trên ESP32-S3
      *_test.c                mã chạy trên máy tính
  .cache/practice-build/      file biên dịch, có thể tạo lại
```

- **ESP32-S3** dùng ESP-IDF 6.1 đã có trong dự án. Lệnh `Build-MagicLesson` chỉ build
  project học tập. `.\tools\dev.ps1 build` dành cho firmware chính.
- **PC Windows** dùng GCC tại `C:\MinGW\bin\gcc.exe` như bộ test của dự án.
  Kiểm tra bằng `Test-Path $cc` sau khi nạp môi trường. Nếu cài GCC ở nơi khác,
  đổi biến `$cc`. Các ví dụ trên PC dùng C11 phù hợp với MinGW hiện có.
- **Không cần nạp lại probe**. Các lệnh build có thể in hướng dẫn flash của ESP-IDF ở cuối.
  Hãy dừng khi thấy build thành công. Bản học không thay thế bản 0.9.0 đã nghiệm thu.
- Các bài đầu ghi rõ khi nào thay cả file và khi nào chỉ chèn một đoạn.
  Với ví dụ C ngắn, phần chú thích được rút gọn. Khi chuyển mã vào dự án, dùng
  [quy chuẩn comment và API](../../02_document/06_coding_standard.md).

## Nếu chưa quen C

Dùng bảng này để đọc từng dòng trong bài thay vì cố nhớ mọi cú pháp cùng lúc.

| Cú pháp | Đọc bằng lời |
| --- | --- |
| `uint8_t`, `uint32_t` | Số nguyên không dấu dài 8 và 32 bit. |
| `size_t` | Kiểu thường dùng để đếm phần tử, số byte hoặc vị trí trong mảng. |
| `uint8_t data[4] = {0};` | Dành bốn byte, khởi tạo tất cả về 0. |
| `&job` | Địa chỉ của biến `job`. |
| `T *p`, `*p` | Khai báo con trỏ đến kiểu T, rồi truy cập giá trị mà nó trỏ đến. |
| `state.ip`, `p->ip` | Truy cập thành viên qua biến cấu trúc hoặc qua con trỏ. |
| `const uint8_t *p` | Hàm có thể đọc nhưng không sửa byte thông qua con trỏ này. |
| `static` trước tên hàm | Chỉ dùng hàm trong file C đang biên dịch. |
| `static` trước biến cục bộ | Biến giữ giá trị giữa các lần gọi hàm. |
| `assert(x)` | Trong bài kiểm thử, dừng tại đây nếu biểu thức x sai. |

Một cách học hiệu quả là đọc đề, tự dự đoán đầu ra, viết một phiên bản rồi cố ý đổi một
điều kiện để xem phép thử nào phát hiện lỗi. Nếu chỉ chạy lại file EXE cũ sau khi sửa C,
kết quả sẽ không thay đổi. Hãy biên dịch lại trước mỗi lần thử.

## Gỡ lỗi khi học

| Hiện tượng | Nơi cần nhìn đầu tiên |
| --- | --- |
| Không tìm thấy `Build-MagicLesson` | Chạy lại bước 5 của bài 01 trong terminal hiện tại. |
| `No such file or directory` | Kiểm tra thư mục hiện tại, tên file, đường dẫn `-I` hoặc dependency trong CMake. |
| `undefined reference` | Tên hàm đã được khai báo nhưng có thể thiếu file C trong `SRCS` hoặc lệnh GCC. |
| `Assertion failed` | Đọc biểu thức trong test và so với giá trị vừa tính bằng tay. |
| Cảnh báo nhãn `ota_1`, `ota_2` | Đối chiếu [partitions.csv](../partitions.csv). Dự án đặt nhãn từ 1, subtype OTA của SDK đếm từ 0. |
| Build xong nhưng không thấy log | Build tạo ảnh ứng dụng trên PC. Log của task chỉ xuất hiện khi chạy trên ESP32. |

Khi muốn lần theo luồng đầy đủ của phiên debug, mở [hướng dẫn đọc firmware](../docs/DOC_MA_FIRMWARE.md).
Để biết tính năng nào đã kiểm thử trên chip thật, xem [bảng hỗ trợ STM32](../docs/STM32_SUPPORT.md).

# Tự viết extension MAGIC Wi-Fi Probe từ con số 0

**[Bắt đầu ngay với bài 00 — Chạy dòng JavaScript đầu tiên](00_chuan_bi.md)**

Nếu chưa biết JavaScript, hôm nay bạn chỉ cần tạo một file và làm màn hình in ra tên mình. Chưa cần hiểu cả dự án. Các bài sau sẽ dùng lại từng kỹ năng đó để tự làm một lệnh VS Code đọc bộ đếm của probe giả.

Kết quả sau bài 10 trông đại khái như sau. Khi nhấn nút làm mới, bạn tự tìm probe qua UDP, mở kết nối TCP và cập nhật số cuối.

```text
EXPLORER
  MAGIC LAB                      ↻
    Ban A
    Live Watch: 22024
    Bộ đếm: 123
```

## Cách học

1. Mở từng bài trong VS Code, nhấn **Ctrl+Shift+V** để đọc ở chế độ xem trước. Cuối trang có liên kết đến bài trước, mục lục và bài sau.
2. Tự gõ từng khối ngắn. Với đoạn dài, đọc từng nhóm, dự đoán kết quả rồi chạy. Hãy thay một giá trị và thử lại trước khi học tiếp.
3. Chữ **tạo** nghĩa là thêm file, **thay toàn bộ** nghĩa là ghi nội dung mới vào file bài tập, **chèn** nghĩa là giữ nguyên các dòng khác. Các đoạn minh họa kết quả không phải lệnh. Khi chép code, bỏ hàng rào ba dấu nháy ngược của Markdown.
4. Dùng Windows và PowerShell như trên máy đang làm dự án. Thư mục `step_by_step` chỉ chứa tài liệu. Bạn tự tạo `D:\esp32_debug\magic-lab` để học. Bài 14 có bản sao tên `magic-practice`. Không cần sửa `04_extension_for_vscode/src` gốc.
5. Sau mỗi buổi ghi lại số bài cuối đã chạy được. Nếu chỉ có 15 phút, hãy dừng ở một kết quả kiểm tra nhỏ. Khi có lỗi, dùng [sổ tay gỡ lỗi](16_so_tay_go_loi.md) và làm lại bước gần nhất.

## Lộ trình và kết quả tự kiểm

| Xong | Bài | Bạn sẽ tự làm được |
|---|---|---|
| ☐ | [00 · Chuẩn bị](00_chuan_bi.md) | Tạo, lưu, chạy và sửa file JavaScript |
| ☐ | [01 · Biến và dữ liệu](01_javascript.md) | Liệt kê probe đang bận hoặc rảnh |
| ☐ | [02 · Hàm và module](02_ham_va_module.md) | Viết hàm kiểm tra cổng, dùng ở file khác |
| ☐ | [03 · Viết test](03_tu_kiem_thu.md) | Tạo lỗi, quan sát test phát hiện và tự sửa |
| ☐ | [04 · Bất đồng bộ](04_bat_dong_bo.md) | Hiểu callback, Promise, async/await và xử lý lỗi |
| ☐ | [05 · Extension đầu tiên](05_extension_dau_tien.md) | Đăng ký lệnh, chạy F5 và đặt breakpoint |
| ☐ | [06 · Nhập dữ liệu và Settings](06_nhap_lieu_va_cau_hinh.md) | Nhập, hủy và lưu cổng cho từng workspace |
| ☐ | [07 · Gói tin](07_doc_goi_tin.md) | Chuyển byte thành JSON và bỏ qua gói sai ID |
| ☐ | [08 · UDP](08_tim_probe_udp.md) | Tự hỏi và nhận địa chỉ probe giả trên máy |
| ☐ | [09 · TCP](09_doc_ram_tcp.md) | Đọc và giải mã 4 byte của biến đếm |
| ☐ | [10 · Sidebar](10_sidebar.md) | Ghép code đã viết vào Explorer, xử lý mất kết nối |
| ☐ | [11 · Live Watch và Plotter](11_live_watch_va_plotter.md) | Dùng lớp có sẵn để lấy nhiều mẫu và xuất CSV |
| ☐ | [12 · F5 và Attach](12_f5_va_attach.md) | Thử cấu hình Cortex/ST và hỏi GDB server giả |
| ☐ | [13 · Bảo vệ Flash](13_bao_ve_flash.md) | Tự kiểm tra giới hạn Flash, bootloader và đọc lại bằng dữ liệu giả |
| ☐ | [14 · Thêm lệnh vào MAGIC](14_them_lenh_vao_magic.md) | Sửa bản sao dự án thật, thêm một chức năng và ba test |
| ☐ | [15 · Đóng gói](15_kiem_tra_va_dong_goi.md) | Tạo file VSIX cho extension nhỏ của bạn |
| ↩ | [16 · Sổ tay](16_so_tay_go_loi.md) | Tra phím tắt, ký hiệu và lỗi hay gặp ở mọi bài |
| ☆ | [17 · Dashboard](17_dashboard_thuc_hanh.md) | Tạo trang HTML có biểu đồ từ 10 mẫu gần nhất |

**Ba mốc nên tự làm lại khi không nhìn đáp án**

- Sau bài 05, tự tạo lệnh thứ hai in một câu khác. Giải thích vì sao mã lệnh phải giống nhau ở hai file.
- Sau bài 10, tắt mock rồi bật lại. Giải thích tại sao giao diện báo lỗi và vì sao bấm làm mới là đọc lại được.
- Sau bài 14, tự chọn một trường cấu hình mới, viết test trước rồi cho giá trị đó xuất hiện trên thông báo.

## Khi quay về dự án thật

| Nếu bạn muốn tìm… | Bắt đầu ở… | Câu hỏi để đọc code |
|---|---|---|
| Tên lệnh và lúc khởi động | [package.json](../package.json) → [extension.js](../src/extension.js) → [controller.js](../src/controller.js) | Ai nối tên lệnh với hàm? |
| Tự tìm lại probe | [discovery.js](../src/probe/discovery.js) → [transport.js](../src/probe/transport.js) | Sai ID thì có mở TCP không? |
| Debug bằng project cũ | [project-debug.js](../src/debug/project-debug.js) → [gateway.js](../src/probe/gateway.js) | Khi nào adapter bắt đầu nhận dữ liệu? |
| Đọc và vẽ biến | [live-watch.js](../src/probe/live-watch.js) → [plotter-data.js](../src/core/plotter-data.js) → [live-plotter.js](../src/ui/live-plotter.js) | Mất mẫu thì biểu đồ thể hiện ra sao? |
| Bản sao trước khi ghi | [probe-service.js](../src/probe/probe-service.js) → [backup.js](../src/core/backup.js) | Khi nào mới được chạy bước ghi? |

Loạt bài dựa trên MAGIC 0.9.0. Bài 00–10 hướng dẫn tự viết một extension nhỏ từ đầu. Bài 11–15 kết hợp mã bạn viết với các module của dự án, giúp bạn tập đọc, sửa và kiểm tra chức năng thật. Bài 17 là phần mở rộng tự chọn. Toàn bộ hoạt động mạng thực hành dùng mock ở `127.0.0.1`. Không cần nạp ESP32 hoặc STM32. Cài công cụ và thư viện có thể cần Internet.

Bản học chỉ đọc dữ liệu cục bộ. Chức năng debug MCU, nạp và phục hồi đầy đủ vẫn thuộc dự án chính. Dùng [sơ đồ kiến trúc](../docs/ARCHITECTURE.md), [giao thức LAN](../docs/DISCOVERY_PROTOCOL.md) và [hợp đồng firmware](../docs/FIRMWARE_ICD.md) khi bạn đã sẵn sàng đọc sâu.

# MAGIC cho VS Code · Việc tiếp theo sau 0.9.0

[Hướng dẫn sử dụng](../README.md) · [Kết quả kiểm thử](VALIDATION_0_9_0.md) ·
[Phối hợp firmware](../../01_source/ROADMAP.md)

## P0 · Bảo vệ dữ liệu và nhận diện probe

- [ ] Kiểm tra trường hợp IP cũ thuộc probe khác, trùng ID và xung đột khóa giữa hai cửa sổ.
- [ ] Ngắt kết nối trong bài nạp trên board thử. Xác minh backup gốc còn mở được,
  ứng dụng từ chối UID sai và báo rõ trạng thái khi chưa hoàn tất restore.

## P1 · Nghiệm thu IDE trên LAN thật

- [ ] Thử Cortex-Debug và ST riêng với firmware 0.9.0. Ghi rõ board, adapter,
  phiên bản và ELF cho từng lượt Debug/Release.
- [ ] Kiểm tra F5 chỉ build và nạp một lần, breakpoint, Watch, Step, Restart,
  Disconnect và hủy khi gateway đang chờ. Attach phải giữ nguyên Flash.
- [ ] Thử đổi DHCP, rút Wi-Fi và nối lại khi Live Watch, Dashboard và Plotter đang chạy.
- [ ] Kiểm tra offset ở biên sector, đọc lại bootloader và phục hồi có đối chiếu UID.

## P2 · Tương thích và hiệu năng

- [ ] Mở rộng ca thử cho project CubeMX/HAL/RTOS và workspace nhiều thư mục.
- [ ] Đối chiếu guard và geometry cho từng biến thể F72/F73, H7A/B và L1.
- [ ] Đo độ trễ khi mở nhiều biến trong phiên dài và kiểm tra CSV sau reconnect.
- [ ] Đánh giá Live Watch native của hai adapter sau khi có số đo trên board.

## Để sau

- [ ] Thống nhất giao thức và quyền truy cập trước khi triển khai remote ngoài LAN.

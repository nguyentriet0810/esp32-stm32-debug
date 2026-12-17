# MAGIC Debugger REV 1.1 · Bản thử OLED

Mở [AI_PCB.kicad_pro](AI_PCB.kicad_pro) bằng KiCad 10. Giữ thư mục `../AI_PCB` bên cạnh dự án vì hai bản dùng chung footprint và model 3D của các linh kiện cũ.

[Ảnh lắp ráp](OLED-assembly.png) · [Dưỡng in 1:1](output/pdf/OLED-fit-1to1.pdf) · [Mô hình STEP của cụm OLED](3dmodels/SH1106_11p2.step)

## Kiểm tra trước khi đặt bo

In dưỡng ở 100%, đo vạch chuẩn 50 mm rồi đặt màn thật lên hình 01. Căn hàng chân và kiểm tra đồng thời bốn tâm lỗ. Hình học dựa trên [bản vẽ ZJY130I0400WG01, trang 6](https://www.tinytronics.nl/product_files/001709_Data_Sheet_of_1.3_inch_OLED_Display.pdf#page=6). Chưa đo trực tiếp module trong ảnh. Không khoan bổ sung trên bo REV 1.0 vì các vị trí này trùng linh kiện và đường đồng.

| Chi tiết | Kích thước hoặc vị trí |
|---|---|
| Module SH1106 I²C 128 × 64 | 35,4 × 33,5 mm, lỗ tham chiếu Ø3 mm |
| Khoảng cách tâm lỗ | 30,4 mm ngang và 28,5 mm dọc |
| Bo chính 70 × 60 mm | 4 lỗ không mạ Ø2,3 mm. Tính từ góc trên trái theo biên danh nghĩa, X = 19,3 và 49,7 mm, Y = 3,35 và 31,85 mm |
| J3 | Chân 1 ở X = 38,31 mm, Y = 32,35 mm. Từ phải qua trái là GND, VCC (3,3 V), SCL, SDA. Bước chân 2,54 mm |
| Trụ đỡ | 4 trụ nylon cao 11,2 mm giữa hai bo, đường kính ngoài tối đa 4 mm, vít M2 và chi tiết siết cách điện |

Các đường mạch đi sát chân trụ ở cả hai mặt. Dùng chi tiết cách điện với mặt tì không vượt Ø4 mm. Kiểm tra khoảng hở với mặt kính, dây ăng-ten và linh kiện mặt dưới OLED khi lắp thử. Mô hình STEP minh họa ngoại hình, không mô phỏng toàn bộ linh kiện mặt sau của module.

## Khác biệt so với REV 1.0

- J3 có ký hiệu, footprint và model riêng. Hàng chân dịch sang trái 1,77 mm và lên 1,65 mm khi nhìn từ mặt linh kiện với cổng USB-C ở dưới. Thứ tự chân và GPIO giữ nguyên.
- Dịch hai nút BOOT, RESET sang phải 3,15 mm, bố trí lại C3, C4, C9, D13, D14, R25, R33 và đi lại các đường liên quan. Kiểm tra lại vỏ nếu có lỗ bấm nút hoặc cửa sổ màn hình cố định.
- Đồng bộ mã linh kiện trên PCB với sơ đồ, giữ các nhãn chức năng trên lớp in. Nhãn `SD CARD SOCKET` nằm dưới khe J5. Trạng thái DNP của nhóm microSD giữ nguyên như bản gốc.
- KiCad 10.0.6 kiểm tra ERC, DRC, kết nối và đối chiếu sơ đồ với PCB không có lỗi. Sáu cảnh báo khác biệt footprint thư viện đã có ở bản gốc liên quan đến R1, R5, R6, R25, J1 và U1. Đã kiểm tra bốn lỗ trong dữ liệu khoan Excellon. Chưa thử lắp hoặc chạy điện trên PCB mới.

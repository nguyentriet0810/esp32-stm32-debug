# Native Flash WBA/WL3 và coverage firmware 0.8.4

Phạm vi mã nằm trong `01_source`; không sửa backend submodule hoặc extension.
Hai driver mới được link mạnh và đăng ký vào dispatch Cortex-M bằng bản sao sinh
có kiểm tra anchor. CMake dừng nếu backend đổi chỗ tích hợp.

| Controller | Nhận dạng | Flash và đơn vị thao tác | Điều kiện nạp |
|---|---|---|---|
| WBA2 | DEV_ID `0x4b2`, signature `0x0bf8d7a0` | `0x08000000`, page 4 KiB, doubleword 8 byte | NS, RDP `0xaa`, TZEN tắt; WRP cho phép toàn vùng yêu cầu |
| WBA5 | DEV_ID `0x492`, signature `0x0bf907a0` | `0x08000000`, page 8 KiB, quadword 16 byte | Như WBA2 |
| WBA6 | DEV_ID `0x4b0`, signature `0x0bfa07a0` | page 8 KiB, quadword 16 byte, burst 128 byte, đọc DUAL_BANK/SWAP_BANK | Như WBA2, tối đa 128 page/bank theo PNB 7 bit |
| WL3 | AP part `0x027` và JTAG_ID `0x40000004` | `0x10040000`, page 2 KiB, word 4 byte; size packed tại `0x40001014` | FLASH_SECURE/SWD_DISABLE đều tắt |

Dung lượng lấy từ thanh ghi factory thực và kiểm tra lại trước mỗi thao tác.
Signature không hợp lệ không được thay bằng dung lượng tối đa. WL3 poll/clear
**IRQRAW tại `0x40001010`**, không dùng IRQSTAT tại `0x40001008`. Địa chỉ WL3
tính theo word tương đối với Flash base và được đặt lại cho từng word.

WBA kiểm tra cả BSY và WDW, lỗi NSSR và ECCD; giới hạn chờ 1 giây. Driver preflight
WRP cho toàn bộ yêu cầu erase/program trước khi unlock; chọn physical bank theo
logical address và bank swap. Các đường kết thúc sau unlock đều thử dọn trạng thái
và khóa NSCR1; mất truyền SWD có thể khiến lệnh khóa cũng thất bại, khi đó thao tác
trả lỗi. Không báo thành công nếu một transaction trả fault dù dữ liệu đọc có vẻ hợp lệ.

Không có lệnh option-byte/OTP, tự hạ RDP, mở TrustZone, mass erase hoặc điều khiển
core ẩn trong hai driver. Trạng thái bảo vệ đọc được vẫn nhận dạng được target/UID,
nhưng không đăng ký Flash callbacks. Security từ chối đọc thanh ghi có thể khiến
toàn bộ probe/identity thất bại; firmware không suy đoán thông tin bị che.

## Ghi Flash WBA6 từ 0.9.0 ngày 18/12/2026

Trong [driver WBA](../components/probe_bmd/targets/probe_stm32wba.c),
`writesize` của WBA6 là kích thước khối Black Magic chuyển cho hàm ghi.
Mỗi khối 1.024 byte chỉ cần kiểm tra danh tính, cấu hình, WRP và mở khóa
một lần. Trước đây các bước này lặp lại 64 lần trên cùng lượng dữ liệu.
Driver vẫn xử lý theo đơn vị phần cứng 16 byte. WBA2 và WBA5 không dùng burst.

Khi địa chỉ căn 128 byte và cả tám quadword đều có dữ liệu, driver đặt
`BWR | PG`, gửi 32 word liên tiếp qua MEM-AP rồi kiểm tra WDW, BSY, lỗi
NSSR và ECC. Xem [RM0515, mục Burst programming](https://www.st.com.cn/resource/en/reference_manual/rm0515-stm32wba6xxx-advanced-armbased-32-mcus-stmicroelectronics.pdf#page=200)
và [FLASH_NSCR1_BWR trong CMSIS WBA65](https://raw.githubusercontent.com/STMicroelectronics/cmsis-device-wba/main/Include/stm32wba65xx.h).
Đoạn lẻ hoặc đoạn xen quadword trắng dùng lệnh ghi 16 byte. Với quadword
toàn `FF`, driver đọc đối chiếu và báo lỗi nếu vùng đích chưa trắng.
Nhờ vậy không ghi ECC vào các đơn vị trống do ảnh backup hoặc vùng đệm.

Nếu lệnh truyền hoặc chờ hoàn thành thất bại, driver dừng khối đang ghi,
thử khóa lại và không tự ghi đè quadword vừa lỗi. Tìm thông báo `WBA6`
trên console ESP32-S3 để xem bước, địa chỉ đầu lần truyền, NSSR và ECC.
Giá trị có tiền tố `unread` không dùng để kết luận về trạng thái controller.

## Giới hạn RAM và geometry cần giữ rõ

DEV_ID và Flash density không xác định duy nhất SRAM của mọi WBA SKU. Ví dụ
WBA50xG và WBA55xG cùng Flash 1 MiB nhưng SRAM lần lượt 64/128 KiB. UID không
chứa mã SKU để giải quyết điều này. Driver chỉ công bố phần giao RAM chắc chắn:

| Nhánh | SRAM1 | SRAM2 |
|---|---|---|
| WBA2 | `0x20000000`, 40 KiB | `0x20010000`, 8 KiB |
| WBA5 | `0x20000000`, 16 KiB | `0x20010000`, 48 KiB |
| WBA6 G, Flash 1 MiB | `0x20000000`, 192 KiB | `0x20070000`, 64 KiB |
| WBA6 I, Flash 2 MiB | `0x20000000`, 448 KiB | `0x20070000`, 64 KiB |

WBA6 phân biệt G/I bằng Flash density theo
[RM0515 Rev 5, bảng 5/40/41](https://www.st.com/resource/en/reference_manual/rm0515-stm32wba6xxx-series-advanced-armbased-32bit-mcus-stmicroelectronics.pdf).
SRAM2 giữ địa chỉ cố định; khoảng SRAM1 bị cắt của G là reserved. CMSIS dùng SRAM1
tối đa nên không được lấy trực tiếp cho mọi density. Host có facts riêng G/I,
bank2 `0x08080000/0x08100000`, và mutation khai dư RAM phải bị bắt.

Với WBA2/5 đây là giới hạn thực: Live Watch và kiểm tra stack/vector của extension sẽ từ chối
địa chỉ ngoài phần map này dù SKU lớn hơn có RAM thật tại đó. Cần cơ chế chọn SKU
hoặc nguồn định danh layout đã được xác minh để công bố RAM đầy đủ; không dò bằng
ghi RAM hoặc lấy một lần đọc bus thành công làm bằng chứng dung lượng.

WBA6 2 MiB với DUAL_BANK tắt bị từ chối đăng ký Flash vì vượt 128 page/bank.
Chưa suy diễn page size hoặc cách đánh số ngoài layout đã xác minh. Dual-bank
2 MiB có coverage host, gồm erase/program qua ranh giới bank và bank swap.

## Bằng chứng và tái lập

[controller_sources.json](controller_sources.json) ghim 15 header CMSIS và 8 file
HAL chính thức của ST theo commit/SHA-256, gồm macro chain và register facts.
`update_controller_sources.py` đối chiếu lại facts từ header cache đã ghim;
`test_controllers_host.py` đọc facts độc lập với hằng số driver.

```powershell
.\.tooling\python-env\Scripts\python.exe .\tools\update_controller_sources.py
.\.tooling\python-env\Scripts\python.exe .\tools\test_controllers_host.py --cc C:/MinGW/bin/gcc.exe --mutations
```

State machine register/NVM chạy **toàn bộ mã production** của hai driver, không
stub callback erase/write. Coverage gồm geometry, byte readback, two-bank/swap,
WRP preflight, RDP/TZEN, ECCD, controller timeout/error và bus fault/exception
ở từng transaction của erase/program. Bốn mutation sai bank, sai IRQRAW, quảng bá
Flash khi TZEN và bỏ ECC guard phải compile được rồi bị assertion phát hiện.
Mutation thứ năm kiểm tra việc khai dư SRAM WBA6 G.
Mutation thứ sáu bỏ qua đối chiếu DEV_ID khi part là `0x4b00`. Test phải
phát hiện lỗi ngay cả khi chữ ký Flash, dung lượng và option bytes đều hợp lệ.
Hai mutation tiếp theo bỏ bit BWR hoặc bỏ đối chiếu vùng trắng. Mô hình
còn kiểm tra dừng ở lỗi sau burst đầu tiên, lỗi giữa 32 word, vùng WRP
ở bank kế tiếp và dữ liệu xen quadword trắng.

Gate còn chạy 36 ca callback production H5/C5 cho first/last sector ở hai bank,
6 bit lỗi status, bus-read error, unlock bị từ chối, lock lại và lệnh program;
hai mutation bỏ bank2 và nuốt lỗi protection phải bị assertion phát hiện.
H5/C5 lấy nguyên hàm từ backend đã ghim, chỉ stub dependencies bus/reset; đây chưa
phải mô hình NVM/geometry/security đầy đủ cho từng SKU. Không suy diễn từ callback
được kiểm thử thành bảo đảm mọi trạng thái TrustZone hoặc timeout silicon.

Các bộ test F4 geometry và WB0 geometry vẫn chạy trong regression gate. Mô hình
register đầy đủ cho các controller cũ F1/F4/L4/U5/H5/H7 và HIL bank/security khi có
board vẫn là công việc tiếp theo.

**Đã thử [WBA6 2 MiB trên mạch thật](WBA6_0_9_0_ACCEPTANCE.md) với firmware 0.9.0.**
Trên mẫu này, SWD báo part `0x4b00`. Driver chấp nhận riêng giá trị đó khi
`DBGMCU.DEV_ID` xác nhận `0x4b0`, giữ nguyên part gốc và các điều kiện bảo vệ.
WBA6 1 MiB, WBA2, WBA5 và WL3 vẫn cần thử trên mạch thật.

MPU/boot media, external Flash và STM8/SWIM là các nhánh riêng. N6 tiếp tục bỏ qua.

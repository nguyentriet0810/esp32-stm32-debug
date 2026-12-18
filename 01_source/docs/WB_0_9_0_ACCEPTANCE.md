# STM32WB35/55 · Kiểm thử ngày 18/12/2026

**Đạt debug, nạp và Restore ứng dụng CPU1 từ Flash trắng sau khi sửa E01.**
Bản đọc độc lập cuối phiên khớp 843.776/843.776 byte gốc.

## Board và kết nối

GDB nhận `STM32WBxx (secure) M4`, CPUID `0x410fc241`, IDCODE
`0x20016495`, DEV_ID `0x495`. Driver xếp chip vào nhóm WB35/55.
Chưa đọc mã đặt hàng trên vỏ chip. Thử trên lõi Cortex-M4 qua SWD,
không nối nRST. Dùng module từ VSIX 0.9.0, Local Bridge và ARM GDB qua LAN.
Chưa thử F5 trong giao diện VS Code hoặc debug lõi radio.

Lệnh console `target` ban đầu báo `NO_TARGET` ở 20, 50, 100 và 400 kHz.
Ngay sau đó GDB `monitor swd_scan` tìm thấy target ở 100 kHz. Không dùng
kết quả console này để kết luận dây SWD bị lỗi trên WB.

## Giới hạn Flash của CPU1

Firmware ban đầu trả về 1.024 KiB cho cả map, chữ ký và dung lượng
dùng được. Trên mẫu này, `FLASH_OPTR=0x3dfff1aa`, `FLASH_SFR=0x000010ce`.
ESE bật, FSD bằng 0. SFSA là trang `0xce`, tức 206 trang 4 KiB
trước vùng bảo vệ. Tham chiếu [RM0434, thanh ghi FLASH_SFR](https://www.st.com/resource/en/reference_manual/rm0434-stm32wb-series-advanced-armbased-32bit-mcus-stmicroelectronics.pdf#page=127)
và [AN5247, sơ đồ phân vùng CPU1/CPU2](https://www.st.com/resource/en/application_note/an5247-guidelines-for-overtheair-application-and-wireless-firmware-update-for-stm32wb-series-microcontrollers-stmicroelectronics.pdf#page=10).

| Phạm vi trên mẫu này | Địa chỉ đầu | Địa chỉ cuối, tính cả byte cuối | Dung lượng |
|---|---|---|---|
| Ứng dụng CPU1 | `0x08000000` | `0x080cdfff` | 824 KiB |
| Vùng bảo vệ | `0x080ce000` | `0x080fffff` | 200 KiB |

Bản sửa trong [probe_monitor.c](../components/probe_debug/port/probe_monitor.c)
đọc lại ranh giới tại mỗi lần kiểm tra WB có DEV_ID `0x495`. Giữ
`flash_map_kib=1024`, `flash_signature_kib=1024` và báo `flash_usable_kib=824`
trên mẫu này. Từ chối nạp có quản lý nếu đọc lỗi, RDP đang bảo vệ hoặc ranh
giới không hợp lệ. WB1x dùng kích thước trang khác và chưa được xác nhận.

VSIX giữ kiểm tra chữ ký 1.024 KiB và chặn ELF vượt dung lượng sử dụng.
Đã thử ngoại tuyến với ảnh 843.776 byte (đạt), 843.784 và 1.048.576 byte
(đều bị từ chối). Bản Backup ứng dụng dùng đúng giới hạn `0x080ce000`.

**Giới hạn cần lưu ý khi thao tác.** Map GDB thô và danh sách `eraseRegions`
vẫn mô tả toàn bộ chip. Lệnh Erase riêng của VSIX 0.9.0 dùng
`monitor erase_mass`. Không chạy lệnh này trong bài thử. Kịch bản đối chiếu
UID, CPUID, IDCODE, chữ ký và thêm điều kiện cho OPTR, SFR, SRRVR, WRP,
PCROP trong phiên GDB. Không sửa option bytes, OTP hay vùng bảo vệ CPU2.

## Lượt đầu trước khi sửa attach

- Ở 100 kHz, `stepi` đưa PC từ `0x0800adec` đến `0x0800adf0`. Breakpoint
  phần cứng tạm dừng đúng tại `0x0800adf8`. Live Watch đọc 20/20 bộ mẫu
  CPUID, DHCSR và SRAM sau detach.
- Bản đọc GDB trước khi cập nhật probe khớp bản Backup VSIX sau cập nhật.
  SP ban đầu `0x20003460`, reset vector `0x08000151`. Chỉ 14 trang đầu
  có dữ liệu khác `FF`. 192 trang từ `0x0800e000` đến trước SFSA đều trống.
- Ở SWD 2 MHz, đã đọc trang 205 tại `0x080cd000`, ghi mẫu, đối chiếu
  đủ 4.096 byte và xóa lại về `FF`.
- Nạp ảnh thử qua ProbeService, GDB báo 30 KB/s. `compare-sections`
  và bản đọc đối chiếu đủ 843.776 byte đều khớp. GDB dừng đúng tại
  `0x08000100`. Khi kết nối lại, PC là `0x08000108`, SP `0x20001000`
  và RAM tại `0x20000000` chứa dấu `0x0495cafe` do ảnh thử ghi.
- Xóa 206 trang ứng dụng bằng `monitor erase_range 0x8000000 0xce000`
  và kết thúc bằng `vFlashDone`. Lần đầu `prepareRestore` gặp `E01`
  lúc attach. Kịch bản thử lại `vAttach;1` trong cùng phiên RSP và thêm
  `maintenance packet vAttach;1` trước `attach 1` trong GDB khi Flash trắng.
  GDB nhận `E01` ở lệnh đầu, sau đó attach thành công với PC bằng 0.
  Cách làm này chưa tích hợp vào firmware hay VSIX.
- Backup trước Restore xác nhận 843.776/843.776 byte là `FF`. GDB nạp
  bản gốc ở 28 KB/s, dừng tại reset handler `0x08000150`. So sánh
  section và bản đọc sau ghi đều khớp. Xóa lại 192 trang vốn trống để
  tránh để lại các đơn vị đã lập trình giá trị toàn `FF`.
- Phiên Backup mới đọc đúng SHA-256 và từng byte của ứng dụng ban đầu.
  Live Watch sau Restore đạt 20/20 mẫu với S_HALT bằng 0. Đã trả SWD
  về 400 kHz. Sau lần cập nhật firmware, 28/28 phiên GDB đã đóng.
  Dùng thời gian chờ tối đa 600 giây cho từng tiến trình GDB khi thử nạp.

## Sửa lỗi E01 khi attach bảng vector trắng

Trong backend đã ghim, `cortexm_halt_poll` có thể gọi
`cortexm_fault_unwind` khi CPU dừng ở HardFault. Hàm này đọc khung ngoại lệ
từ stack, có thể sửa thanh ghi và trả về `TARGET_HALT_FAULT`. Khi kết quả
đó đến `cortexm_attach`, backend từ chối attach và GDB nhận `E01`.
Với MSP ban đầu toàn bit 1, không có căn cứ để phục hồi thanh ghi từ stack.

Bản sửa nằm ở [bộ xử lý attach](../components/probe_bmd/port/probe_stm32_attach.h)
và [bước sinh Cortex-M](../components/probe_bmd/cortexm_source.cmake).
Chỉ khi STM32 Cortex-M4 đã dừng lúc attach, ngoại lệ đang hoạt động là
HardFault, VTOR bằng `0` hoặc `0x08000000` và bốn word MSP, Reset, NMI,
HardFault tại VTOR đều bằng `0xffffffff`, probe giữ CPU dừng và bỏ qua
phục hồi stack. Lỗi đọc vẫn chặn attach. Lỗi xảy ra trong phiên debug
đang hoạt động vẫn đi theo đường xử lý cũ. Kết quả này không xác nhận
toàn bộ Flash trắng và không cấp quyền ghi.

Trên cùng WB, bản sao trước và sau khi nạp lại ESP32-S3 khớp bản gốc.
Đã xóa 14 trang chứa dữ liệu, giữ nguyên 192 trang trống và vùng bảo vệ.
`prepareRestore` của VSIX thành công ngay sau khi xóa. Tại 100 kHz,
400 kHz, 1 MHz và 2 MHz, mỗi phiên GDB chỉ có một lệnh `attach 1`.
Không nối nRST, không thêm lệnh `vAttach` và không thay hàm gửi RSP.
Kịch bản vẫn chèn kiểm tra thanh ghi bảo vệ trước các thao tác Flash.

| Thanh ghi khi Flash ứng dụng trắng | Giá trị |
|---|---|
| PC, SP | `0xfffffffe`, `0xffffffd8` |
| xPSR, LR | `0x01000003`, `0xfffffff9` |
| ICSR, VTOR | `0x00000803`, `0x00000000` |
| CFSR, HFSR | `0x00001001`, `0x40000000` |

Backup trước Restore xác nhận 843.776 byte đều bằng `FF`. VSIX 0.9.0
khôi phục được toàn vùng ứng dụng ở 2 MHz. Sau khi xóa lại 192 trang
vốn trống, phiên Backup độc lập khớp từng byte và SHA-256 gốc. Kiểm tra
lại chương trình đã khôi phục ở 100 kHz, `stepi` chuyển PC từ `0x080007aa`
sang `0x080007ac`, breakpoint phần cứng dừng đúng tại `0x080007ae`.
Live Watch đạt 20/20 mẫu. Đã đóng 25/25 phiên GDB và trả SWD về 400 kHz.

## Bằng chứng

Lượt sửa E01 nằm ở `.cache/stm32-20261218-wb-attach/`. Xem `attach.json`,
`blank-*-output.log` và `host-gate/host-gate.json`. Cả 13 tệp lệnh GDB
của lượt này đều dùng đúng một lệnh attach, không có lệnh thử lại.

Thư mục cục bộ `.cache/stm32-20261218-01/` có `verified.json` trỏ tới
backup gốc. Giữ `backup.json` và `backup.bin` cùng nhau. `wb-state.json`
ghi lỗi attach ban đầu, `wb-retry.json` ghi kết quả khôi phục và hash
cuối cùng. `offline-limits.json` ghi ba ca kiểm tra kích thước ELF.

Bộ kiểm thử monitor trên PC có thêm 10 trường hợp WB. Đã chạy
`tools/test_magic_info_host.py` và `tools/test_uid_profiles_host.py --mutations`
với GCC và bản VSIX đã giải nén trong `.cache`.

| Dữ liệu | SHA-256 |
|---|---|
| Firmware ESP32-S3 0.9.0 trước khi sửa attach | `6fed324658ffb4f6763c0f9f7a84058666ff3d352c9032462892cd98cf1eedf6` |
| Firmware ESP32-S3 0.9.0 sau khi sửa attach | `58fba0fb244a658d31f46cd654b6eed40293f2cb9cddd8592da05bcc8760ef87` |
| VSIX 0.9.0 | `0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239` |
| 824 KiB gốc | `c3131acdce40e1bc4f543de73e4db4e36e0dc523e41f8c4c8c9b7df5e669235b` |
| Ảnh thử dạng BIN | `61597029528b6cea733299c6a8cc0ea9a8daa7af51920c28309d7786006f7bb6` |
| 206 trang trắng | `e32958ad68f613a95d5dbbbe5e29c5784442200c2f0997161b1d07a7cc9486de` |

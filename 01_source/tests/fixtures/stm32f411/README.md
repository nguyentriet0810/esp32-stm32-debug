# Fixture nghiệm thu F1/F4

Tên thư mục giữ theo lần nghiệm thu F411 đầu tiên; source nhận tham số dung lượng
Flash, SRAM, stack và magic. Harness mới đọc geometry từ probe trước khi build,
không lấy giới hạn F411 áp cho F401 hoặc target khác.
Từ lượt hồi quy 0.8.5, thêm `--family f1` dùng Cortex-M3/HSI 8 MHz, SysTick 1 ms;
mặc định F4 giữ Cortex-M4/HSI 16 MHz. Đây chỉ là ảnh thử chạy trên target,
không thay đổi binary firmware ESP32.

```powershell
$env:MAGIC_EXTENSION_ROOT = "$PWD\01_source\.cache\extension-0.8.3\extension"
$env:MAGIC_EXTENSION_VERSION = '0.8.3'
$env:MAGIC_FIRMWARE_VERSION = '0.8.5'
node .\01_source\tools\test_extension_f4.cjs <probe-ip> --expect-version 0.8.5 --backup-only
node .\01_source\tools\test_extension_f4.cjs <probe-ip> --expect-version 0.8.5
node .\01_source\tools\test_extension_f4.cjs <probe-ip> --family f1 --expect-version 0.8.5 --output .\01_source\.cache\my-f1
```

Harness dùng `build_f4_fixture.ps1`, mặc định ghi kết quả mới tại
`01_source/.cache/system-regression/f4-acceptance/`; có thể chọn `--output` trong folder 01.
Các bằng chứng cũ ở `.cache/firmware-0.8.2/` được giữ riêng. Backup đầu tiên được giữ cố định,
kiểm tra đủ dung lượng, SHA-256, UID/CPUID/DEV_ID trước khi ghi. Đổi chip sẽ bị từ chối;
không xóa hay thay backup gốc để chạy tiếp một phiên đang dở.

Stack lấy từ cuối vùng SRAM chính, flash theo factory signature đã đối chiếu map.
Magic mặc định mới là `0xf4a0cafe`; word `0x20000008` chọn vòng chạy: `0` busy,
`1` WFI, `2` WFE. SysTick vẫn chạy mỗi ms; bài sleep đối chiếu magic, S_HALT/S_SLEEP
và counter thật. Bài ownership lấy sector cuối từ map, không cố định địa chỉ F411.
F1 dùng magic `0xf1a0cafe`; stack vẫn lấy từ RAM map thật, ví dụ 20 KiB tại
`0x20005000` cho board medium-density đã nghiệm thu. Bài ownership dùng đúng
sector 1 KiB của board F1 đó.

Trong `finally`, bản gốc được restore bằng workflow của gói extension được chọn, gồm ảnh
**toàn FF** và không bootable; sau đó gọi backup độc lập, so toàn bộ byte/SHA-256.
Lượt F1 0.8.5 dùng service/bridge/GDB của gói VSIX 0.8.3. Bằng chứng restore 0.8.2 trước đó ở
`.cache/system-regression/f401-restore/`. `restore_blank_f4.py` chỉ được giữ để tái lập
nghiệm thu cũ với extension 0.8.1. Chỉ trạng thái
`acceptance-complete-original-restored` xác nhận hoàn tất. Đây là nghiệm thu bằng
ảnh tạm, không phải ứng dụng để nạp thường trực cho STM32.

## Lần nghiệm thu F411 0.8.1

Ảnh tạm dành cho Black Pill **STM32F411CEU6, flash 512 KiB / SRAM 128 KiB**.
Không điều khiển GPIO; chọn HSI 16 MHz và tạo SysTick 1 ms. Các word tại đầu SRAM:

| Địa chỉ | Ý nghĩa |
|---|---|
| `0x20000000` | Magic `0x4110cafe` |
| `0x20000004` | `1` nếu chọn clock thành công |
| `0x20000018` | Counter millisecond |
| `0x200001b8` | Uptime millisecond dùng cho Live Watch |
| `0x200001d0` | Uptime theo giây |

Hai ảnh được link tại `0x08000000` và `0x08004000`. Ảnh ở base có chain loader tối
thiểu: chỉ chuyển sang offset khi thấy marker riêng, stack hợp lệ và reset vector
trong vùng test. Ảnh offset tự đặt VTOR. Cách này cho phép nghiệm thu workflow `load`
→ `compare-sections` → reset/hardware breakpoint của extension với `flashOffset=0x4000`.

Từ thư mục gốc repository, dùng ARM GCC trên PATH:

```powershell
.\01_source\tools\build_f411_fixture.ps1
node .\01_source\tools\test_extension_f411.cjs <probe-ip> --backup-only
node .\01_source\tools\test_extension_f411.cjs <probe-ip>
```

Harness gọi trực tiếp service, bridge, ARM GDB, parser và workflow của extension trong
folder 04; log và dữ liệu đều nằm dưới `01_source/.cache/firmware-0.8.1/f411-acceptance/`.
Nó xác minh backup gốc toàn bộ 512 KiB, UID và khả năng tạo ảnh restore trước khi ghi.
Backup gốc được giữ cố định qua các lần chạy; đổi chip sẽ bị guard từ chối.

Vòng đầy đủ gồm inspect/reconnect liên tiếp không thêm delay, guard UID/signature sai,
backup/nạp/verify fixture, khóa Live Watch/query trong flash mode, debug/core,
Live Watch với counter thật, reconnect/idle/frame timeout, client extension và UDP.
Bài ownership xóa sector cuối `0x08060000..0x08080000`, chỉ cho chạy khi có backup hợp
lệ và magic fixture. Bài offset so toàn bộ 16 KiB đầu để kiểm chứng bootloader được giữ.

Sau khi đã thử ghi, khối `finally` luôn thực hiện workflow restore gốc rồi đọc lại toàn
512 KiB để đối chiếu byte và SHA-256. `state.json` ghi phase, backup/manifest phục hồi,
kết quả từng bài và `restored`; chỉ `acceptance-complete-original-restored` mới là
hoàn thành toàn vòng. Các ELF này không phải firmware của ESP32 và không dùng cho SKU khác.

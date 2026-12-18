# Phạm vi STM32 trong firmware

Sinh bằng `tools/audit_stm32_support.py` từ catalog, source driver, bảng dispatch và ELF thực.

Ngày 2026-12-18: **26 nhóm MCU/biến thể + 1 miền lõi MPU**, **14 hàm probe ST được link mạnh**, **26 profile UID theo family**. L4/L4+, H7/H7R/S và WB/WB0 được tách hàng; đây không phải số part number và không phải số họ đã nghiệm thu phần cứng.

C5/F1/F4/G0/G4/H5/U5/WB/WBA đã có board đại diện thật, với model/phiên bản/phép thử ghi trong từng hàng. Các hàng khác có driver trong binary nhưng chưa có HIL; thiếu board không đồng nghĩa driver bị tắt. Profile UID/map và thuật toán Flash là các năng lực riêng.

| Nhóm | Driver trong ELF | UID/managed identity | Nhánh chip theo backend | Bằng chứng/việc còn thiếu |
|---|---|---|---|---|
| C0 | `stm32g0.c` / `stm32g0_probe` | STM32C0 | C011, C031, C051, C071, C09x | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| C5 | `stm32h5.c` / `stm32c5_probe` | STM32C5 | C53x/54x, C55x/56x, C59x/5Ax | NUCLEO-C562RE DEV_ID 0x44e on 0.9.0 with VSIX 0.9.0: 15 checks passed, 512 KiB two-bank Flash, 128 KiB RAM/aliases, debug/reset without nRST, WFI/WFE, Live Watch auto-reconnect and full original restore. Prior 0.8.5 with VSIX 0.8.3 passed 13 checks; Other C5 variants, bank swap and security/protection states not silicon tested; see C5_0_9_0_ACCEPTANCE.md |
| F0 | `stm32f1.c` / `stm32f1_probe` | STM32F0 | F030/F03, F04, F05, F070/F07, F09 | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| F1 | `stm32f1.c` / `stm32f1_probe` | STM32F1 | Low/medium/high/XL, value-line, connectivity | F1 medium-density DEV_ID 0x410, 64 KiB Flash / 20 KiB RAM: 0.8.5 regression on the same H503-tested binary; flash/debug/WFI-WFE/Live Watch/reconnect/offset and full original restore passed; other F1 variants not silicon tested |
| F2 | `stm32f4.c` / `stm32f4_probe` | STM32F2 | F20x/F21x | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| F3 | `stm32f1.c` / `stm32f1_probe` | STM32F3 | F3 device-ID branches in stm32f1_probe | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| F4 | `stm32f4.c` / `stm32f4_probe` | STM32F4 | F40x/41x, F42x/43x, F401B/C/D/E, F410, F411, F412, F413/423, F446, F469/479 | F411 DEV_ID 0x431 on 0.8.5: 17 checks, Flash/debug/WFI-WFE/Live Watch/reconnect/offset and full 512 KiB original restore passed on the same H503/F1 binary; F401 DEV_ID 0x433 on 0.8.4, F401 silicon regression on 0.8.5 pending; One TCP 2024 connection timeout retained; 100 reconnects/service passed on recheck without firmware or timeout changes; cause not established; see F4_0_8_5_REGRESSION.md |
| F7 | `stm32f4.c` / `stm32f4_probe` | STM32F7 | F72x/73x, F74x/75x, F76x/77x | F72x signature/UID layout and descriptor client guards implemented; variant silicon HIL pending |
| G0 | `stm32g0.c` / `stm32g0_probe` | STM32G0 | G03/4, G05/6, G07/8, G0B/C | STM32G03/4 DEV_ID 0x466 on firmware and VSIX 0.9.0 at 100 kHz without nRST. 64 KiB map bounded to 32 KiB by signature. Full Flash write/readback, hardware breakpoints, step, Live Watch and verified return to erased state; One 32 KiB sample only. Other G0 variants and nonblank restore untested here. See G0_0_9_0_ACCEPTANCE.md |
| G4 | `stm32l4.c` / `stm32l4_probe` | STM32G4 | G43, G47, G49 | STM32G47 DEV_ID 0x469 on firmware and VSIX 0.9.0. GDB attach, step, hardware breakpoint, Live Watch, 512 KiB backup, two-bank program and erase at 1 MHz. After the E01 fix, Restore from blank passed at 1 MHz without attach retry or nRST; First attach on blank Flash passed at 100/400 kHz and 1/2 MHz. Other G4 variants pending. See G4_0_9_0_DEBUG.md |
| H5 | `stm32h5.c` / `stm32h5_probe` | STM32H5 | H503, H523/533, H56x/57x | NUCLEO-H503RB on 0.8.5: UID/map, full 128 KiB Flash, both-bank erase/write/verify, RAM boundaries/aliases, core debug, software reset without nRST and WFI/WFE; H523/533/H56x/57x silicon not tested |
| H7 | `stm32h7.c` / `stm32h7_probe` | STM32H7 | H74x/75x and H7A3/B3/B0 device-ID branches | H7A/B descriptor guards implemented; variant silicon, multiple cores, RAM apertures and security need coverage |
| H7R/S | `stm32h7rs.c` / `stm32h7rs_probe` | STM32H7RS / identity-v1 client | H7Rx/Sx | UID96 at 0x08fff800; 64 KiB internal Flash fixed by verified DEV_ID 0x485; external flash separate; identity-v1 client required |
| L0 | `stm32l0.c` / `stm32l0_probe` | STM32L0 | L0 device-ID branches | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| L1 | `stm32l0.c` / `stm32l1_probe` | STM32L1 | L1 categories selected by DEV_ID | Category-specific UID/size decoding and descriptor guards implemented; category silicon HIL pending |
| L4 | `stm32l4.c` / `stm32l4_probe` | STM32L4 | L41x, L43x, L45x, L47x, L49x | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| L4+ | `stm32l4.c` / `stm32l4_probe` | STM32L4 | L4Rx device-ID branches | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| L5 | `stm32l4.c` / `stm32l4_probe` | STM32L5 / identity-v1 client | L55; TrustZone-dependent access | UID96/size profile; access may be restricted by TrustZone; identity-v1 client required |
| U0 | `stm32g0.c` / `stm32g0_probe` | STM32U0 / identity-v1 client | U031, U0x3 | UID96 with U031/U073/U083 layout selected by backend part ID; requires identity-v1 client guards |
| U3 | `stm32l4.c` / `stm32l4_probe` | STM32U3 / identity-v1 client | U356/366, U375/385, U3B5/3C5 | UID96 verified across ST U335/345/356/366/375/385/396/3A6/3B5/3C5 headers; identity-v1 client required |
| U5 | `stm32l4.c` / `stm32l4_probe` | STM32U5 | U535/545, U575/585, U59x/5Ax, U5Fx/5Gx | STM32U575/585 DEV_ID 0x482 on firmware and VSIX 0.9.0 without nRST. GDB step, hardware breakpoint, Live Watch and 2 MiB two-bank program, erase, restore and independent byte verification passed at a 2 MHz Flash setting with 600 s batch timeout; One 4 MHz load failed after 40944 bytes matched. Original fully restored. TZEN=0, other configurations and variants pending. See U5_0_9_0_ACCEPTANCE.md |
| WB | `stm32l4.c` / `stm32l4_probe` | STM32WB | WB1x, WB35/55; security-dependent access | WB35/55 DEV_ID 0x495, CPU1 M4 on firmware and VSIX 0.9.0 without nRST. Step, hardware breakpoint, Live Watch, 824 KiB app backup, program, range erase and byte-verified Restore at 2 MHz; After the E01 fix, first attach passed on blank CPU1 Flash at 100/400 kHz and 1/2 MHz. Restore passed without retry. Physical 1024 KiB, SFSA 0xce. CPU2, protected area, mass erase and WB1x untested. See WB_0_9_0_ACCEPTANCE.md |
| WB0 | `stm32wb0.c` / `stm32wb0_probe` | STM32WB0 / identity-v1 client / UID64 | WB0 driver | Real UID64, packed 32-bit flash-size register, NVM base 0x10040000 corrected in guarded backend copy; requires UID64/identity-v1 client |
| WL | `stm32l4.c` / `stm32l4_probe` | STM32WL | WLxx; security-dependent access | Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon |
| MP15 Cortex-M4 | `stm32mp15.c` / `stm32mp15_cm4_probe` | STM32MP15 / identity-v1 client / chỉ đọc UID | M4 debug domain of MP15 | UID96 available; no internal Flash/signature and no boot-media programmer; can_flash remains false |
| WBA | `probe_stm32wba.c` / `stm32wba_probe` | STM32WBA / identity-v1 client | WBA2/5/6; NS unprotected Flash | STM32WBA65 DEV_ID 0x4b0, SWD part 0x4b00, 2 MiB dual bank, TZEN=0, firmware and VSIX 0.9.0 without nRST. GDB step, breakpoint, Live Watch, full program, erase and byte-verified Restore passed at a 2 MHz Flash setting after the burst update; 600 s batch timeout for 2 MiB. WBA6 1 MiB and WBA2/5 pending. Conservative WBA2/5 RAM maps. See WBA6_0_9_0_ACCEPTANCE.md |
| WL3 | `probe_stm32wl3.c` / `stm32wl3_probe` | STM32WL3 / identity-v1 client / UID64 | WL3 AP part 0x027; 2 KiB erase, word programming | Native controller checked against ST IRQRAW/size layout; no silicon HIL; secure/SWD-disabled state exposes no Flash callbacks |

## Nhóm còn thiếu hoặc cần giao diện khác

| Nhóm | Khoảng trống |
|---|---|
| N6 | Excluded by user request |
| MP2 and MP15 Cortex-A7 | Not enabled in this Cortex-M/SWD build; MP15 M4 support does not imply other cores or boot media |
| STM8 | Requires a SWIM implementation and transport; current probe implements SWD, not SWIM |

Firmware 0.8.4 thêm driver WBA2/5/6 và WL3. Từ 0.9.0 đã thử [WBA6 2 MiB trên mạch thật](WBA6_0_9_0_ACCEPTANCE.md). WBA2/5 và WL3 mới thử bằng mô hình thanh ghi. [Phạm vi controller](CONTROLLERS.md) ghi giới hạn RAM, bảo vệ và bank. N6 được bỏ qua theo yêu cầu người dùng.

## UID mới và client

Firmware 0.8.3 bổ sung U0/U3/L5/H7R/S/WB0, WBA/WL3 và UID-only MP15. Chọn `monitor magic_info identity-v1` chỉ khi client đã dùng trường `identity` để tạo guard địa chỉ/độ rộng/encoding và chấp nhận UID64 thật. `monitor magic_info` mặc định chặn nạp các profile cần client mới bằng `identity_metadata_client_required`; F1/F4 thông thường giữ tương thích 0.8.2.

WB0/WL3 dùng `stm32-u32-words64-hex` với 16 ký tự, không đệm thành UID96. MP15 có UID nhưng không được công bố khả năng nạp NAND/eMMC hoặc external Flash chỉ vì đọc được UID.

[Bàn giao extension 0.8.3](UID_PROFILE_PROTOCOL.md) ghi địa chỉ/width/encoding và hợp đồng parser/RSP/guard/backup; [nghiệm thu F401](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4/01_source/docs/FIRMWARE_0_8_3_ACCEPTANCE.md) ghi kết quả tích hợp VSIX 0.8.3. WB0 backend hiện chọn AP part 0x01e (chủ yếu WB06/07); profile UID WB05/WB09 không đồng nghĩa tất cả nhánh Flash đã có.

## Giới hạn dùng chung cần giải quyết theo cơ chế

- Managed flash STM32 yêu cầu identity/map/signature và client guards hợp lệ. Extension 0.8.3 hỗ trợ descriptor/UID64; client legacy bị chặn ở profile cần metadata mới. MP15 không có internal Flash và tiếp tục can_flash=false.
- `target` console vẫn nhận dạng F1/F4; `monitor magic_info identity-v1` là đường metadata đa family và ghi nhớ RAM/AP/UID cho Live Watch.
- Live Watch dùng RAM map của target đang chọn; sau detach dùng bản sao map và APSEL/CSW đã xác nhận, đối chiếu CPUID/device/UID trước mỗi batch system-bus. Đổi chip cần inspect lại. PPB vẫn dùng được khi factory UID bị clock-gate trong sleep.
- AP riêng chỉ ADIv5 single-drop. ADIv6 dùng được khi backend đang giữ target/AP; sau detach không đoán địa chỉ APv2. Multidrop độc lập chưa triển khai.
- Cold boot chưa inspect chỉ giữ đường tương thích F1/F4. RAM AXI/DTCM/alias dùng map, peripheral `0x40000000..0x60000000` và PPB `0xe0000000..0xe0100000`; không tự scan/halt để tìm map và không coi vùng security bị chặn là zero hợp lệ.
- Có coverage host hai bank/bank swap/WRP/RDP/TZEN/ECC và đổi AP/map/UID. Đây chưa phải HIL nhiều lõi/TrustZone hay thuật toán external Flash. Không tự mở bảo vệ, sửa option byte hoặc mass erase.
- Tên nhánh trong bảng lấy từ backend được ghim, không suy ra hỗ trợ mọi SKU/revision mới của cùng tên family. `driver_label_inventory` trong JSON liệt kê các nhãn driver thực.
- Mỗi nhánh mới phải có kiểm thử tự động chạy mã production; board đại diện bổ sung bằng chứng điện/timing/silicon khi có. Đánh dấu HIL theo model/phép thử, không dùng danh sách board làm whitelist sản phẩm.

## Nguồn và tái lập

- [Danh mục MCU STM32 của ST](https://www.st.com/en/microcontrollers-microprocessors/stm32-32-bit-arm-cortex-mcus.html) dùng đối chiếu nhóm sản phẩm; firmware coverage do source/ELF quyết định.
- [ST-LINK/V2 của ST](https://www.st.com/en/development-tools/st-link-v2.html) phân biệt SWD/JTAG cho STM32 và SWIM cho STM8; thêm một bảng UID không tạo ra giao diện vật lý còn thiếu.
- `docs/stm32_catalog.json`: ma trận được quản lý; script dừng nếu source/dispatch/ELF lệch catalog.
- `.cache/system-regression/stm32-support.json`: hash ELF, strong symbols, profile và nhãn driver để audit.

```powershell
.\.tooling\python-env\Scripts\python.exe .\tools\audit_stm32_support.py
```

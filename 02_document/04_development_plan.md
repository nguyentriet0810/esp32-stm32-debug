# Kế hoạch phát triển

Trạng thái: **đã kiểm chứng luồng debug/nạp cơ bản trên STM32F103C8T6; MVP chưa nghiệm thu đầy đủ**.
Cập nhật: **27/11/2026**, gồm bằng chứng debug 26/11 và backup/restore trên mạch 27/11.
Firmware vẫn là `0.1.0-dev1`; extension PC **MAGIC v0.3.0** có vòng phiên bản riêng.
Mốc firmware/acquisition v0.2 dành cho MCUViewer bên dưới **chưa triển khai**.
Chỉ đánh dấu đạt trong đúng model, cấu hình và bài thử đã có bằng chứng.

## 1. Mục tiêu và phạm vi bản đầu

Xây dựng probe debug STM32 dùng ESP32-S3 N16R8 và ESP-IDF v6.1, có cấu trúc dễ bảo trì,
kiểm chứng được trên phần cứng và quản lý đầy đủ bằng Git.

**MVP v0.1** tập trung vào debug và nạp firmware qua Wi-Fi bằng GDB:

- Kết nối target qua SWD; nhận diện MCU và báo nguyên nhân khi không kết nối được.
- Halt, run, single-step, hardware breakpoint, đọc thanh ghi và đọc/ghi bộ nhớ.
- Erase/program/verify flash theo driver hỗ trợ đúng model STM32.
- Quản lý một phiên điều khiển target tại một thời điểm; có timeout và phục hồi phiên.
- OLED SH1106 128×64 và rotary encoder để xem trạng thái, thao tác menu và cấu hình probe khi rảnh.
- Có hướng dẫn sử dụng, cấu hình kết nối GDB và ma trận phần cứng đã kiểm chứng.

Project giữ **Cortex-Debug hoặc bộ debug STM32CubeIDE for VS Code**. MAGIC v0.2.0
thêm profile probe Wi-Fi, kế thừa build/ELF/toolchain và giữ cấu hình có dây. Gateway
cục bộ khởi tạo Black Magic rồi bàn giao RSP cho ARM GDB của project; không thay debugger.
F5 attach/launch, source/Watch/call stack, breakpoint, step và reset đã đạt trên mẫu
F103C8; launch có backup 64 KiB và readback verify. Còn cần nghiệm thu project STM32
thực tế, phục hồi lỗi trên mạch và các model khác. Xem [hướng dẫn debug](12_vscode_debug.md)
và [phạm vi kiểm chứng extension](../04_extension_for_vscode/README.md#kiểm-chứng).

Các mốc sau bổ sung đọc RAM liên tục cho MCUViewer, SWO và USB/CMSIS-DAP.
Chưa cam kết hỗ trợ toàn bộ STM32; mỗi model được công bố cần có trạng thái kiểm chứng.
Chưa đặt chỉ tiêu tốc độ tối đa hoặc ngày hoàn thành trước khi có board và số đo nền.

## 2. Hiện trạng

| Hạng mục | Trạng thái |
|---|---|
| Cấu trúc firmware/tài liệu/PCB/extension PC/STM32 target | Đã có `01_source`, `02_document`, `03_pcb`, `04_extension_for_vscode`, `05_stm32`; `01_source` chỉ dành cho ESP32 |
| Repo public và `.gitignore` | Đã có |
| ESP-IDF v6.1, Python, compiler và công cụ cục bộ | Đã có |
| SDK submodule, lock file và hướng dẫn setup | Đã có |
| Build firmware nền cho N16R8 | Đã thành công |
| Component và quy chuẩn C | Đã tách board/backend/debug/network/state/console/OLED/encoder/UI/SD; C17/GNU17, Doxygen, MISRA-oriented; chưa kết luận tuân thủ MISRA đầy đủ |
| Kiểm tra flash/PSRAM trên board thật | Đã xác nhận 16 MiB/8 MiB trên COM13; chưa đo nguồn/tín hiệu |
| Khôi phục project trên một máy Windows sạch | Chưa thực hiện |
| Wi-Fi và GDB transport | Đã thử RSP/checksum/no-ack/một client và 20 lần reconnect; web cấu hình/scan/lưu STA qua reset đạt; còn mất AP thật và phiên dài |
| SWD và Black Magic Debug | F103C8T6: scan/attach, identity, register/RAM/flash reads, step/breakpoint, nạp/verify mẫu PC13 đạt ở clock yêu cầu 400 kHz; chưa đo dạng sóng/tần số thực |
| Tích hợp debugger PC | v0.2.0 đã thử F5/step/reset/multi-root/lỗi build/VSIX mẫu; v0.3.0 đạt 30 unit tests, F5 Debug/Release project CMake ST tạo bằng Cortex-only/ST-only, ELF/GDB/build native và Watch đạt |
| Nạp và phục hồi F103 qua extension | v0.3.0 có manifest UID/SHA-256 trước nạp và Create/Restore Backup; backup/restore/readback toàn bank C8 64 KiB đã thử trên mạch; chưa kiểm chứng chip 128 KiB thật |
| MCUViewer, SWO, USB probe | Chưa triển khai |
| OLED SH1106 và encoder | OLED ONLINE trên PCB COM9; startup/menu và lưu OLED % NVS đã có; decoder đạt host tests; còn nghiệm thu đầy đủ kính hiển thị, encoder và ảnh hưởng khi debug |
| SWD Settings trên OLED | Có model chọn clock/nRST/reset/SWO trong RAM; chưa nối các lựa chọn này với backend hoặc lưu NVS; clock qua console đang áp dụng thật trong RAM |
| microSD SPI/FAT | Firmware báo MOUNTED trên PCB COM9; host tests/API console đã có; còn ma trận I/O/tháo thẻ/nguồn và chạy đồng thời với GDB trên thẻ thật |

Bằng chứng và giới hạn nằm trong [báo cáo tích hợp](09_integration_validation.md).
Không suy từ trạng thái ONLINE/MOUNTED sang việc toàn bộ UI hoặc SD đã nghiệm thu.

### Trạng thái các giai đoạn

| Giai đoạn | Phần đã có bằng chứng | Phần còn để đóng giai đoạn |
|---|---|---|
| P0 | Profile N16R8, pin revision C, backend và F103C8 đầu tiên đã xác nhận | Mã đầy đủ các target còn lại, encoder, dụng cụ đo và hành vi lỗi theo từng model |
| P1 | Build/nạp, flash 16 MiB/PSRAM 8 MiB trên DevKit; firmware chính chạy PCB COM9 | Clone/setup/build trên Windows sạch, nguồn và bài chạy dài |
| P1a | OLED ONLINE; startup/menu và lưu OLED % đã triển khai, có host tests; decoder và lỗi thiếu OLED đã thử | Nghiệm thu encoder/kính thật, nhiễu và thao tác UI đồng thời với debug |
| P2 | Truy cập SWD/identity/register/RAM và debug F103C8 tại clock yêu cầu 400 kHz | Dạng sóng/timing thực, WAIT/FAULT và lỗi đấu nối được kiểm chứng có hệ thống |
| P3 | TCP/RSP, một client, reconnect và cấu hình STA đã thử; gateway/khóa PC có tests | Mất AP/Wi-Fi thật, mất liên lạc khi socket chưa đóng và phiên dài trên mạch |
| P4 | Nạp/compare/readback/reset, backup UID/checksum và restore toàn bank F103C8 đạt | Cố tình gián đoạn nạp và phục hồi trên mạch; giới hạn theo model |
| P4a | Native Cortex-Debug/ST; v0.3.0 đã F5 Debug/Release project Empty CMake ST tạo, build một lần và đúng ELF/GDB | Project CubeMX/HAL/RTOS, biến thể hook/toolchain, đối chiếu probe có dây |
| P5 | Có nền kiểm chứng F103C8 | F411, đo hiệu năng/độ ổn định, hoàn thiện UI/SD và điều kiện phát hành MVP |
| P6–P8 | Có định hướng acquisition, trace và USB | Chưa triển khai các chức năng tương ứng |

### Phần cứng người dùng đang có

Các bài nền ngày 30/10 dùng **DevKit ESP32-S3 N16R8 / COM13**. Bài mới ngày 26/11
dùng **PCB revision C / REV 1.0 / COM9**, OLED GPIO8/9 và SWD GPIO4/5 tới F103C8.
Đấu nối nRST nếu cần dùng GPIO7 theo schematic; bài debug mẫu hiện dùng hai dây SWD,
không phải bằng chứng đã kiểm tra nRST/SWO vật lý.

| Target | Trạng thái hiện tại | Vai trò tiếp theo |
|---|---|---|
| STM32F103C8T6, signature 64 KiB | Đạt luồng cơ bản trên firmware PC13 mẫu | Project thực tế, phục hồi lỗi, phiên dài và đo SWD |
| F103 medium-density 128 KiB | Validator/phần mềm cho phép; chưa thử chip thật | Kiểm chứng riêng trước khi công bố hỗ trợ thực tế |
| STM32F411 | Chưa nghiệm thu trên mạch | Target thứ hai của MVP; ghi mã đầy đủ và kiểm tra driver/memory map trước nạp |
| STM32H503 | Chưa nghiệm thu | Mở rộng sau nền F1/F4, đánh giá driver và cấu hình debug theo model |
| STM32C562 | Chưa nghiệm thu | Đánh giá riêng debug port và driver flash trước khi đưa vào phạm vi hỗ trợ |

STM32C562 thuộc dòng STM32C5 theo [tài liệu ST](https://www.st.com/en/microcontrollers-microprocessors/stm32c562ce.html).
Khả năng truy cập SWD và khả năng nạp flash được kiểm tra riêng; không suy ra hỗ trợ C562
từ driver STM32C0 hoặc từ việc nhận diện được lõi ARM.
Mã đầy đủ/package của từng chip, probe tham chiếu và dụng cụ đo hiện có sẽ được ghi ở P0.

Giao diện cục bộ gồm OLED I2C SH1106 128×64 và encoder cơ khí rời có nút nhấn
theo ảnh người dùng chọn ngày 30/10/2026. Encoder có hình dáng dòng EC11; mã linh kiện,
pinout và số cạnh/nấc chưa được xác nhận. Pin map, menu và điều kiện nghiệm thu nằm trong
[Phần cứng và giao diện tại probe](05_hardware_and_local_ui.md).
OLED đã ONLINE và PCB đã có encoder; chưa nghiệm thu đủ mọi thao tác encoder/kính thật.
F103C8 là target đầu tiên có bằng chứng debug/nạp; không mở rộng kết luận sang F411/H503/C562.

## 3. Kiến trúc hiện tại và phần mở rộng

Luồng khi dùng extension: **debugger chuẩn của project → ARM GDB → MAGIC gateway
cục bộ → TCP/Wi-Fi → dịch vụ probe → Black Magic Debug → SWD → STM32**.
ARM GDB thủ công vẫn có thể kết nối trực tiếp tới TCP của probe.

| Phần | Trách nhiệm |
|---|---|
| Board configuration | Chân GPIO, nRST, nguồn và cấu hình riêng của board |
| SWD platform port | Dedicated GPIO, timing, đổi chiều SWDIO và xử lý giao dịch SWD |
| Debug backend | Tích hợp Black Magic Debug, driver target và thao tác flash |
| Probe service | Sở hữu SWD, tuần tự hóa yêu cầu, timeout và vòng đời phiên |
| Network transport | Wi-Fi, TCP, cấu hình mạng và phát hiện mất kết nối |
| Local UI | OLED, encoder/nút nhấn, xem trạng thái và gửi yêu cầu cấu hình qua dịch vụ probe |
| MAGIC extension trên PC | Profile probe cho native debugger, gateway bootstrap RSP, khóa endpoint và nạp F103 có backup/readback |
| Trace/acquisition, giai đoạn sau | Đọc RAM định kỳ, buffer PSRAM, nhận SWO và giao thức MCUViewer |
| Application | Khởi tạo và ghép các thành phần |

Firmware hiện giữ Wi-Fi/network ở core 0 và một task sở hữu SWD ở core 1. Các giao diện host
không trực tiếp điều khiển SWD đồng thời. Giữ mã cần timing trong bộ nhớ nội phù hợp;
PSRAM dùng cho buffer lớn sau khi đo yêu cầu bộ nhớ và giới hạn truy cập.
UI chạy ưu tiên thấp ở core 0, nhận sự kiện qua queue; không gọi SWD trực tiếp hoặc
truyền OLED trong ISR/task sở hữu SWD.

Black Magic Debug được ghim phiên bản/commit và sử dụng driver sẵn có. Lớp SWD đã tích hợp
với backend; tránh duy trì hai bản triển khai giao thức SWD độc lập. Nếu tái sử dụng port
từ dự án tham khảo, giữ thông tin tác giả và giấy phép liên quan.

Các module chỉ được tạo khi có triển khai thực tế trong `01_source/components`.
Dependency upstream đặt trong `01_source/external` hoặc theo cơ chế component đã chọn.
Các component firmware đã tách khỏi `main` và tiếp tục tuân theo
[quy chuẩn C](06_coding_standard.md) và [hồ sơ ngoại lệ nền tảng](07_misra_deviations.md).
Mã gốc dự án dùng GPL-3.0-or-later, giữ khả năng tích hợp backend Black Magic Debug.

## 4. Các giai đoạn và điều kiện hoàn thành

### P0 — Chốt yêu cầu và bộ thử nghiệm

- Đối chiếu pinout DevKit S3 N16R8, cổng USB/COM, nguồn và chân có thể sử dụng.
- Ghi mã đầy đủ của F103/F411/H503/C562; chọn F103 làm target đầu tiên và F411 làm target thứ hai của MVP.
- Đánh giá phạm vi driver cho H503 và C562; tách việc bổ sung driver nếu backend được chọn chưa hỗ trợ.
- Chốt pin map SWDIO/SWCLK/nRST, logic 3.3 V cho nguyên mẫu và cách nối nguồn/GND.
- Pin theo schematic PCB revision C: SWDIO/SWCLK/SWO/nRST GPIO4/5/6/7,
  OLED SDA/SCL GPIO8/9, encoder A/B/SW GPIO15/16/17; dành riêng GPIO38–42 cho microSD.
- Xác nhận model encoder, pull-up/nguồn OLED và cách thao tác menu; giữ GPIO0 cho BOOT.
- Chọn phiên bản Black Magic Debug; quyết định tái sử dụng phần nào của port tham khảo.
- Chốt hành vi detach, mất TCP, reset và lỗi flash; phân biệt mất kết nối với lệnh chủ động của GDB.
- Chốt danh sách chức năng MVP và cách đánh dấu model đã thử/chưa thử.

**Đầu ra:** yêu cầu MVP, sơ đồ nối dây, danh sách thiết bị thử và quyết định tích hợp backend.
**Nghiệm thu:** có đủ thông tin để đấu nối và viết port; các lựa chọn còn thiếu được ghi rõ.

### P1 — Xác nhận nền tảng trên phần cứng

- Nạp firmware nền, kiểm tra log IDF, CPU, flash 16 MB và PSRAM 8 MB.
- Kiểm tra reset/cấp nguồn lại và độ ổn định bộ nhớ khi vận hành bình thường.
- Kiểm chứng quy trình clone/setup/build trên môi trường Windows sạch.
- Thiết lập kiểm tra build bằng SDK đã ghim và quy ước review thay đổi trước khi merge.
- Áp dụng C17/GNU17, warnings/analyzer cho mã dự án; tiếp tục hoàn thiện checker và guideline coverage
  trước khi đánh dấu mức tuân thủ MISRA.

**Đầu ra:** log kiểm chứng board, hướng dẫn setup đã thử và cấu hình board có phiên bản.
**Nghiệm thu:** board khởi động đúng profile, không có reset ngoài dự kiến trong bài thử;
một môi trường sạch build được theo tài liệu. Build hiện có mới hoàn thành phần kiểm tra trên máy phát triển.

### P1a — OLED và rotary encoder

- Đối chiếu pin map thực tế, xác minh địa chỉ I2C và hiển thị thông tin board trên SH1106.
- Đọc A/B/nút nhấn, xử lý dội, xác định số cạnh mỗi nấc và chạy menu xoay/chọn/quay lại.
- Có cấu hình độ tương phản, thời gian tắt màn hình và thông số mặc định ở trạng thái rảnh.
- Thử thiếu/lỗi OLED, cấp nguồn lại và thao tác encoder nhanh/chậm; mọi chờ I2C có timeout.
- Tách task UI khỏi SWD và thiết kế giao diện trạng thái/command trước khi ghép vào debug.

**Đầu ra:** giao diện cục bộ hoạt động trên nguyên mẫu, thông tin đấu nối và cấu hình module.
**Nghiệm thu:** hiển thị đúng, thao tác menu ổn định, phân biệt nhấn ngắn/giữ và lỗi OLED
không làm treo probe. Trạng thái mạng/target thật sẽ được ghép ở P3/P4.

### P2 — SWD cơ bản, kiểm chứng cục bộ

- Chuẩn bị firmware thử cho STM32 với pattern RAM/counter biết trước; nạp bằng probe tham chiếu
  hoặc bootloader phù hợp để có dữ liệu đối chiếu trước khi probe mới hỗ trợ nạp flash.
- Tích hợp port SWD tối thiểu với API thấp của backend; bắt đầu ở 100–400 kHz.
- Đọc DPIDR, nhận diện MEM-AP và đọc một vùng RAM có dữ liệu biết trước.
- Kiểm tra chiều SWDIO, turnaround, parity, ACK WAIT/FAULT và timeout.
- Thử không có target, tháo dây, target reset, nối lại; không để task chờ vô hạn.
- Đối chiếu dữ liệu với một probe tham chiếu nếu có; đo tín hiệu bằng logic analyzer nếu có.

**Đầu ra:** lớp SWD hoạt động, cách chẩn đoán kết nối và bằng chứng đọc đúng dữ liệu.
**Nghiệm thu:** đọc lặp ổn định ở tốc độ nền, báo lỗi hữu hạn khi mất target và kết nối lại được.
Chưa tăng tốc khi kết nối nền còn lỗi.

### P3 — Wi-Fi, TCP và quản lý phiên

- Lưu cấu hình mạng cục bộ, xác định IP và triển khai TCP transport cho GDB.
- Tách task mạng khỏi task sở hữu SWD, quy định timeout và dung lượng buffer.
- Chỉ một client sở hữu target; client thứ hai nhận trạng thái từ chối/bận rõ ràng.
- Thử TCP chia nhỏ/gộp dữ liệu, client đóng đột ngột, mất Wi-Fi và kết nối lại.
- Không đưa thông tin đăng nhập mạng vào mã nguồn hoặc commit.
- Đưa trạng thái mạng, IP và phiên TCP thật lên OLED qua snapshot trạng thái.

**Đầu ra:** transport và vòng đời phiên được kiểm chứng, cấu hình kết nối từ PC.
**Nghiệm thu:** mất mạng không làm treo task SWD hoặc tạo phiên cũ chiếm tài nguyên;
target tuân theo hành vi đã chốt ở P0.

### P4 — GDB debug và nạp flash

- Ghép GDB server của Black Magic Debug với transport và SWD port.
- Kiểm tra scan/attach/detach, halt/run, step, breakpoint, thanh ghi và bộ nhớ.
- Thử erase/program/verify với firmware thử nghiệm của đúng target, rồi reset và chạy lại.
- Kiểm tra lỗi nạp, mất target giữa thao tác và khả năng phục hồi kết nối.
- Tạo ví dụ GDB command và cấu hình cho một IDE được chọn để nghiệm thu.
- Hiển thị target, clock SWD được yêu cầu/áp dụng, phiên debug và lỗi lên OLED; không coi clock danh định là số đo dạng sóng; khóa thao tác UI xung đột với host.

**Đầu ra:** probe sử dụng được với GDB trên target đầu tiên, hướng dẫn có thể làm lại.
**Nghiệm thu:** hoàn thành một chu trình build firmware target → nạp → debug → reset/run;
verify flash đúng, các lỗi có thông báo và đường phục hồi rõ ràng.

### P4a — Tích hợp probe Wi-Fi vào debugger của project

**Đã đạt trong bộ thử mẫu:** MAGIC v0.2.0 giữ native Cortex-Debug/ST Generic DAP,
kế thừa cấu hình có dây qua một profile mới, F5 build một lần, attach/launch,
source/Watch/call stack, breakpoint, step/reset và disconnect. VSIX đã cài được thử
trên cả hai debugger; multi-root và build thất bại đã có kiểm tra.

- Nghiệm thu trên project STM32CubeIDE for VS Code và Cortex-Debug đang sử dụng thực tế.
- Đã có project Empty CMake ST tạo tại `05_stm32/stm32f103_magic_cmake`: F5
  Debug/Release bằng Cortex-only/ST-only đạt, không chọn lại ELF thủ công; tiếp tục
  mở rộng CubeMX/HAL/RTOS và hook tùy biến trước khi công bố tương thích rộng.
- Kiểm tra chọn Debug/Release, ELF/symbol riêng, toolchain, `${command:...}`, cwd và hook build.
- Đối chiếu thao tác với probe có dây khi có bộ tham chiếu; giữ nguyên cấu hình cũ.
- Công bố giới hạn Live Watch/SWO/RTT/RTOS proxy và nhiều lõi; không âm thầm đổi debugger.

**Đầu ra:** bộ project nghiệm thu có thể chạy lại và danh sách cấu hình/hook tương thích.
**Nghiệm thu:** từng project hoàn thành build → nạp/attach → debug → reset/disconnect,
không chọn lại ELF thủ công, không build/nạp hai lần và chuyển lại cấu hình có dây được.

### P5 — Độ ổn định, nhiều dòng STM32 và phát hành MVP v0.1

- Nghiệm thu MVP trên F103 và F411; sau đó mở rộng kiểm chứng H503 và C562 theo kết quả đánh giá driver.
- Lập ma trận theo model: nhận diện, attach, RAM, flash, reset, breakpoint và lỗi còn lại.
- Mở rộng kiểm chứng Cortex-M0/M0+, M3/M4, M7 và M33 theo phần cứng và driver có sẵn;
  lưu ý cache, nhiều lõi, debug port và cấu hình bảo mật theo từng target.
- Đo tốc độ đọc/ghi RAM, nạp flash, độ trễ và mức dùng RAM/CPU; tăng SWD theo từng mức.
- Chạy phiên dài với số lần kết nối lại xác định trước; theo dõi heap, watchdog và timeout.
- Đo ảnh hưởng cập nhật OLED và thao tác encoder khi debug; kiểm tra lệnh UI tuân theo quyền sở hữu target.
- Hoàn thiện tài liệu đấu nối, hướng dẫn, giới hạn hỗ trợ và ghi chú phiên bản.

**Đầu ra:** release MVP v0.1 và ma trận model đã kiểm chứng.
**Nghiệm thu:** các chức năng MVP qua bài thử trên các model công bố; có kết quả đo và
giới hạn được ghi lại. Model chưa thử không được gắn nhãn đã hỗ trợ thực tế.

### P6 — Đọc RAM liên tục và MCUViewer

- Tích hợp giao thức NETWORK PROBE tương thích phiên bản MCUViewer được chọn.
- Có kế hoạch lấy mẫu, timestamp, đọc theo khối và ring buffer trong PSRAM.
- Báo mất mẫu, tràn buffer và mất target; xử lý backpressure từ mạng/client.
- Thử bằng biến có tín hiệu biết trước trong firmware target; phân biệt số đo khi CPU vẫn chạy
  với một snapshot đồng bộ, không giả định mọi biến được đọc cùng thời điểm.
- Khóa quyền truy cập giữa phiên GDB và phiên acquisition.
- Nếu cần điều chỉnh thông số STM32 bằng encoder, đặc tả danh sách biến/kiểu/giới hạn/bước
  và chính sách áp dụng qua probe service trước khi triển khai ghi tham số.

**Đầu ra:** mốc firmware/acquisition v0.2 theo dõi biến và vẽ đồ thị bằng MCUViewer;
đây không phải phiên bản MAGIC extension v0.2.0 đã có.
**Nghiệm thu:** đối chiếu đúng dữ liệu thử, có số đo tốc độ/jitter/mất mẫu và phục hồi sau gián đoạn.

### P7 — SWO và trace

- Chọn target có khả năng trace cần thử; xác định chân SWO, encoding và clock phù hợp.
- Nhận dữ liệu, buffer và chuyển lên host; chỉ rõ bên nào cấu hình ITM/TPIU và bên nào giải mã.
- Kiểm tra dữ liệu biết trước, tràn buffer và tải đồng thời với acquisition.

**Đầu ra:** bản trace đã có dữ liệu kiểm chứng và giới hạn baud rate đo được.
**Nghiệm thu:** dữ liệu trace đúng trong dải đã công bố; mất dữ liệu được báo và định lượng.

### P8 — USB/CMSIS-DAP và phần cứng mở rộng

- Đánh giá nhu cầu CMSIS-DAP, CDC và công cụ host/IDE cần tương thích.
- Thiết kế đường CMSIS-DAP dùng chung lớp SWD và quyền sở hữu target; không giả định
  giao thức CMSIS-DAP dùng nguyên giao diện GDB hoặc driver flash chạy trên probe.
- Kiểm chứng USB bằng host được chọn; xử lý cạnh tranh phiên USB và Wi-Fi.
- Sau khi nguyên mẫu ổn định mới chốt PCB, VTref, chuyển mức, reset và bảo vệ chân theo dải điện áp cần hỗ trợ.

**Đầu ra:** phương án USB và phần cứng dựa trên nhu cầu đã xác nhận.
**Nghiệm thu:** các host/target được chọn qua bài thử; phạm vi phiên bản sẽ chốt sau MVP.

## 5. Thứ tự triển khai và quản lý công việc

Khung giai đoạn: **P0 → P1/P1a → P2/P3 → P4/P4a → P5 → P6 → P7/P8**.
Trọng tâm hiện tại là đóng các tiêu chí còn thiếu của P2–P4a và chuẩn bị P5, không
lặp lại việc đấu F103 hoặc triển khai extension đã xong. P1a/SD có thể nghiệm thu
song song. P6 chờ nền debug/phục hồi ổn định; P7/P8 chờ nhu cầu và phần cứng phù hợp.

- Mỗi hạng mục có phạm vi, đầu ra, điều kiện nghiệm thu và kết quả kiểm tra.
- Thay đổi theo nhánh `feature/...`, `fix/...` hoặc `docs/...`, review trước khi merge vào `main`.
- Commit ghi rõ thay đổi; cập nhật tài liệu khi đổi chân, giao thức hoặc cách build.
- Firmware và bài thử firmware ở `01_source`; extension, gateway và bài thử PC ở `04_extension_for_vscode`.
- Kết quả đo, ma trận target và hướng dẫn nghiệm thu nằm trong `02_document`.
- Trạng thái phân biệt: chưa làm, đang làm, đã build, đã thử trên board, đã nghiệm thu.
- Bài thử tự động tập trung vào codec, state machine, timeout và tình huống lỗi có ý nghĩa;
  việc timing SWD, flash và trace cần xác nhận bằng phần cứng.

## 6. Công việc kế tiếp

| Ưu tiên | Công việc | Điều kiện hoàn thành |
|---|---|---|
| 1 | Mở rộng ma trận project STM32 với Cortex-Debug và bộ ST | Empty CMake ST tạo đã đạt Debug/Release; tiếp tục CubeMX/HAL/RTOS, nhiều folder, hook/toolchain và đối chiếu có dây |
| 2 | Nghiệm thu phục hồi khi gián đoạn thật | Restore Backup đã có và đã thử full bank C8; tiếp tục mất Wi-Fi/nguồn/target giữa nạp trên mạch, xác nhận lỗi và khôi phục có kiểm soát |
| 3 | Độ ổn định, hiệu năng và timing SWD | Phiên dài, số lần reconnect có ghi nhận; mất Wi-Fi/AP/target thật; đo RAM/flash, Pause/Step, heap/watchdog và dạng sóng SWD |
| 4 | Mở rộng F411 | Ghi đúng part number; attach/debug trước, rồi mô tả memory map/giới hạn nạp theo model; backup/program/verify trên mạch thật |
| 5 | Sử dụng và phát hành | Tìm probe trong mạng, thông báo lỗi rõ, đóng gói/kiểm tra tự động; clone/setup/build và cài VSIX trên Windows sạch |
| 6 | MCUViewer acquisition | Sau nền debug ổn định: lấy mẫu RAM/timestamp/buffer, báo mất mẫu và phối hợp quyền sở hữu với GDB |

Song song: nghiệm thu encoder/kính OLED, các lựa chọn SWD Settings còn là UI, và
ma trận SD I/O/tháo thẻ/chạy đồng thời với debug. `MOUNTED` không thay cho các bài thử này.
MVP chỉ được công bố theo model và tiêu chí đã hoàn tất; F103 mẫu đạt không tự đóng P5
hoặc chứng minh hỗ trợ mọi project/chip.

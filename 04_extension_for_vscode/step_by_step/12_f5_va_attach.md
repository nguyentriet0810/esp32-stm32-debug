# 12 · Hiểu F5, Cortex-Debug và STM32CubeIDE for VS Code

Tới đây bạn đã chạy hai phần của MAGIC là mạng và giao diện. Giờ ta cần biết ai thực hiện từng việc khi debug. **Chỉ chạy mã chuyển đổi dữ liệu và truy vấn phiên bản mock ở bài này.** Bạn chưa cần cài bộ công cụ STM32.

## F5 chạy cái gì?

| Nơi bạn bấm F5 | Cấu hình được chọn | Việc xảy ra |
|---|---|---|
| Cửa sổ A mở `magic-lab` | `extensionHost` | Mở B để thử JavaScript |
| Cửa sổ mở project STM32 | `cortex-debug` hoặc `stgdbtarget` đã chọn dùng MAGIC | Adapter khởi động phiên debug MCU qua gateway. Launch có thể ghi Flash |

**Build** là công đoạn chuyển code dự án thành chương trình đích. **Toolchain** là bộ công cụ biên dịch và liên kết. **ELF** là file đầu ra có thể chứa cả mã máy và thông tin ánh xạ địa chỉ về dòng C. **GDB** là chương trình điều khiển debug. **Adapter** dịch thao tác của VS Code như breakpoint hay Step thành yêu cầu cho debugger. **Gateway** trong MAGIC là nơi nhận kết nối GDB trên máy, chuẩn bị probe rồi chuyển tiếp dữ liệu.

```text
VS Code
  ↓ giao thức DAP của giao diện debug
Cortex-Debug hoặc adapter ST
  ↓ điều khiển GDB
GDB trên máy → gateway 127.0.0.1:cổng tạm → TCP/RSP → probe ESP32 → SWD → MCU
```

RSP là quy ước giao tiếp giữa GDB và server trên probe. SWD là đường phần cứng từ probe tới vi điều khiển. Extension của mình tận dụng adapter của project, nên các tính năng breakpoint, biểu thức và call stack vẫn do bộ debug đó thực hiện.

## Thí nghiệm 1 — Cấu hình gốc, bản lưu và bản chạy

Tạo `profile.js` ở gốc `magic-lab`.

```js
const debug = require('../04_extension_for_vscode/src/debug/project-debug');

const original = {
    name: 'STM32 có dây',
    type: 'cortex-debug',
    request: 'launch',
    servertype: 'openocd',
    executable: 'build/app.elf',
    preLaunchTask: 'build'
};

const saved = debug.createProbeConfiguration(original).config;
const running = debug.runtimeConfiguration(saved, 45678, 120, 'demo');
const attach = debug.attachConfiguration(saved);

console.log('Gốc:', original.servertype);
console.log('Lưu:', saved.servertype, saved.gdbTarget);
console.log('Chạy:', running.gdbTarget, debug.flashImage(running));
console.log('Attach:', attach.request, attach.preLaunchTask, debug.flashImage(attach));

const st = debug.createProbeConfiguration({
    name: 'ST', type: 'stlinkgdbtarget', request: 'launch', program: 'build/st.elf'
}).config;
const stRun = debug.runtimeConfiguration(st, 45679, 120, 'demo-st');
console.log('ST:', st.type, debug.flashImage(st), stRun.request, stRun.serverPort);
```

Chạy `node .\profile.js`. Các đường dẫn và cổng là dữ liệu ví dụ. Hàm này không mở file hay kết nối.

```text
Gốc: openocd
Lưu: external 127.0.0.1:2022
Chạy: 127.0.0.1:45678 build/app.elf
Attach: attach undefined undefined
ST: stgdbtarget build/st.elf attach 45679
```

Giải thích hai chỗ dễ nhầm.

- `createProbeConfiguration` sao chép cấu hình. `.config` lấy kết quả trong object `{ config, warnings }`. Cổng 2022 trong bản lưu Cortex là chỗ giữ tạm. `runtimeConfiguration` thay bằng cổng nghe cục bộ trong phiên. IP và cổng TCP thật của ESP32 do transport quản lý riêng.
- Ở nhánh ST, MAGIC lấy ảnh từ cấu hình Launch trước. Nếu cần nạp, MAGIC xử lý bước đó. Adapter ST nhận bản chạy kiểu `attach` để tránh nạp lần hai. Với lệnh **Attach without Flashing** do người dùng chọn, `attachConfiguration` còn loại bỏ tác vụ build, và `flashImage` trả `undefined` ngay từ đầu. Attach vẫn có thể làm CPU dừng hoặc reset nếu đã bật kết nối dưới reset.

**Tự thử.** Đổi `45678` thành `45670`. Bản lưu và profile có dây phải giữ nguyên. Thử thêm `loadFiles: [],` ngay dưới `executable` rồi chạy. Ảnh cần nạp ở dòng Chạy thành `undefined`. Bỏ dòng này sau thử.

## Thí nghiệm 2 — Hỏi phiên bản GDB server của mock

Bật lại terminal 1 theo [bài 08](08_tim_probe_udp.md). Tạo `version.js` trong `magic-lab`.

```js
const { findProbe } = require('./src/find');
const { packet, probeCheckConnection } = require('../04_extension_for_vscode/src/probe/rsp');

async function main() {
    console.log(packet('!').toString('ascii'));
    const probe = await findProbe(22023);
    const result = await probeCheckConnection({ host: probe.host, port: probe.port });
    console.log(result.endpoint, result.version);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
```

Chạy `node .\version.js`. Dòng đầu là `$!#21`. Dấu `$` mở gói, `!` yêu cầu chế độ extended remote, `#21` là tổng kiểm tra dạng hex của ký tự `!`. Dòng tiếp có `127.0.0.1:22022` và `Black Magic Probe`. Phiên bản của mock có thể khác VSIX. Dừng mock khi xong.

## Lần theo một phiên trong mã nguồn

Dùng Ctrl+P để mở file và Ctrl+F tìm tên hàm. Mỗi lần đọc chỉ trả lời một câu hỏi.

1. [controller.js](../src/controller.js) → `resolveDebug`. Vì sao cấu hình có dây không bị sửa? Tìm điều kiện `names.includes` và lệnh trả về sớm.
2. [project-debug.js](../src/debug/project-debug.js) → `projectGdb`, `flashImage`. GDB và ELF của dự án được lấy từ những trường nào? Xem hai nhánh Cortex và ST.
3. [gateway.js](../src/probe/gateway.js) → `accept`. Tại sao `local.pause()` trước `beforeConnect`? Các gói GDB tới sớm cần đợi bước chuẩn bị kết thúc. `pipe` nối hai chiều sau khi probe sẵn sàng.
4. [probe-lock.js](../src/probe/probe-lock.js) → `acquireProbeLock`. Máy tính giữ khóa theo ID và endpoint để các cửa sổ không cùng chiếm probe. Firmware tiếp tục phân xử client từ máy khác.
5. [rsp.js](../src/probe/rsp.js) → `initializeProbe`. Dò target, attach và chỉ gửi `vRun;` khi được yêu cầu reset. Sau đó chuyển socket đang mở cho gateway.
6. Quay lại controller, tìm `restart`, `disconnect` và `finishGateway`. Restart dùng lệnh adapter tương ứng. Đóng phiên thì thu hồi gateway, socket và khóa. Nếu Wi-Fi đứt trong lúc ghi, không tự phát lại thao tác ghi.

**Tự kiểm.** Bạn phải giải thích được vì sao thay `gdbTarget` trong cấu hình chạy không làm đổi IP ESP32, và vì sao Attach có thể dùng cùng ELF để xem ký hiệu mà không nạp ảnh.

---

[Bài 11](11_live_watch_va_plotter.md) · [Mục lục](README.md) · [Bài 13](13_bao_ve_flash.md)

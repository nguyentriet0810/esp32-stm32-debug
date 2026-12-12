# 08 · Gửi gói UDP đầu tiên và tìm probe giả

**Bạn sẽ chạy hai chương trình cùng lúc.** Một chương trình đóng vai ESP32, chương trình kia do bạn viết đóng vai extension. Cả hai chỉ nói chuyện trong cùng máy bằng `127.0.0.1`. Không cần cắm thiết bị.

## Terminal 1 — Bật máy giả lập

Trong cửa sổ A mở terminal ở `magic-lab` và chạy nguyên một dòng.

```powershell
node ..\04_extension_for_vscode\tools\mock-probe.js --host 127.0.0.1 --id magic-lab01 --name "Ban A" --chip f103c8-128map --port 22022 --discovery-port 22023 --live-port 22024
```

Bạn phải thấy `Mock Probe running` cùng ba cổng. Terminal vẫn bận là đúng. Giữ nguyên nó cho đến hết bài 11. Nếu đã đóng, chạy lại dòng này. `Ctrl+C` tại terminal 1 dừng mock. Nếu báo `EADDRINUSE`, kiểm tra xem bạn đã bật một bản trước đó chưa.

## Tạo `src/find.js`

```js
'use strict';
const dgram = require('node:dgram');
const { parseReply } = require('./reply');
const { parsePort } = require('../port');

function findProbe(port) {
    const udpPort = parsePort(String(port));
    return new Promise((resolve, reject) => {
        const socket = dgram.createSocket('udp4');
        let done = false;
        const timer = setTimeout(() => finish(new Error('Không thấy magic-lab01')), 1500);

        function finish(error, probe) {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            socket.close();
            if (error) { reject(error); }
            else { resolve(probe); }
        }

        socket.on('error', error => finish(error));
        socket.on('message', (bytes, from) => {
            if (from.port !== udpPort) { return; }
            const probe = parseReply(bytes, from.address);
            if (probe) { finish(null, probe); }
        });
        socket.bind(0, '127.0.0.1', () => {
            socket.send('MAGIC_DISCOVER_V1', udpPort, '127.0.0.1', error => {
                if (error) { finish(error); }
            });
        });
    });
}

module.exports = { findProbe };
```

Đọc theo **thời điểm chạy**, vì callback được viết ở trên có thể chạy sau dòng ở dưới.

1. `new Promise` tạo công việc chờ mà bài 04 đã dùng. `resolve(probe)` báo thành công, `reject(error)` báo lỗi. `new` tạo một đối tượng mới. `socket` là đầu kết nối do hệ điều hành quản lý.
2. `setTimeout` ở đây là đồng hồ gọi callback sau 1500 ms. Khác hàm `delay` bài 04, nó trả một mã để hủy bằng `clearTimeout`.
3. `on('message', ...)` đăng ký nơi nhận gói **trước khi gửi**. `on('error', ...)` đón lỗi mạng.
4. `bind(0, ...)` xin hệ điều hành chọn cổng **của bên hỏi**. Khi sẵn sàng, gửi đúng chữ `MAGIC_DISCOVER_V1` đến cổng **bên trả lời** là 22023. Không thêm xuống dòng.
5. Khi có phản hồi, gọi lại hàm ở bài 07. `finish(null, probe)` dùng `null` để nói “không có lỗi”. Nếu không có phản hồi hợp lệ, đồng hồ gọi `finish` với lỗi. Biến `done` ngăn đóng socket hai lần.

## Terminal 2 — Thử chương trình của bạn

Bấm dấu `+` ở khung Terminal để có terminal thứ hai. Tạo file `scan.js` ở gốc.

```js
const { findProbe } = require('./src/find');

async function main() {
    const probe = await findProbe(22023);
    console.log(probe.name, probe.host, probe.port, probe.liveWatchPort);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
```

Chạy `node .\scan.js` ở terminal 2. Mong đợi `Ban A 127.0.0.1 22022 22024`. Chương trình kết thúc và hiện lại dấu nhắc do socket đã được đóng. `.catch(...)` xử lý Promise bị từ chối, `process.exitCode = 1` báo cho terminal biết có lỗi.

**Kiểm tra trường hợp mất probe.** Dừng terminal 1 bằng Ctrl+C rồi chạy lại `scan.js` ở terminal 2. Sau khoảng 1,5 giây sẽ báo `Không thấy magic-lab01`. Bật lại terminal 1. Nếu luôn timeout, kiểm tra cả `--id`, `--discovery-port` và `--live-port`, vì bài 07 loại gói thiếu cổng Live Watch.

**Đọc MAGIC.** [discoverProbes](../src/probe/discovery.js) còn gửi ra các mạng con để tìm nhiều probe. [LanTcpTransport](../src/probe/transport.js) xác minh lại ID khi địa chỉ do router cấp có thể đổi. Bài này chỉ gửi đến máy mình.

---

[Bài 07](07_doc_goi_tin.md) · [Mục lục](README.md) · [Bài 09](09_doc_ram_tcp.md)

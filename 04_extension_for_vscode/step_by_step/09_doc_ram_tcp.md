# 09 · Đọc bộ đếm từ RAM giả lập qua TCP

Bài 08 trả về địa chỉ. Giờ dùng `probe.liveWatchPort` để lấy một giá trị. Bài này tập trung vào dữ liệu **chỉ đọc**. Giữ mock ở terminal 1.

## Hiểu bốn byte trước khi mở kết nối

Trong terminal 2 thử lệnh sau. `node -e` chạy đoạn JavaScript ngắn ngay trên dòng lệnh.

```powershell
node -e "console.log(Buffer.from('2a000000', 'hex').readUInt32LE(0))"
```

Kết quả là **42**. `hex` là cách viết với 16 ký hiệu 0 đến 9 và A đến F. Mỗi hai ký hiệu biểu diễn một byte. `2a` có giá trị 2 × 16 + 10 = 42. `UInt32` là số nguyên không âm 32 bit, tức 4 byte. `LE` nghĩa là byte có trọng số nhỏ nhất nằm trước. `(0)` yêu cầu đọc từ vị trí đầu của Buffer.

Mở [mock-probe.js](../tools/mock-probe.js), tìm `loop_counter`. Mock cập nhật số đếm mỗi khoảng 50 ms ở `0x20000004`. `0x` là tiền tố số hệ 16 trong JavaScript. Địa chỉ này chỉ dùng cho chương trình mẫu.

## Cuộc trao đổi

Ta gửi một dòng JSON hỏi phiên bản rồi chờ một dòng trả lời. Nếu đúng, gửi một dòng yêu cầu đọc 4 byte. Ký tự `\n` đánh dấu cuối mỗi dòng. Ví dụ rút gọn dưới đây minh họa nội dung, không cần tạo file.

```text
Máy → probe    {"op":"ping"}
Probe → máy    {"ok":true,"proto":1,"maxItems":32,"maxBytes":1024}
Máy → probe    {"op":"read","items":[{"addr":536870916,"len":4}]}
Probe → máy    {"ok":true,"ts":2100,"data":["2a000000"]}
```

`536870916` chính là `0x20000004` ở dạng thập phân. TCP có thể đưa nửa dòng hoặc nhiều dòng trong một lần nhận. Dùng thư viện `readline` để ghép chúng.

## Tạo `src/counter.js`

```js
'use strict';
const net = require('node:net');
const readline = require('node:readline');

function decodeCounter(hex) {
    if (typeof hex !== 'string' || !/^[0-9a-fA-F]{8}$/.test(hex)) {
        throw new Error('Cần đúng 4 byte cho bộ đếm');
    }
    return Buffer.from(hex, 'hex').readUInt32LE(0);
}

function readCounter(probe) {
    if (probe.host !== '127.0.0.1') {
        throw new Error('Bài học chỉ dùng máy cục bộ');
    }
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: probe.host, port: probe.liveWatchPort });
        const lines = readline.createInterface({ input: socket });
        let waitingForPing = true;
        let done = false;
        const timer = setTimeout(() => finish(new Error('Quá 3 giây')), 3000);

        function finish(error, value) {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            lines.close();
            socket.destroy();
            if (error) { reject(error); }
            else { resolve(value); }
        }

        function send(message) {
            socket.write(JSON.stringify(message) + '\n');
        }

        socket.once('error', error => finish(error));
        lines.on('error', error => finish(error));
        socket.once('close', () => finish(new Error('Mất kết nối')));
        socket.once('connect', () => send({ op: 'ping' }));
        lines.on('line', line => {
            if (done) { return; }
            try {
                const reply = JSON.parse(line);
                if (reply.ok !== true) {
                    throw new Error(reply.code || 'Probe từ chối');
                }
                if (waitingForPing) {
                    if (reply.proto !== 1) { throw new Error('Sai phiên bản'); }
                    waitingForPing = false;
                    send({ op: 'read', items: [{ addr: 0x20000004, len: 4 }] });
                    return;
                }
                if (!Array.isArray(reply.data) || reply.data.length !== 1) {
                    throw new Error('Thiếu mẫu');
                }
                finish(null, decodeCounter(reply.data[0]));
            } catch (error) {
                finish(error);
            }
        });
    });
}

module.exports = { readCounter, decodeCounter };
```

**Đọc theo từng khối.** `once` chỉ nhận sự kiện một lần, `on` tiếp tục nghe các lần sau. `waitingForPing` ghi nhớ đang chờ câu nào. `return` sau khi gửi lệnh đọc giúp tránh lấy dữ liệu từ phản hồi ping. `done` đảm bảo khi tự đóng socket sau thành công, sự kiện `close` không biến kết quả đó thành lỗi. `reply.code || 'Probe từ chối'` dùng thông báo thay thế khi mã lỗi trống.

## Tạo `read.js` ở gốc

```js
const { findProbe } = require('./src/find');
const { readCounter } = require('./src/counter');

async function main() {
    const probe = await findProbe(22023);
    const value = await readCounter(probe);
    console.log(probe.name, 'đếm được', value);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
```

Chạy `node .\read.js` hai lần, cách nhau một giây. Kết quả dạng `Ban A đếm được 123`. Số sau phải lớn hơn nếu mock vẫn đang chạy. Mỗi lượt có một lần tìm UDP và một kết nối TCP.

**Tự thử.** Đổi địa chỉ sang `0x20000000`, chạy lại. Kết quả là thời gian chạy mock tính bằng ms. Đổi lại `0x20000004`. Nếu sửa thành `0x20001000`, mock trả `null` do ngoài vùng RAM mô phỏng. Hàm giải mã phải báo lỗi, tránh vẽ ra một số 0 giả.

**Giới hạn.** Đây là ví dụ cho mock tin cậy trên máy. Mỗi lần chỉ lấy một mẫu. [Live Watch thật](../src/probe/live-watch.js) giới hạn kích thước dòng, duy trì kết nối, phân biệt `SWD_BUSY` và lỗi từng mẫu. Không lấy mã rút gọn này thay cho client thật.

---

[Bài 08](08_tim_probe_udp.md) · [Mục lục](README.md) · [Bài 10](10_sidebar.md)

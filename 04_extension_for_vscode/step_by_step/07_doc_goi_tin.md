# 07 · Đọc thử phản hồi của probe khi chưa có mạng

Đến đây ta cần hiểu dữ liệu đi qua Wi-Fi. Trước khi viết phần mạng, hãy thử xử lý một câu trả lời tự tạo. Nhờ vậy, nếu phần sau có lỗi bạn biết nên kiểm tra mạng hay kiểm tra hàm đọc dữ liệu.

| Từ | Hiểu đơn giản | Trong bài | Mặc định trên probe |
|---|---|---|---|
| IP | Địa chỉ máy gửi hoặc nhận | `127.0.0.1` là chính máy tính của bạn | Phụ thuộc mạng |
| UDP | Gửi từng gói riêng, có thể mất gói | 22023 để tìm probe | 2023 |
| TCP | Kết nối truyền một dòng byte liên tục | 22022 cho GDB | 2022 |
| TCP Live Watch | Kênh đọc biến trong bộ nhớ | 22024 | 2024 |

`id` nhận diện probe. `busy` cho biết kênh GDB đang có chủ. `port` và `liveWatchPort` là hai số khác nhau. `proto` xác định phiên bản quy ước trao đổi dữ liệu. Ta cố định ID **magic-lab01** và chỉ cho phép địa chỉ máy mình trong bài học.

## Tạo `src/reply.js`

```js
'use strict';

function parseReply(bytes, address) {
    if (address !== '127.0.0.1' || bytes.length > 512) {
        return undefined;
    }
    let data;
    try {
        data = JSON.parse(bytes.toString('utf8'));
    } catch {
        return undefined;
    }
    if (!data || data.proto !== 1 || data.id !== 'magic-lab01') {
        return undefined;
    }
    if (typeof data.name !== 'string' || !data.name.trim() || typeof data.busy !== 'boolean') {
        return undefined;
    }
    for (const port of [data.port, data.liveWatchPort]) {
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            return undefined;
        }
    }
    return {
        id: data.id,
        name: data.name,
        host: address,
        port: data.port,
        liveWatchPort: data.liveWatchPort,
        busy: data.busy
    };
}

module.exports = { parseReply };
```

Một **byte** chứa 8 bit. Node gom nhiều byte thành một `Buffer`. `bytes.toString('utf8')` đọc chúng thành chuỗi, `JSON.parse` biến chuỗi thành object. `!==` là khác giá trị hoặc kiểu. `return undefined` giúp chương trình bỏ qua gói không dùng được. `catch` không cần tên biến khi không dùng nội dung lỗi.

## Tạo `reply.test.js` tại gốc

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseReply } = require('./src/reply');

const data = {
    proto: 1, id: 'magic-lab01', name: 'Bàn A', busy: false,
    port: 22022, liveWatchPort: 22024, host: '192.0.2.9'
};

function packet(fields) {
    return Buffer.from(JSON.stringify(fields), 'utf8');
}

test('Lấy địa chỉ từ gói UDP và giữ hai cổng riêng', () => {
    const probe = parseReply(packet(data), '127.0.0.1');
    assert.equal(probe.host, '127.0.0.1');
    assert.equal(probe.port, 22022);
    assert.equal(probe.liveWatchPort, 22024);
});

test('Bỏ qua sai ID, sai cổng và JSON bị cắt', () => {
    const other = { ...data, id: 'magic-other' };
    const bad = { ...data, port: 0 };
    assert.equal(parseReply(packet(other), '127.0.0.1'), undefined);
    assert.equal(parseReply(packet(bad), '127.0.0.1'), undefined);
    assert.equal(parseReply(Buffer.from('{'), '127.0.0.1'), undefined);
});
```

Chạy `node --test .\reply.test.js`. Cần **2 test đạt**. `JSON.stringify` làm chiều ngược lại của `JSON.parse`. `{ ...data, id: 'magic-other' }` sao chép các trường rồi thay riêng ID. Đây là bản sao nông, nếu có object con thì các bản sao vẫn dùng chung object con đó.

**Thử sửa.** Test đầu cố ý có `host` giả trong nội dung. Nếu trả `host: data.host` thì test đầu phải thất bại. Khôi phục `host: address`. Nhờ vậy ta kết nối theo địa chỉ mà socket quan sát được. ID và IP ở giao thức này không phải cơ chế xác thực mật mã.

**Giới hạn.** Bản học yêu cầu có Live Watch, chấp nhận đúng một ID trên máy mình. [Bản thật](../src/probe/discovery.js) kiểm tra thêm tên, ký tự, phiên bản, khả năng `caps` và chấp nhận probe thiếu Live Watch. Xem [hợp đồng Discovery](../docs/DISCOVERY_PROTOCOL.md).

---

[Bài 06](06_nhap_lieu_va_cau_hinh.md) · [Mục lục](README.md) · [Bài 08](08_tim_probe_udp.md)

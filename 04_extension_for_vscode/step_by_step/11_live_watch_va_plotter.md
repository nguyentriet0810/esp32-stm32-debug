# 11 · Từ một lần đọc đến Live Watch, Plotter và Dashboard

Bài này dùng hai lớp JavaScript đang chạy trong MAGIC. Bạn đã tự viết phần mạng đơn giản nên có thể nhìn ra vai trò của từng lớp. Giữ mock bài 08. Các file mới đều ở gốc `magic-lab`, giữ nguyên extension bài 10.

## 1. Hiểu `class` bằng bộ đếm

Tạo `class.js`.

```js
class Counter {
    constructor(start) {
        this.value = start;
    }

    next() {
        this.value += 1;
        return this.value;
    }
}

const a = new Counter(10);
const b = new Counter(80);
console.log(a.next(), a.next(), b.next());
```

Chạy `node .\class.js`. Mong đợi `11 12 81`. `class` mô tả cách tạo đối tượng. `new` gọi `constructor` để thiết lập dữ liệu ban đầu. `this` là đối tượng nhận lời gọi, nên `a.next()` chỉ tăng số của a. `+= 1` là cộng thêm 1 rồi gán lại. Hàm thuộc một object thường được gọi là **phương thức**.

## 2. Tạo `history.js` để thử Plotter mà không cần mạng

```js
const { PlotterBuffer } = require('../04_extension_for_vscode/src/core/plotter-data');

const plot = new PlotterBuffer({ maxPoints: 5 });
const watch = { id: 'n', name: 'count', type: 'uint32', address: 0x20000004 };

plot.record([{ ...watch, value: '10' }], 1000);
plot.markGap(1100);
plot.record([{ ...watch, value: '14' }], 1200);

const channel = plot.snapshot().channels[0];
console.log(channel.count, channel.avg);
console.log(plot.toCsv());
```

Chạy `node .\history.js`. Dòng đầu là `2 12`. Dòng CSV ở giữa có thời gian trôi qua 100 ms và ô giá trị trống. **Khoảng trống không phải mẫu 0**. Nếu coi đó là 0, trung bình sẽ thành 8. `snapshot()` chụp trạng thái hiện tại để giao diện vẽ. `toCsv()` tạo văn bản có các cột cách nhau bằng dấu phẩy.

## 3. Tạo `stream.js` để lấy dữ liệu thật từ mock

```js
const { setTimeout: delay } = require('node:timers/promises');
const { LiveWatchClient } = require('../04_extension_for_vscode/src/probe/live-watch');
const { PlotterBuffer } = require('../04_extension_for_vscode/src/core/plotter-data');
const { findProbe } = require('./src/find');

async function main() {
    const probe = await findProbe(22023);
    const plot = new PlotterBuffer({ maxPoints: 10 });
    const client = new LiveWatchClient({
        onUpdate(watches, time) {
            if (watches[0]?.value === undefined) { return; }
            plot.record(watches, time);
            console.log(watches[0].value);
        },
        onError(error) {
            console.error(error.message);
        }
    });
    client.addWatch({ name: 'counter', address: 0x20000004, type: 'uint32' });
    try {
        await client.start({ host: probe.host, liveWatchPort: probe.liveWatchPort }, { rateHz: 5 });
        await delay(1200);
    } finally {
        client.stop();
    }
    console.log('Số mẫu:', plot.snapshot().totalSamples);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
```

Chạy `node .\stream.js`. Bạn thấy một số dòng tăng dần rồi chương trình tự dừng. 5 Hz nghĩa là mong muốn 5 lần mỗi giây. Trong hơn một giây thường được khoảng 6 mẫu, tùy thời gian chờ thực tế. `start` bắt đầu vòng đọc, `onUpdate` nhận từng đợt, `finally` đảm bảo dừng ngay cả khi có lỗi.

Khi bạn vừa thêm biến, client cũng gọi `onUpdate` để cập nhật danh sách dù chưa có số đo. Dấu `?.` trong `watches[0]?.value` trả về `undefined` nếu chưa có phần tử đầu. Ta bỏ qua thông báo chưa có số đo, vẫn giữ được số 0 hợp lệ.

Bài dùng kết quả UDP đã cố định trên loopback và không truyền `probeId` cho client, để không phát truy vấn broadcast sang mạng khác. Bản dùng LAN có ID còn xác minh lại trước TCP và có chính sách nối lại. Nếu không thấy dữ liệu, thử `node .\read.js` để tách lỗi mock khỏi lỗi của vòng lấy mẫu.

**Thực hành.** Đổi `maxPoints: 10` thành `maxPoints: 3`. Bạn vẫn thấy nhiều dòng in, nhưng dòng cuối báo tối đa 3 mẫu được giữ. Khôi phục sau khi thử.

## 4. Dữ liệu vào giao diện thế nào?

Một **webview** là vùng hiển thị HTML chạy trong VS Code. Bên extension có thể đọc dữ liệu probe. Bên webview dùng HTML, CSS và JavaScript để vẽ. Hai bên gửi thông điệp cho nhau.

- Trong [live-plotter.js](../src/ui/live-plotter.js), tìm `ready`, `postState`, `draw()`. Khi trang sẵn sàng, host gửi dữ liệu và trang vẽ đồ thị.
- Trong [dashboard-view.js](../src/ui/dashboard-view.js), tìm `addKv` và `render(data)`. Xem cách trang biến một cặp tên và giá trị thành dòng thông tin.
- Trong [controller.js](../src/controller.js), tìm `dashboardState` và `syncPlotter`. Đây là chỗ chọn dữ liệu cần đưa cho hai màn hình.

**Bài đọc có đáp án.** Muốn đổi màu mặc định của một đường, hãy tìm `CHANNEL_COLORS` ở [plotter-data.js](../src/core/plotter-data.js). Muốn đổi kiểu giải mã 4 byte, tìm `WATCH_TYPES` ở [live-watch.js](../src/probe/live-watch.js). Hai việc nằm ở hai tầng khác nhau.

Bây giờ có thể dừng mock bằng Ctrl+C ở terminal 1.

---

[Bài 10](10_sidebar.md) · [Mục lục](README.md) · [Bài 12](12_f5_va_attach.md)

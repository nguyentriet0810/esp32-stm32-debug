# 17 · Bài mở rộng — Tự vẽ Dashboard nhỏ

Nếu bạn đã làm được bài 10, thử thêm một trang hiển thị số đếm mới nhất và một dãy cột cho 10 lần đọc gần đây. Hãy thử trên `magic-lab` **sau khi hoàn thành bản cơ bản**. Chỉ chỉnh bản lab. Nếu muốn giữ phiên bản cũ, sao chép `src/extension.js` và `package.json` ra **ngoài** thư mục lab trước khi sửa.

## 1. Làm quen với HTML

Trong VS Code, **webview** là một vùng hiển thị trang do extension tạo. **HTML** mô tả các thành phần trên trang. `<h1>…</h1>` là tiêu đề, `<p>…</p>` là đoạn văn. **CSS** định dạng màu, chiều cao và cách xếp các phần tử. Trong bài này, mỗi cột là một phần tử `<span>` có chiều cao tính bằng pixel. JavaScript bên extension tạo ra văn bản HTML từ số đo. Ta chưa cần bật JavaScript bên trong webview.

## 2. Tạo `src/chart.js`

```js
'use strict';

function chartHtml(samples) {
    if (!samples.every(Number.isSafeInteger) || samples.some(n => n < 0)) {
        throw new Error('Chỉ nhận số đếm nguyên không âm');
    }
    const peak = Math.max(1, ...samples);
    const bars = samples.map(n => {
        const height = Math.round(n * 120 / peak);
        return `<span title="${n}" style="height:${height}px"></span>`;
    }).join('');
    const latest = samples.at(-1) ?? 'Chưa có mẫu';
    return `<!doctype html>
<html lang="vi">
<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>
        section { display: flex; align-items: end; gap: 6px; height: 130px; }
        span { width: 24px; background: var(--vscode-charts-blue, #268bd2); }
    </style>
</head>
<body>
    <h1>MAGIC Lab</h1>
    <p>Bộ đếm mới nhất: ${latest}</p>
    <section>${bars}</section>
    <p>Số mẫu: ${samples.length}</p>
</body>
</html>`;
}

module.exports = { chartHtml };
```

- `every` kiểm tra mọi phần tử đều đạt điều kiện. `some` kiểm tra có ít nhất một phần tử đạt điều kiện. Chỉ đưa số đã kiểm tra vào HTML, không chèn trực tiếp tên lấy qua mạng.
- `Math.max(1, ...samples)` chọn số lớn nhất, nhưng tối thiểu là 1 để tránh chia cho 0. Ba chấm ở đây đưa lần lượt từng số thành đối số của hàm.
- `map` chuyển từng số thành một cột. `join('')` ghép tất cả thành một chuỗi. `at(-1)` lấy phần tử cuối. `??` giữ giá trị 0 khi đó là mẫu thật.
- Nội dung giữa hai dấu nháy ngược có thể xuống nhiều dòng và thay `${...}` bằng kết quả biểu thức. `default-src 'none'` chặn tải tài nguyên mặc định. Ví dụ cho phép CSS viết ngay trong trang và không cần script.

Chạy thử trong terminal 2 trước khi nối với VS Code.

```powershell
node -e "const { chartHtml } = require('./src/chart'); console.log(chartHtml([10, 20]))"
```

Tìm `height:60px` và `height:120px` trong kết quả. Cột đầu cao bằng nửa cột sau. Mỗi lần vẽ, các cột dùng chung tỷ lệ theo mẫu lớn nhất trong cửa sổ đó.

## 3. Thêm lệnh và lưu lịch sử

**Ở `package.json`**, chèn dòng dưới ngay sau `"commands": [` ở bài 10.

```text
            { "command": "magicLab.chart", "title": "MAGIC Lab: Mở Dashboard" },
```

**Ở `src/extension.js`**, chèn lần lượt bốn đoạn dưới vào các vị trí chỉ định. Giữ nguyên những dòng khác.

**A.** Thêm cùng các dòng `require` đầu file.

```js
const { chartHtml } = require('./chart');
```

**B.** Chèn ngay sau `let reading = false;`, vẫn bên trong `activate`.

```js
    const samples = [];
    let panel;

    function openChart() {
        if (panel) {
            panel.reveal();
            return;
        }
        panel = vscode.window.createWebviewPanel(
            'magicLab.chartPanel', 'MAGIC Lab', vscode.ViewColumn.One, { enableScripts: false }
        );
        panel.onDidDispose(() => { panel = undefined; });
        panel.webview.html = chartHtml(samples);
    }
```

`panel` giữ trang đang mở để bấm lần nữa không tạo hàng loạt tab mới. Khi người dùng đóng tab, `onDidDispose` xóa tham chiếu cũ để lần tới có thể tạo trang mới.

**C.** Trong `refresh` chèn **sau** `const count = await readCounter(probe);`.

```js
            samples.push(count);
            if (samples.length > 10) { samples.shift(); }
            if (panel) { panel.webview.html = chartHtml(samples); }
```

`push` thêm vào cuối, `shift` lấy bỏ phần tử đầu. Biến `samples` được khai báo `const` vì ta giữ cùng một mảng và thay đổi nội dung bên trong.

**D.** Chèn ngay dưới `context.subscriptions.push(` trước dòng `changed,`.

```js
        vscode.commands.registerCommand('magicLab.chart', openChart),
```

## 4. Kiểm tra

Bật [mock](08_tim_probe_udp.md), lưu rồi F5. Ở B gọi **MAGIC Lab: Mở Dashboard**. Trước khi đọc, trang ghi “Chưa có mẫu”. Bấm làm mới trong Explorer ba lần cách nhau một giây. Bạn phải thấy ba cột. Rê chuột lên mỗi cột để xem số. Bấm thêm cho đến khi quá 10 lần. Số cột giữ ở 10. Đóng tab và mở lại khi phiên F5 vẫn còn, lịch sử phải còn.

**Thử lỗi.** Dừng mock, bấm đọc. Sidebar báo lỗi, biểu đồ giữ lịch sử của những lần thành công. Trang này hiển thị lần đọc tốt gần nhất. Nếu muốn tránh nhầm với dữ liệu hiện tại, hãy thêm thời gian lần đọc thành công cuối và hiển thị trạng thái mất kết nối. Không tự chèn số 0 khi có lỗi.

**Đối chiếu.** Ở tốc độ vài lần bấm tay, gán lại toàn bộ HTML còn đơn giản. Với dữ liệu liên tục, [Plotter thật](../src/ui/live-plotter.js) dựng trang và nhận dữ liệu qua `postMessage`, giảm việc tạo lại giao diện. [Dashboard thật](../src/ui/dashboard-view.js) còn nhận yêu cầu từ giao diện gửi về controller.

Nếu đóng gói lại theo [bài 15](15_kiem_tra_va_dong_goi.md), hãy kiểm tra danh sách có thêm `src/chart.js`, đổi phiên bản lab thành `0.0.2` trong `package.json` và dùng tên gói mới để giữ bản trước.

---

[Bài 16](16_so_tay_go_loi.md) · [Mục lục](README.md)

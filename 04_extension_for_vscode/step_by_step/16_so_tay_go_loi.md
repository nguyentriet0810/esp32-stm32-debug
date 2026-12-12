# 16 · Sổ tay tra nhanh khi bị kẹt

Đây là trang tra cứu. Bạn có thể quay lại từ bất kỳ bài nào. Nếu mắc lỗi, hãy lưu file và thử lại **đúng bước gần nhất từng chạy được**.

## 1. Đang ở cửa sổ và thư mục nào?

| Việc bạn muốn làm | Làm ở đâu |
|---|---|
| Gõ code, đặt chấm đỏ, xem biến, nhấn F5 | A mở `magic-lab`. Riêng bài 14 là `magic-practice` |
| Đọc file Markdown đẹp hơn | Trong tab file `.md` nhấn Ctrl+Shift+V để mở bản xem trước |
| Chạy mock | Terminal 1 ở `magic-lab`, giữ nó chạy |
| Chạy test hoặc lệnh `node` | Terminal 2 ở `magic-lab` trừ bài 14 |
| Gọi lệnh vừa đăng ký | B có chữ **Extension Development Host**, Ctrl+Shift+P |
| Xem `console.log` từ extension đang chạy F5 | **Debug Console** ở A, Ctrl+Shift+Y |
| Xem `console.log` của file chạy bằng `node` | Chính terminal đã chạy file |
| Xem log MAGIC thật | **View → Output**, chọn kênh MAGIC Probe hoặc dùng **MAGIC Probe: Show Output** |

Nếu đã tắt máy giữa chừng, bạn không cần viết lại từ đầu. Mở thư mục của bài, mở terminal mới, chạy `Get-Location` rồi bật [mock](08_tim_probe_udp.md) nếu cần. Sau khi sửa file mà chưa thấy thay đổi ở B, dừng phiên bằng Shift+F5 ở A, **Save All**, rồi F5 lại.

## 2. Đọc một lỗi từ dưới lên hay từ trên xuống?

Giả sử terminal ghi như sau. Số dòng trong máy bạn có thể khác.

```text
Error: Cổng phải là số nguyên từ 1 đến 65535
    at parsePort (D:\esp32_debug\magic-lab\port.js:7:15)
    at main (D:\esp32_debug\magic-lab\scan.js:4:25)
```

Đọc dòng đầu để hiểu điều bị từ chối. Dòng dưới đó cho biết hàm `parsePort` phát hiện lỗi ở dòng 7, cột 15. Dòng tiếp theo cho biết ai gọi nó. Có thể công việc của `parsePort` hoàn toàn đúng nhưng người gọi đã truyền cổng sai. Giữ Ctrl rồi bấm đường dẫn trong terminal, hoặc mở file, nhấn Ctrl+G và gõ `7:15`. Đặt breakpoint ở đầu hàm để xem `input`.

### Phím dùng khi đang dừng ở chấm đỏ

- F10 chạy dòng hiện tại và sang dòng tiếp theo, không đi sâu vào hàm.
- F11 đi vào hàm nếu có thể. Shift+F11 chạy ra khỏi hàm hiện tại.
- F5 tiếp tục đến breakpoint tiếp theo. Shift+F5 kết thúc phiên.
- Trong Debug Console của A, thử gõ `probe.host` ở dòng ngay sau khi đã có `probe`. Trước khi biến được gán thì chưa thể xem giá trị đó.

## 3. Khoanh vùng lỗi

| Dấu hiệu | Việc kiểm tra đầu tiên |
|---|---|
| `node is not recognized` | Mở terminal mới sau khi cài Node. Chạy `Get-Command node`. Nếu không thấy, xem lại [bài 00](00_chuan_bi.md). |
| `npm.ps1 cannot be loaded` | Thử `npm.cmd --version`. Không cần hạ chính sách bảo mật của máy. |
| `Cannot find module ...hello.js` | Dùng `Get-Location` và `Get-ChildItem -Name`. Đảm bảo file không có đuôi `.js.txt`. |
| `Cannot find module './reply'` | `find.js` và `reply.js` phải ở cùng thư mục `src`. Đường dẫn trong `require` tính từ file đang gọi. |
| `Cannot find module 'vscode'` | File phụ thuộc VS Code cần chạy bằng F5 trong Extension Host. Chỉ file Node thuần mới chạy trực tiếp. |
| `SyntaxError` hoặc `Unexpected token` | Xem dòng được chỉ và dòng ngay trước. Tìm dấu nháy, phẩy, ngoặc bị thiếu. Chạy `node --check .\src\extension.js`. |
| `ReferenceError: x is not defined` | Kiểm tra viết hoa, khai báo và phạm vi biến. Biến trong thân hàm không dùng trực tiếp ở ngoài. |
| `... is not a function` | Kiểm tra tên trong `module.exports`, dấu ngoặc khi `require` và bạn có gọi hàm quá sớm không. |
| `Promise { <pending> }` | Đọc kết quả bằng `await` bên trong hàm `async`. |
| F5 mở cấu hình STM32 | Kiểm tra thư mục đang mở ở A và chọn đúng cấu hình `extensionHost`. Dừng trước khi chạy nếu thấy tên board. |
| B không có lệnh | Kiểm tra `package.json`, `main`, `contributes.commands`, tab đã lưu, đúng cửa sổ. Thử **Developer: Show Running Extensions** sau khi gọi lệnh. |
| Lệnh có tên nhưng báo `command … not found` | So sánh ID đăng ký với ID khai báo, xem lỗi kích hoạt trong Debug Console. |
| Không lưu được cổng | B cần mở thư mục `sandbox`. Kiểm tra `settings.json` trong thư mục đó. |
| `EADDRINUSE` | Đã có dịch vụ giữ cổng. Tìm cửa sổ mock do mình mở, dừng bằng Ctrl+C. Tránh tắt tiến trình lạ. |
| `Không thấy magic-lab01` | Chạy `node .\scan.js`. Nếu chạy được nhưng giao diện lỗi, xem cổng Workspace của B có đúng 22023 không. |
| `ECONNREFUSED` hoặc chờ quá 3 giây | Chạy `node .\read.js`. Đối chiếu TCP Live Watch 22024 với GDB 22022, kiểm tra mock còn chạy. |
| Mẫu `null`, `undefined` hoặc ô trống | `null` có thể là lỗi đọc địa chỉ. `undefined` có thể do chưa nhận mẫu. Giữ khoảng trống, đừng biến thành số 0. |
| Mã tham khảo không chạy khi đổi cấu trúc thư mục | Bài 11–13 dùng đường dẫn tương đối tới `../04_extension_for_vscode`. Kiểm tra hai thư mục cùng cấp. |

## 4. Ký hiệu thường gặp trong code MAGIC

| Viết | Đọc |
|---|---|
| `a = b`, `a === b`, `a !== b` | Gán, so sánh bằng và so sánh khác một cách chặt chẽ |
| `a && b` | Nếu a đúng thì mới cần xét b |
| `a \|\| b` | Nếu a bị xem là sai thì dùng b, gồm cả khi a là số 0 |
| `a ?? b` | Chỉ dùng b nếu a là `undefined` hoặc `null`. Giữ được 0 và `false` |
| `probe?.name` | Khi probe chưa có thì trả `undefined` thay vì truy cập trường gây lỗi |
| `busy ? 'Bận' : 'Rảnh'` | Nếu bận chọn chữ thứ nhất, nếu không chọn chữ thứ hai |
| `() => work()` | Hàm không nhận tham số, khi được gọi sẽ trả kết quả của `work()` |
| `{ ...old, port: 5 }` | Dựng object mới, sao chép các trường rồi thay port |
| `const { port } = probe` | Lấy trường port của probe ra biến cùng tên |
| `items.map(x => x.name)` | Tạo danh sách tên từ danh sách object |
| `items.find(x => x.id === id)` | Tìm phần tử đầu tiên có đúng ID hoặc trả `undefined` |
| `new Map()` | Bộ lưu theo khóa, dùng `set` ghi và `get` đọc |
| `new Set()` | Tập hợp không lặp phần tử |
| `this` | Trong lời gọi `obj.method()` thông thường, đó là `obj`. Hàm mũi tên kế thừa `this` ở bên ngoài |
| `finally` | Việc dọn dẹp dù thao tác thành công hay lỗi |
| `dispose()` | Quy ước đặt tên hàm giải phóng tài nguyên hoặc hủy đăng ký |
| `AbortController` | Tạo tín hiệu để yêu cầu tác vụ đang chờ dừng lại |

Trong code còn có chuỗi dùng dấu nháy ngược. Ví dụ dưới đây chạy được trong file JavaScript. Hai dòng in cùng kết quả.

```js
const port = 2022;
console.log('Cổng ' + port);
console.log(`Cổng ${port}`);
```

## 5. Khi cần nhờ người khác xem lỗi

Ghi lại số bài, thư mục từ `Get-Location`, phiên bản `node --version`, tên file, câu lệnh vừa chạy, điều mong đợi và thông báo lỗi đầu tiên. Nếu gửi ảnh, nhớ che đường dẫn riêng, thông tin mạng, khóa, UID và dữ liệu dự án không liên quan.

---

[Bài 15](15_kiem_tra_va_dong_goi.md) · [Mục lục](README.md) · [Bài 17](17_dashboard_thuc_hanh.md)

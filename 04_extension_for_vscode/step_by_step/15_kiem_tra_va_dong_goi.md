# 15 · Kiểm tra và đóng gói extension do bạn viết

Quay lại cửa sổ A mở **magic-lab**. Bài này đóng gói sản phẩm nhỏ ở bài 10. Mã ví dụ từ bài 11 đến 13 dùng để nghiên cứu nên không đưa vào gói. Không chạy `npm run package` ở bản MAGIC gốc vì nó ghi ra đường dẫn VSIX phát hành theo phiên bản hiện tại.

## 1. Kiểm tra xem có đủ file

```text
magic-lab/
├── package.json            phiên bản cuối ở bài 10
├── port.js                 bài 02
├── src/
│   ├── extension.js        bài 10
│   ├── settings.js         bài 10
│   ├── reply.js            bài 07
│   ├── find.js             bài 08
│   └── counter.js          bài 09
└── .vscode/launch.json     bài 05, chỉ để F5
```

Đây là danh sách cần đối chiếu. Giữ nguyên các bài tập khác trên đĩa. `port.js` phải nằm ở gốc vì hai file trong `src` gọi `require('../port')`.

Tại terminal của `magic-lab`, chạy từng lệnh sau. Không cần bật mock.

```powershell
Get-Location
node --check .\src\extension.js
node --test .\port.test.js .\reply.test.js .\flash.test.js
```

`node --check` không in gì khi cú pháp đúng. Lệnh test dự kiến 8 test đạt. Test Flash sử dụng thư mục 04 nằm cạnh `magic-lab`.

## 2. Chọn file đưa vào VSIX

**VSIX** là gói để VS Code cài được extension. Tạo file `.vscodeignore` ở gốc `magic-lab`, gồm đúng các dòng sau.

```text
.vscode/**
sandbox/**
*.vsix
hello.js
values.js
probes.js
use-port.js
callback.js
wait.js
scan.js
read.js
class.js
history.js
stream.js
profile.js
version.js
*.test.js
```

Mỗi dòng là một mẫu tên cần loại. `*.test.js` khớp các file test ở gốc. Nếu có thêm tài liệu cá nhân, thông tin cấu hình hoặc file tự tạo, kiểm tra kỹ danh sách bên dưới trước khi đóng gói.

## 3. Dùng công cụ đã cài ở bài 14

`vsce` là công cụ tạo gói extension. Dùng bản đã cài trong `magic-practice`. Nếu bỏ qua bài 14, bạn có thể dùng bản trong `04_extension_for_vscode\node_modules\.bin` nếu thư mục này đã có công cụ. Luôn chạy từ **magic-lab**.

```powershell
$vsce = '..\magic-practice\node_modules\.bin\vsce.cmd'
Test-Path -LiteralPath $vsce
& $vsce ls --no-dependencies
```

`Test-Path` phải trả `True`. Dấu `&` yêu cầu PowerShell chạy file tại đường dẫn trong biến. Danh sách cần có `package.json`, `port.js` và 5 file trong `src`. Nếu thiếu hoặc còn file ngoài dự kiến, sửa `.vscodeignore` và kiểm tra lại.

```powershell
& $vsce package --no-dependencies --allow-missing-repository --skip-license --out .\magic-lab-0.0.1.vsix
Get-FileHash -LiteralPath .\magic-lab-0.0.1.vsix -Algorithm SHA256
```

Chỉ dùng các cờ trên cho bản thực hành cục bộ. Bài 10 chỉ cần Node tích hợp và API của VS Code nên không cần thư viện npm bên ngoài lúc chạy. MAGIC thật cần `jsonc-parser`. Hãy giữ nguyên cách đóng gói của dự án thật. Bản lab chưa có kho công khai và giấy phép riêng nên hai cờ cuối trước `--out` cho phép bỏ qua các mục đó.

**Kết quả** là file `magic-lab-0.0.1.vsix` và một mã SHA-256 để nhận diện file. Bạn có thể dừng tại đây. Đóng gói cục bộ không tự đăng lên Marketplace.

## 4. Tùy chọn thử bản đã cài

Dừng F5. Nếu muốn, tạo một profile VS Code trống từ **Profiles**. Trong profile đó mở Extensions bằng Ctrl+Shift+X, vào menu `…` → **Install from VSIX…**, chọn file do bạn vừa tạo. Chỉ cài bản tự viết đã kiểm tra. Bật mock bài 08 và gọi **MAGIC Lab: Đọc bộ đếm**. Khi xong dừng mock và chọn **Uninstall** ở extension MAGIC Lab. Đừng gỡ MAGIC Debugger Tool.

**Bài tốt nghiệp.** Không mở lời giải bài 10, thử mô tả đường đi từ một cú bấm đến giá trị hiển thị. Đáp án rút gọn là `package.json → activate → refresh → findProbe → parseReply → readCounter → decodeCounter → rows → changed.fire → getChildren`. Nếu mắc ở một tên, quay về đúng file chứa hàm đó, đặt breakpoint và xem đầu vào thay vì học thuộc.

---

[Bài 14](14_them_lenh_vao_magic.md) · [Mục lục](README.md) · [Bài 16](16_so_tay_go_loi.md)

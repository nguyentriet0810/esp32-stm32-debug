# 13 · Bài bổ sung về Flash hai bank và kiểm thử driver

[Trước](12_final.md) · [Danh mục](README.md)

**Đích đến** là tính đúng bank vật lý và số trang từ địa chỉ logic. Bạn có thể làm bài
trước khi kit WBA65 về. Chương trình chỉ làm toán trên máy tính. Nó không xóa hay ghi Flash.

## Bước 1. Vẽ bản đồ ví dụ

Giả sử một cấu hình WBA6 có 2 MiB Flash, 2 bank, mỗi trang 8 KiB. Địa chỉ gốc
`0x08000000`. Đọc [wba_page_access](../components/probe_bmd/targets/probe_stm32wba.c)
để xem phép chia này trong firmware.

| Đại lượng | Giá trị |
| --- | --- |
| Số byte mỗi trang | 8 × 1024 = 8192, tức `0x2000` |
| Số trang mỗi bank | 1 MiB / 8 KiB = 128 |
| Đầu bank logic thứ hai | `0x08100000` |
| Địa chỉ ngay sau vùng Flash | `0x08200000` |

Ta đánh số bank từ 0 trong bài. Chỉ nhận **địa chỉ đầu trang** vì đang mô phỏng
yêu cầu xóa. Khi hoán đổi bank, trang thứ 0 của bank logic 1 nằm trên bank vật lý 0.
Chỉ số trang bên trong bank giữ nguyên.

## Bước 2. Tự viết hàm đổi địa chỉ

Tạo `practice/bank_test.c`. Trước khi xem đáp án, hãy tự viết hàm trả false khi địa chỉ
nằm ngoài Flash, không thẳng hàng hoặc không có chỗ ghi kết quả.

<details><summary>Lời giải và các điểm biên</summary>

```c
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

typedef struct
{
    uint32_t bank;
    uint32_t page;
} page_id_t;

static bool locate_page(uint32_t address, bool swap, page_id_t *out)
{
    const uint32_t start = 0x08000000U;
    const uint32_t size = 2U * 1024U * 1024U;
    const uint32_t page_bytes = 8192U;
    const uint32_t per_bank = size / 2U / page_bytes;
    if (out == NULL || address < start || address >= start + size)
    {
        return false;
    }
    const uint32_t offset = address - start;
    if (offset % page_bytes != 0U)
    {
        return false;
    }
    const uint32_t logical = offset / page_bytes;
    out->bank = (logical / per_bank) ^ (swap ? 1U : 0U);
    out->page = logical % per_bank;
    return true;
}

int main(void)
{
    page_id_t id = {0};
    assert(locate_page(0x080fe000U, false, &id));
    assert(id.bank == 0U && id.page == 127U);
    assert(locate_page(0x08100000U, false, &id));
    assert(id.bank == 1U && id.page == 0U);
    assert(locate_page(0x08100000U, true, &id));
    assert(id.bank == 0U && id.page == 0U);
    assert(locate_page(0x081fe000U, false, &id));
    assert(id.bank == 1U && id.page == 127U);
    assert(!locate_page(0x08000001U, false, &id));
    assert(!locate_page(0x07ffe000U, false, &id));
    assert(!locate_page(0x08200000U, false, &id));
    assert(!locate_page(0x08000000U, false, NULL));
    puts("PASS bank boundaries");
    return 0;
}
```

</details>

```powershell
& $cc -std=c11 -Wall -Wextra -Werror "$lab\bank_test.c" -o "$labBuild\bank.exe"
if ($LASTEXITCODE -eq 0) { & "$labBuild\bank.exe" }
```

**Dấu hiệu đạt** là `PASS bank boundaries`. Hai phép toán quan trọng là chia nguyên
để tìm bank và chia lấy dư để tìm trang trong bank. `^ 1U` đổi 0 thành 1 và 1 thành 0.
Cách này chỉ được dùng cho hai bank. Thông số của ví dụ không áp dụng chung mọi STM32.

## Bước 3. Kiểm tra điều kiện trước khi cho phép ghi

Tìm lần lượt các hàm trong [driver WBA](../components/probe_bmd/targets/probe_stm32wba.c).

1. `stm32wba_probe` lấy mật độ Flash, kiểu trang, số bank và trạng thái bảo vệ.
2. `wba_access` đối chiếu lại mã thiết bị, dung lượng và cấu hình trước khi thao tác.
3. `wba_page_access` kiểm tra cả hai cửa sổ chống ghi WRP của bank vật lý.
4. `wba_erase` kiểm tra trước toàn bộ phạm vi, sau đó mới bắt đầu xóa từng trang.
5. `wba_finish` cố khóa lại controller, kể cả khi thao tác trước đó lỗi.

**Câu hỏi**. Nếu trang 0 cho ghi, trang 1 chống ghi, tại sao cần hai vòng lặp trong
`wba_erase`? Nếu xóa ngay trang 0 rồi mới kiểm tra trang 1, yêu cầu thất bại sau khi
đã mất dữ liệu trang 0. Kiểm tra trước giúp ngăn tình huống này, nhưng không thể hoàn
tác một lần xóa bị ngắt do mất điện giữa chừng.

## Bước 4. Chạy kiểm thử controller có sẵn

```powershell
& $probePython .\tools\test_controllers_host.py --cc $cc --mutations
```

Tìm kết quả `wrong-bank-swap`. Đó là kiểm tra xem bộ test có bắt được lỗi đảo bank sai
hay không. So với [driver WL3](../components/probe_bmd/targets/probe_stm32wl3.c), hãy
giải thích vì sao có phép chia cho 4 ở thanh ghi địa chỉ của WL3. Đơn vị ở đây là word
32 bit tính từ gốc vùng Flash, khác với chỉ số trang trong bài WBA.

Tra [bảng hỗ trợ](../docs/STM32_SUPPORT.md) và [quy trình nghiệm thu](../docs/REGRESSION.md)
trước khi đánh giá kết quả trên chip thật.

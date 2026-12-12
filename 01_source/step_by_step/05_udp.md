# 05 · Viết dịch vụ tìm probe bằng UDP

[Trước](04_wifi.md) · [Danh mục](README.md) · [Tiếp](06_rsp.md)

**Đích đến** là tự viết đường nhận gói, so khớp và phản hồi. Ta dùng yêu cầu
`MAGIC_DISCOVER_V1` giống firmware chính, nhưng chỉ trả `LAB_OK` để phân biệt với
probe đã sẵn sàng chạy GDB. Extension cần phản hồi JSON đầy đủ ở bài tích hợp.

## Bước 1. Đặt quy tắc trước khi viết socket

Một gói hợp lệ gồm đúng 17 byte ASCII. Không gửi dấu xuống dòng hay byte NUL.
Trong C, `sizeof("MAGIC_DISCOVER_V1")` bằng 18 vì còn ký tự kết thúc chuỗi.
Nếu chỉ dành 17 byte nhận, gói dài có thể bị cắt thành 17 byte trông hợp lệ.

Giữ bài 04. Chèn khối này **trước** `static esp_err_t lab_start_ap(void)` trong `main/main.c`.

```c
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lwip/sockets.h"

static void lab_discovery(void *context)
{
    (void)context;
    static const char request[] = "MAGIC_DISCOVER_V1";
    static const char answer[] = "LAB_OK";
    const int fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (fd < 0)
    {
        ESP_LOGE("lab", "socket failed");
        vTaskDelete(NULL);
        return;
    }
    const struct sockaddr_in local = {
        .sin_family = AF_INET,
        .sin_port = htons(2023U),
        .sin_addr.s_addr = htonl(INADDR_ANY)
    };
    if (bind(fd, (const struct sockaddr *)&local, sizeof(local)) != 0)
    {
        ESP_LOGE("lab", "bind failed");
        close(fd);
        vTaskDelete(NULL);
        return;
    }
    for (;;)
    {
        char data[sizeof(request)];
        struct sockaddr_in peer = {0};
        socklen_t size = sizeof(peer);
        const ssize_t n = recvfrom(fd, data, sizeof(data), 0, (struct sockaddr *)&peer, &size);
        if (n < 0)
        {
            ESP_LOGE("lab", "receive failed");
            break;
        }
        if (((size_t)n == sizeof(request) - 1U) &&
            (memcmp(data, request, sizeof(request) - 1U) == 0))
        {
            if (sendto(fd, answer, sizeof(answer) - 1U, 0,
                       (const struct sockaddr *)&peer, size) < 0)
            {
                ESP_LOGW("lab", "reply failed");
            }
        }
    }
    close(fd);
    vTaskDelete(NULL);
}
```

## Bước 2. Khởi chạy đúng lúc

Chèn khối này ngay sau dòng `ESP_ERROR_CHECK(lab_start_ap());` trong `app_main`.
Không sửa CMake từ bài 04. Chạy `Build-MagicLesson`.

```c
    if (xTaskCreatePinnedToCore(lab_discovery, "lab_udp", 4096U, NULL, 2U, NULL, 0) != pdPASS)
    {
        ESP_LOGE("lab", "UDP task failed");
    }
```

| Lệnh | Vì sao cần |
| --- | --- |
| `socket` | Xin một đầu cuối UDP cho IPv4. Số 0 cũng có thể là descriptor hợp lệ. |
| `bind` | Nhận gói gửi tới cổng 2023. `htons` đổi số cổng sang thứ tự byte trên mạng. |
| `recvfrom` | Trả về số byte và ghi địa chỉ người gửi vào `peer`. |
| `memcmp` | So sánh đúng số byte nhận được mà không cần chuỗi kết thúc bằng NUL. |
| `sendto` | Trả lời đúng địa chỉ và cổng nguồn của người hỏi. |

Ở ví dụ này chỉ task UDP chờ `recvfrom`. Khi gặp lỗi nhận, task đóng socket và kết thúc.
Bản thực dùng timeout và mở lại socket khi cần. Tìm nhánh `discovery_socket < 0` trong
[probe_discovery.c](../components/probe_discovery/probe_discovery.c).

## Bước 3. Kiểm chứng giao thức trên PC

Chạy kiểm thử có sẵn cho **bộ mã hóa và nhận dạng của firmware thật** từ `01_source`.

```powershell
& $probePython .\tools\test_discovery_host.py --cc $cc
```

Bài kiểm thử này không mở mạng và không chạy socket vừa viết. Nếu đang dùng một ESP32
thực hành riêng đã chạy bài 05, có thể kết nối PC vào AP của bài rồi thử riêng đoạn sau.

```powershell
$client = [System.Net.Sockets.UdpClient]::new()
try {
    $client.Client.ReceiveTimeout = 2000
    $payload = [Text.Encoding]::ASCII.GetBytes('MAGIC_DISCOVER_V1')
    [void]$client.Send($payload, $payload.Length, '192.168.4.1', 2023)
    $peer = [System.Net.IPEndPoint]::new([System.Net.IPAddress]::Any, 0)
    [Text.Encoding]::ASCII.GetString($client.Receive([ref]$peer))
} finally {
    $client.Dispose()
}
```

**Dự đoán kết quả**. Gói đúng nhận `LAB_OK`. Thêm một dấu cách ở cuối yêu cầu thì hết
thời gian chờ. Nếu nhận JSON, nhiều khả năng đang hỏi dịch vụ thật. Xem
[probe_discovery_encode](../components/probe_discovery/probe_discovery_protocol.c)
để tìm các trường ID probe, trạng thái bận và cổng Live Watch.

**Tự làm**. Đổi cả hai đầu của bài thực hành sang cổng 3023. Nếu chỉ sửa một đầu thì
điều gì xảy ra? Trả về 2023 trước khi đối chiếu với firmware thật.

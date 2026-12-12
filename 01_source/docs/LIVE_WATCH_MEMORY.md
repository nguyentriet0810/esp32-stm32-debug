# Live Watch theo RAM map và AP — firmware 0.8.5

Wire protocol TCP 2024 vẫn giữ nguyên. Phiên GDB/extension chọn targetIndex như
trước và gọi `monitor magic_info identity-v1` khi target đang attach/halt. Sau khi
đọc UID hợp lệ, owner sao chép RAM map, APSEL, CSW, CPUID, device ID và UID64/96;
không giữ pointer vào target/AP sau detach.

- Khi backend đang giữ target, Live Watch dùng đúng AP và RAM list của target đó.
  Vì vậy DTCM/ITCM, AXI SRAM và các miền RAM khác dùng được nếu backend công bố.
- Sau detach, đường ADIv5 single-drop mở lại APSEL đã chọn và khôi phục CSW **sau**
  `adi_configure_ap`. Mỗi batch system-bus đối chiếu lại CPUID/device ID/UID trước
  khi đọc dữ liệu. UID đổi hoặc sai context buộc inspect lại; không fallback map cũ.
  Lần inspect mới khi halt xóa context trước khi đọc UID/layout; đọc lỗi không
  giữ map của core/target trước. Query khi run/flash giữ context đã xác nhận.
- Đổi core/targetIndex rồi inspect sẽ thay toàn bộ map/AP/context. Không gộp RAM
  của hai core và không tự thử mọi AP. Đây là coverage lựa chọn AP theo backend,
  chưa phải nghiệm thu phần cứng nhiều lõi hoặc debug đồng thời nhiều core.
- RAM list phải hữu hạn, tối đa 64 vùng, không zero/wrap/overlap, không đè Flash.
  Vùng RAM sai bị trả `null` mà không phát transaction đọc vào địa chỉ đó.
- Từ 0.8.5, một request được phép đi qua nhiều vùng RAM liền nhau, dù backend
  liệt kê theo thứ tự nào; từng byte vẫn phải thuộc map đã xác nhận. Khoảng trống
  và overrun bị chặn. Áp dụng cả khi attached và dùng context sau đóng phiên GDB.
- Peripheral `0x40000000..0x60000000` và PPB `0xe0000000..0xe0100000` giữ policy
  kiến trúc. Security/bus fault trả lỗi hoặc `null`, không biến thành zero hợp lệ.
- PPB-only không cần đọc UID factory có thể đang clock-gate trong WFI. RAM/bus
  sleep vẫn trả `SLEEP`; core mới không bị áp địa chỉ DBGMCU riêng của F1/F4.
- M4 H7/MP15 dùng địa chỉ DBGMCU trong metadata đã xác nhận; không suy family từ
  tên Cortex-M4. Cả private AP và console identity tránh phép đọc F1/F4 sai địa chỉ.

Cold boot chưa inspect chỉ giữ cửa sổ tương thích F1/F4 sau khi xác nhận đúng
family. Chip mới cần một lần inspect tường minh; đường Live Watch không tự scan,
halt/reset core hoặc ghi RAM để khám phá dung lượng.

Backend attached ADIv6 vẫn dùng AP do backend giữ. Detached DPv3/ADIv6 và multidrop
độc lập chưa triển khai; firmware từ chối thay vì đoán APv2 address. Map chỉ rộng
đến mức driver đã xác nhận; xem giới hạn RAM WBA trong [CONTROLLERS.md](CONTROLLERS.md).

`test_mem_ap_host.py --mutations` chạy toàn bộ `probe_mem_ap.c` với exception engine
BMD thật: RAM ở `0x00000000/0x20000000/0x24000000/0x30000000/0x38000000`, AP1/2/3,
CSW security view, M4 H7/MP15, UID64/96, đổi UID/map/core, sleep/PPB, malformed map và fault.
573 ca gồm đọc xuyên vùng liền nhau, map tối đa 64 vùng, khoảng trống và overrun.
11 mutation gồm ép AP0, mất CSW, dùng cửa sổ cũ, bỏ đối chiếu UID, ép một node RAM
và cho phép nhảy qua khoảng trống phải bị phát hiện.

#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Audit STM32 series against compiled sources, Cortex-M dispatch and strong ELF symbols."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from elftools.elf.elffile import ELFFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--elf', type=Path)
    parser.add_argument('--check', action='store_true', help='Check generated documentation without editing it')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    bmd = root / 'external/blackmagic/src/target'
    catalog = json.loads((root / 'docs/stm32_catalog.json').read_text())
    elf_path = args.elf or root / 'build-vscode/stm32_wifi_probe.elf'
    with elf_path.open('rb') as file:
        symbols = ELFFile(file).get_section_by_name('.symtab')
        strong = {symbol.name for symbol in symbols.iter_symbols()
                  if symbol['st_info']['bind'] == 'STB_GLOBAL' and symbol['st_shndx'] != 'SHN_UNDEF'}
    adapter = (root / 'components/probe_bmd/CMakeLists.txt').read_text()
    dispatch = (root / 'build-vscode/esp-idf/probe_bmd/generated/cortexm_probe.c').read_text()
    def source_path(row):
        return (root / 'components/probe_bmd/targets' if row.get('local') else bmd) / row['source']
    profiles = set(re.findall(r'\{"(STM32\w+)"',
        (root / 'components/probe_debug/port/probe_magic_info.c').read_text()))
    rows = []
    all_probes = set()
    for row in catalog['families']:
        assert row['source'] in adapter, row
        assert re.search(r'\bPROBE\(' + re.escape(row['probe']) + r'\)', dispatch), row
        assert row['probe'] in strong, row
        source = source_path(row).read_text()
        assert re.search(r'\bbool\s+' + re.escape(row['probe']) + r'\(', source), row
        if row['profile']:
            assert row['profile'] in profiles, row
        all_probes.add(row['probe'])
        rows.append({**row, 'driver_in_elf': True, 'dispatch_registered': True,
                     'managed_identity_profile': row['profile'] is not None,
                     'hardware_accepted': bool(row.get('hardware'))})
    linked = {name for name in strong if name.startswith('stm32') and name.endswith('_probe')}
    assert linked == all_probes, f'Uncatalogued/removed linked probes: {linked ^ all_probes}'
    driver_labels = {}
    for source in sorted({row['source'] for row in rows}):
        entry = next(row for row in rows if row['source'] == source)
        driver_labels[source] = sorted({label for label in re.findall(r'"(STM32[^"\n]*)"',
            source_path(entry).read_text()) if '\\n' not in label and label != 'STM32'})
    report = {'date': catalog['date'], 'counting': catalog['counting'],
              'profile_only':catalog.get('profile_only',[]),
              'elf_sha256': hashlib.sha256(elf_path.read_bytes()).hexdigest(),
              'mcu_series_rows': sum(row.get('kind') != 'mpu-core' for row in rows),
              'mpu_core_rows': sum(row.get('kind') == 'mpu-core' for row in rows),
              'strong_probe_functions': sorted(linked), 'uid_family_profiles': len(profiles),
              'managed_profile_rows': sum(row['managed_identity_profile'] for row in rows),
              'hardware_family_rows': sum(row['hardware_accepted'] for row in rows),
              'families': rows, 'driver_label_inventory': driver_labels,
              'missing_or_different_transport': catalog['missing_or_different_transport']}
    output = root / '.cache/system-regression'
    output.mkdir(parents=True, exist_ok=True)
    (output / 'stm32-support.json').write_text(json.dumps(report, indent=2) + '\n')
    hardware_series = '/'.join(row['series'] for row in rows if row['hardware_accepted'])
    lines = ['# Phạm vi STM32 trong firmware', '',
        'Sinh bằng `tools/audit_stm32_support.py` từ catalog, source driver, bảng dispatch và ELF thực.', '',
        f"Ngày {catalog['date']}: **{report['mcu_series_rows']} nhóm MCU/biến thể + {report['mpu_core_rows']} miền lõi MPU**, "
        f"**{len(linked)} hàm probe ST được link mạnh**, **{len(profiles)} profile UID theo family**. "
        'L4/L4+, H7/H7R/S và WB/WB0 được tách hàng; đây không phải số part number và không phải số họ đã nghiệm thu phần cứng.', '',
        f'{hardware_series} đã có board đại diện thật, với model/phiên bản/phép thử ghi trong từng hàng. '
        'Các hàng khác có driver trong binary nhưng chưa có HIL; thiếu board không đồng nghĩa driver bị tắt. '
        'Profile UID/map và thuật toán Flash là các năng lực riêng.', '',
        '| Nhóm | Driver trong ELF | UID/managed identity | Nhánh chip theo backend | Bằng chứng/việc còn thiếu |',
        '|---|---|---|---|---|']
    for row in rows:
        status = row['profile'] or '**Thiếu layout UID**'
        if row.get('client_metadata_required'): status += ' / identity-v1 client'
        if row.get('uid_bits')==64: status += ' / UID64'
        if row.get('uid_only'): status += ' / chỉ đọc UID'
        notes = '; '.join(filter(None, (row.get('hardware'), row.get('note')))) or 'Chưa có phần cứng; chưa nghiệm thu thuật toán Flash trên silicon'
        lines.append(f"| {row['series']} | `{row['source']}` / `{row['probe']}` | {status} | {row['examples']} | {notes} |")
    lines += ['', '## Nhóm còn thiếu hoặc cần giao diện khác', '', '| Nhóm | Khoảng trống |', '|---|---|']
    lines += [f"| {row['series']} | {row['reason']} |" for row in catalog['missing_or_different_transport']]
    lines += ['', 'Firmware 0.8.4 thêm driver WBA2/5/6 và WL3. Từ 0.9.0 đã thử [WBA6 2 MiB trên mạch thật](WBA6_0_9_0_ACCEPTANCE.md). WBA2/5 và WL3 mới thử bằng mô hình thanh ghi. [Phạm vi controller](CONTROLLERS.md) ghi giới hạn RAM, bảo vệ và bank. N6 được bỏ qua theo yêu cầu người dùng.', '',
        '## UID mới và client', '',
        'Firmware 0.8.3 bổ sung U0/U3/L5/H7R/S/WB0, WBA/WL3 và UID-only MP15. Chọn `monitor magic_info identity-v1` chỉ khi client đã dùng trường `identity` để tạo guard địa chỉ/độ rộng/encoding và chấp nhận UID64 thật. `monitor magic_info` mặc định chặn nạp các profile cần client mới bằng `identity_metadata_client_required`; F1/F4 thông thường giữ tương thích 0.8.2.', '',
        'WB0/WL3 dùng `stm32-u32-words64-hex` với 16 ký tự, không đệm thành UID96. MP15 có UID nhưng không được công bố khả năng nạp NAND/eMMC hoặc external Flash chỉ vì đọc được UID.', '',
        '[Bàn giao extension 0.8.3](UID_PROFILE_PROTOCOL.md) ghi địa chỉ/width/encoding và hợp đồng parser/RSP/guard/backup; [nghiệm thu F401](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4/01_source/docs/FIRMWARE_0_8_3_ACCEPTANCE.md) ghi kết quả tích hợp VSIX 0.8.3. WB0 backend hiện chọn AP part 0x01e (chủ yếu WB06/07); profile UID WB05/WB09 không đồng nghĩa tất cả nhánh Flash đã có.']
    lines += ['', '## Giới hạn dùng chung cần giải quyết theo cơ chế', '',
        '- Managed flash STM32 yêu cầu identity/map/signature và client guards hợp lệ. Extension 0.8.3 hỗ trợ descriptor/UID64; client legacy bị chặn ở profile cần metadata mới. MP15 không có internal Flash và tiếp tục can_flash=false.',
        '- `target` console vẫn nhận dạng F1/F4; `monitor magic_info identity-v1` là đường metadata đa family và ghi nhớ RAM/AP/UID cho Live Watch.',
        '- Live Watch dùng RAM map của target đang chọn; sau detach dùng bản sao map và APSEL/CSW đã xác nhận, đối chiếu CPUID/device/UID trước mỗi batch system-bus. Đổi chip cần inspect lại. PPB vẫn dùng được khi factory UID bị clock-gate trong sleep.',
        '- AP riêng chỉ ADIv5 single-drop. ADIv6 dùng được khi backend đang giữ target/AP; sau detach không đoán địa chỉ APv2. Multidrop độc lập chưa triển khai.',
        '- Cold boot chưa inspect chỉ giữ đường tương thích F1/F4. RAM AXI/DTCM/alias dùng map, peripheral `0x40000000..0x60000000` và PPB `0xe0000000..0xe0100000`; không tự scan/halt để tìm map và không coi vùng security bị chặn là zero hợp lệ.',
        '- Có coverage host hai bank/bank swap/WRP/RDP/TZEN/ECC và đổi AP/map/UID. Đây chưa phải HIL nhiều lõi/TrustZone hay thuật toán external Flash. Không tự mở bảo vệ, sửa option byte hoặc mass erase.',
        '- Tên nhánh trong bảng lấy từ backend được ghim, không suy ra hỗ trợ mọi SKU/revision mới của cùng tên family. `driver_label_inventory` trong JSON liệt kê các nhãn driver thực.',
        '- Mỗi nhánh mới phải có kiểm thử tự động chạy mã production; board đại diện bổ sung bằng chứng điện/timing/silicon khi có. Đánh dấu HIL theo model/phép thử, không dùng danh sách board làm whitelist sản phẩm.', '',
        '## Nguồn và tái lập', '',
        '- [Danh mục MCU STM32 của ST](' + catalog['sources'][0] + ') dùng đối chiếu nhóm sản phẩm; firmware coverage do source/ELF quyết định.',
        '- [ST-LINK/V2 của ST](' + catalog['sources'][1] + ') phân biệt SWD/JTAG cho STM32 và SWIM cho STM8; thêm một bảng UID không tạo ra giao diện vật lý còn thiếu.',
        '- `docs/stm32_catalog.json`: ma trận được quản lý; script dừng nếu source/dispatch/ELF lệch catalog.',
        '- `.cache/system-regression/stm32-support.json`: hash ELF, strong symbols, profile và nhãn driver để audit.', '',
        '```powershell', '.\\.tooling\\python-env\\Scripts\\python.exe .\\tools\\audit_stm32_support.py', '```', '']
    text = '\n'.join(lines)
    document = root / 'docs/STM32_SUPPORT.md'
    if args.check:
        assert document.read_text(encoding='utf-8') == text, 'Regenerate STM32_SUPPORT.md from the catalog'
    else:
        document.write_text(text, encoding='utf-8')
    print(f"PASS STM32 inventory: {report['mcu_series_rows']} MCU groups + {report['mpu_core_rows']} MPU core, "
          f"{len(linked)} strong probes, {len(profiles)} UID profiles; representative HIL on {hardware_series}")


if __name__ == '__main__':
    main()

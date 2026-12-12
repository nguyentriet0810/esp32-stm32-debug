#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check/regenerate controller register facts from SHA-pinned official ST CMSIS headers."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from update_uid_sources import numeric_macros


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    document = root / 'docs/controller_sources.json'
    data = json.loads(document.read_text())
    for source in data['primary_hal_sources']:
        raw = (root / '.cache/controllers' / (source['family'] + '-' + Path(source['path']).name)).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == source['sha256'], source['path']
    facts = {}
    for row in data['devices']:
        raw = (root / '.cache/uid-profiles' / row['family'] / 'Include' / row['header']).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == row['sha256'], row['header']
        text = raw.decode()
        names = list(row['macros'])
        if row['family'] == 'wba':
            doubleword = bool(re.search(r'^#define\s+FLASH_DOUBLEWORD_SUPPORT\b', text, re.M))
            assert row['page_bytes'] == (4096 if doubleword else 8192), row['header']
            assert row['write_bytes'] == (8 if doubleword else 16), row['header']
            names += ['FLASH_ECCR_ECCD']
            if '#define FLASH_OPTR_TZEN ' in text:
                names += ['FLASH_OPTR_TZEN']
            if row['part'] == 0x4b0:
                names += ['FLASH_NSCR1_BKER']
            values, trace = numeric_macros(text, names)
            for key, macro in {'REG': 'FLASH_R_BASE_NS', 'STATUS_BUSY': 'FLASH_NSSR_BSY',
                               'STATUS_WDW': 'FLASH_NSSR_WDW', 'LOCK': 'FLASH_NSCR1_LOCK',
                               'ECC_UNCORRECTABLE': 'FLASH_ECCR_ECCD'}.items():
                facts.setdefault('WBA_' + key, values[macro])
                assert facts['WBA_' + key] == values[macro]
            if 'FLASH_OPTR_TZEN' in values:
                facts['WBA_TZEN'] = values['FLASH_OPTR_TZEN']
            for member, key in {'NSKEYR': 'KEY', 'NSSR': 'STATUS', 'NSCR1': 'CONTROL',
                                'OPTR': 'OPTIONS', 'ECCR': 'ECC', 'WRP(?:1)?AR': 'WRP'}.items():
                match = re.search(r'uint32_t\s+' + member + r';[^\n]*Address offset:\s*(0x[\da-fA-F]+)', text)
                assert match, (row['header'], member)
                address = values['FLASH_R_BASE_NS'] + int(match[1], 16)
                facts.setdefault('WBA_' + key, address)
                assert facts['WBA_' + key] == address
            if row['part'] == 0x4b0:
                facts['WBA_DUAL'] = values['FLASH_OPTR_DUAL_BANK']
                facts['WBA_SWAP'] = values['FLASH_OPTR_SWAP_BANK']
        else:
            names += ['FLASH_FLASH_SIZE_SWD_DISABLE', 'FLASH_FLASH_SIZE_FLASH_SECURE', 'FLASH_FLASH_SIZE_RAM_SIZE']
            values, trace = numeric_macros(text, names)
            for member, key in {'COMMAND': 'COMMAND', 'IRQRAW': 'IRQRAW', 'SIZE': 'SIZE',
                                'ADDRESS': 'ADDRESS', 'DATA0': 'DATA'}.items():
                match = re.search(r'uint32_t\s+' + member + r';[^\n]*\(@\s*(0x[\da-fA-F]+)\)', text)
                assert match, (row['header'], member)
                base, _ = numeric_macros(text, ['FLASH_R_BASE'])
                address = base['FLASH_R_BASE'] + int(match[1], 16)
                facts.setdefault('WL3_' + key, address)
                assert facts['WL3_' + key] == address
            facts['WL3_PROTECTION'] = values['FLASH_FLASH_SIZE_SWD_DISABLE'] | values['FLASH_FLASH_SIZE_FLASH_SECURE']
            facts['WL3_RAM32'] = values['FLASH_FLASH_SIZE_RAM_SIZE']
        if args.write:
            row['macros'], row['macro_chain'] = values, trace
        else:
            assert row['macros'] == values and row['macro_chain'] == trace, row['header']
    if args.write:
        data['register_facts'] = facts
        document.write_text(json.dumps(data, indent=2) + '\n')
    else:
        assert data['register_facts'] == facts
    print('PASS pinned controller register facts:', len(data['devices']), 'ST headers')


if __name__ == '__main__':
    main()

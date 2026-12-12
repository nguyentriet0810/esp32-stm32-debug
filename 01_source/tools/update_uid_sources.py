#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Record numeric UID facts from pinned official ST headers (offline cache or explicit refresh).

The ordinary regression gate reads the checked-in facts and never accesses the network.
"""
import argparse
import ast
import hashlib
import json
from pathlib import Path
import re
import urllib.request


def numeric_macros(text, requested):
    definitions = {}
    for name, expression in re.findall(r'^#define\s+(\w+)\s+([^\n]+)', text, re.M):
        expression = expression.split('/*')[0].strip()
        definitions.setdefault(name, expression)
    trace = {}
    def value(name, depth=0):
        assert depth < 16 and name in definitions, name
        expression = definitions[name]
        trace[name] = expression
        expression = re.sub(r'\((?:u?int(?:8|16|32|64)_t)\)', '', expression)
        expression = re.sub(r'(0x[0-9a-fA-F]+|\b\d+)[uUlL]+\b', r'\1', expression)
        for token in set(re.findall(r'\b[A-Za-z_]\w*\b', expression)):
            expression = re.sub(r'\b' + re.escape(token) + r'\b', str(value(token, depth+1)), expression)
        node = ast.parse(expression, mode='eval')
        def evaluate(item):
            if isinstance(item, ast.Expression): return evaluate(item.body)
            if isinstance(item, ast.Constant) and isinstance(item.value, int): return item.value
            if isinstance(item, ast.BinOp):
                a, b = evaluate(item.left), evaluate(item.right)
                if isinstance(item.op, ast.Add): return a+b
                if isinstance(item.op, ast.Sub): return a-b
                if isinstance(item.op, ast.LShift): return a << b
            raise ValueError('Unsupported ST constant expression: ' + expression)
        return evaluate(node)
    return {name: value(name) for name in requested}, trace


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--refresh', action='store_true', help='Download only the already pinned header URLs')
    parser.add_argument('--write', action='store_true', help='Write fixture after reviewing the cached official headers')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    cache = root / '.cache/uid-profiles'
    document = root / 'docs/uid_sources.json'
    existing = json.loads(document.read_text()) if document.exists() else None
    if args.refresh and existing:
        for row in existing['devices']:
            target = cache / row['family'] / 'Include' / row['header']
            target.parent.mkdir(parents=True,exist_ok=True)
            with urllib.request.urlopen(row['url'],timeout=45) as response: raw=response.read()
            assert hashlib.sha256(raw).hexdigest()==row['sha256'], row['url']
            target.write_bytes(raw)
            if row['family']!='mp15':
                parts=row['url'].split('/')
                metadata={'family':row['family'],'repository':'/'.join(parts[3:5]),'commit':row['commit']}
                (cache/(row['family']+'-repository.json')).write_text(json.dumps(metadata)+'\n')
    rows = []
    for family in ('u0', 'u3', 'l5', 'h7rs', 'wb0', 'wba', 'wl3'):
        repository = json.loads((cache / (family + '-repository.json')).read_text())
        for file in sorted((cache / family / 'Include').glob('*.h')):
            if file.stem.endswith('xx') and file.name in ('stm32u0xx.h','stm32u3xx.h','stm32l5xx.h','stm32h7rsxx.h','stm32wbaxx.h','stm32wb0x.h'):
                continue
            relative = 'Include/' + file.name
            url = f"https://raw.githubusercontent.com/{repository['repository']}/{repository['commit']}/{relative}"
            if args.refresh and not existing:
                with urllib.request.urlopen(url, timeout=45) as response: file.write_bytes(response.read())
            raw = file.read_bytes(); text = raw.decode()
            bits = 64 if family in ('wb0', 'wl3') else 96
            uid_macro = 'UID64_BASE' if bits == 64 else 'UID_BASE'
            if not re.search(r'^#define\s+' + uid_macro + r'\s', text, re.M): continue
            names = [uid_macro]
            names += ['DEV_ID_BASE'] if bits == 64 else ['DBGMCU_BASE']
            names += ['FLASH_SIZE'] if family == 'h7rs' else ['FLASHSIZE_BASE']
            if family == 'wb0': names += ['NVM_BASE']
            if family == 'wl3': names += ['FLASH_BASE']
            values, trace = numeric_macros(text, names)
            rows.append({'family':family,'header':file.name,'url':url,
                'sha256':hashlib.sha256(raw).hexdigest(),'commit':repository['commit'],
                'uid_bits':bits,'uid_address':values[uid_macro],
                'device_address':values['DEV_ID_BASE' if bits==64 else 'DBGMCU_BASE'],
                'flash_size_address':values.get('FLASHSIZE_BASE',0),
                'size_width':0 if family=='h7rs' else (4 if bits==64 else 2),
                'encoding':'fixed-64k' if family=='h7rs' else ('words-minus-one' if bits==64 else 'kib'),
                'flash_start':values.get('NVM_BASE', values.get('FLASH_BASE',0x08000000)),
                'fixed_flash_kib':values.get('FLASH_SIZE',0)//1024,'macro_chain':trace})
    if existing:
        for row in existing['devices']:
            if row['family']=='mp15':
                file=cache/'mp15/Include'/row['header']
                if not file.exists(): file=cache/'mp15-pinned.h'
                raw=file.read_bytes()
                assert hashlib.sha256(raw).hexdigest()==row['sha256']
                values,_=numeric_macros(raw.decode(),('UID_BASE','DV_BASE'))
                assert values['UID_BASE']==row['uid_address'] and values['DV_BASE']==row['device_address']
                rows.append(row)
    report={'date':'2026-12-11','provenance':'Official ST CMSIS headers at the pinned commits; values evaluated independently of firmware tables',
            'devices':rows}
    if args.write: document.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    else: assert json.loads(document.read_text()) == report, 'Source facts differ; review before --write'
    print(f'PASS pinned ST UID source facts: {len(rows)} headers')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Execute pinned production H5/C5 sector/bank callbacks and status handling, without hardware.

This covers callback command generation, not the probe's full SKU map or silicon security.
"""
import argparse
from pathlib import Path
import re
import shutil
import subprocess
from test_f4_geometry_host import function


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cc', default='gcc')
    parser.add_argument('--mutations', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    out = root / '.cache/h5-controller-tests'
    out.mkdir(parents=True, exist_ok=True)
    cc = shutil.which(args.cc)
    assert cc
    source = (root / 'external/blackmagic/src/target/stm32h5.c').read_text()
    names = ('stm32h5_flash_wait_complete', 'stm32h5_enter_flash_mode',
             'stm32h5_exit_flash_mode', 'stm32h5_flash_erase', 'stm32h5_flash_write')
    extracted = '\n'.join(re.findall(r'^#define\s+[^\n]+', source, re.M)) + '\n'
    extracted += '\n'.join(function(source, name) for name in names)
    header = out / 'h5_callbacks.inc'
    def run(text, label, failing=False):
        header.write_text(text)
        exe = out / (label + '.exe')
        subprocess.run([cc, '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-Wshadow',
                        '-Wstrict-prototypes', '-Wmissing-prototypes', '-pedantic',
                        '-I', str(out), str(root / 'tests/h5_controller_test.c'), '-o', str(exe)], check=True)
        result = subprocess.run([str(exe)], capture_output=True, text=True)
        if failing:
            assert result.returncode != 0 and 'Assertion failed' in result.stderr, label
            print('PASS regression rejects mutation:', label)
        else:
            assert result.returncode == 0, result.stderr
            print(result.stdout.strip())
    run(extracted, 'h5-controller')
    if args.mutations:
        mutations = {
            'h5-forced-bank1': ('flash->bank_and_sector_count & STM32H5_FLASH_BANK_MASK', 'flash->bank_and_sector_count & 0U'),
            'h5-ignored-protection-error': ('return !(status & STM32H5_FPEC_STATUS_ERROR_MASK);', 'return true;')}
        for name, (before, after) in mutations.items():
            assert before in extracted, name
            run(extracted.replace(before, after, 1), name, True)
    header.write_text(extracted)


if __name__ == '__main__':
    main()

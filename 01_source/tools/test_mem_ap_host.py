#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Exercise production MEM-AP and BMD exceptions with a controlled AP, without hardware."""
import argparse
from pathlib import Path
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cc', default='gcc')
    parser.add_argument('--mutations', action='store_true', help='Require historical bug mutations to fail')
    args = parser.parse_args()
    cc = shutil.which(args.cc)
    assert cc, 'Host compiler not found'
    root = Path(__file__).resolve().parents[1]
    out = root / '.cache/mem_ap_tests'
    include = out / 'include'
    include.mkdir(parents=True, exist_ok=True)
    for name in ('esp_log.h', 'probe_port.h', 'general.h', 'adiv5.h', 'adi.h', 'cortex.h',
                 'cortexm.h', 'target_internal.h', 'gdb_main.h', 'probe_diagnostics.h'):
        (include / name).write_text('#include "mem_ap_backend.h"\n')
    component = root / 'components/probe_debug'
    bmd = root / 'external/blackmagic/src'
    executable = out / 'mem_ap_test.exe'
    exception_object = out / 'exception.o'
    subprocess.run([cc, '-std=c11', '-Wall', '-Wextra', '-Werror', '-I', str(include),
                    '-I', str(root / 'tests'), '-I', str(component / 'include'),
                    '-I', str(bmd / 'include'), '-c', str(bmd / 'exception.c'),
                    '-o', str(exception_object)], check=True)
    command = [cc, '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-Wconversion',
                    '-Wsign-conversion', '-Wshadow', '-Wstrict-prototypes', '-Wmissing-prototypes',
                    '-pedantic', '-DPROBE_PORT_H', '-I', str(include), '-I', str(root / 'tests'),
                    '-I', str(component / 'include'), '-I', str(component / 'port'),
                    '-I', str(root / 'components/probe_bmd/port'), '-I', str(bmd / 'include'),
                    str(component / 'port/probe_mem_ap.c'), str(component / 'port/probe_target_model.c'),
                    str(exception_object), str(root / 'tests/mem_ap_test.c'), '-o', str(executable)]
    subprocess.run(command, check=True)
    subprocess.run([str(executable)], check=True)
    if args.mutations:
        original = (component / 'port/probe_mem_ap.c').read_text()
        mutations = {
            'unguarded-f4-sleep': ('if (stm32 && memory_debug_sleeping(ap))',
                'if (stm32 && ((adi_mem_read32(ap, CORTEXM_CPUID) & 0xff00fff0U) != 0x4100c240U) && memory_debug_sleeping(ap))'),
            'lost-wait-fault': ('const bool transport_fault = ap->dp->fault != 0U;',
                'const bool transport_fault = false;'),
            'missing-post-read-sleep': ('if ((result == PROBE_MEMORY_OK) && memory_sleep_unavailable(ap, batch))',
                'if (false && (result == PROBE_MEMORY_OK) && memory_sleep_unavailable(ap, batch))'),
            'fixed-ram-aperture': ('if (!memory_copy_map(cur_target, active, &count))',
                'if (address >= 0x24000000U || !memory_copy_map(cur_target, active, &count))'),
            'forced-ap0': ('memory_ap.apsel = remembered.valid ? remembered.apsel : 0U;',
                'memory_ap.apsel = 0U;'),
            'lost-security-view': ('memory_ap.csw = remembered.csw;',
                'memory_ap.csw = 0x23000000U;'),
            'ignored-hotplug-uid': ('valid = adi_mem_read32(ap, remembered.uid_address + word * 4U) == expected;',
                'valid = (adi_mem_read32(ap, remembered.uid_address + word * 4U) | expected) != 0U;'),
            'stale-inspection-context': ('remembered.valid = false;',
                'remembered.valid = remembered.valid;'),
            'legacy-m4-dbgmcu-on-mapped-ap': ('if (remembered.valid)\n        {\n            /* M4 also exists',
                'if (false && remembered.valid)\n        {\n            /* M4 also exists'),
            'single-ram-node-only': ('cursor = next;', 'return false;'),
            'bridge-ram-gap': ('if (cursor == next)\n            return false;',
                'if (cursor == next)\n            return true;')}
        for name, (before, after) in mutations.items():
            assert before in original, name
            file = out / (name + '.c')
            file.write_text(original.replace(before, after, 1))
            mutant_command = [str(file) if item == str(component / 'port/probe_mem_ap.c') else item
                              for item in command]
            mutant = out / (name + '.exe')
            mutant_command[-1] = str(mutant)
            subprocess.run(mutant_command, check=True)
            result = subprocess.run([str(mutant)], capture_output=True, text=True)
            assert result.returncode != 0 and 'Assertion failed' in result.stderr, name
            (out / (name + '.log')).write_text(result.stderr)
            print('PASS regression rejects mutation:', name)


if __name__ == '__main__':
    main()

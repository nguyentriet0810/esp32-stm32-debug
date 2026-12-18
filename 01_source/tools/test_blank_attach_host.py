#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Run the generated Cortex-M halt poll against a controlled SWD register model."""
import argparse
from pathlib import Path
import subprocess

from test_session_host import function


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cc', default='gcc')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    backend = root / 'external/blackmagic/src/target'
    component = root / 'components/probe_bmd'
    out = root / '.cache/blank-attach-tests'
    out.mkdir(parents=True, exist_ok=True)
    generated = out / 'cortexm_probe.c'
    subprocess.run(['cmake', f'-Dprobe_cortexm_input={backend.as_posix()}/cortexm.c',
                    f'-Dprobe_cortexm_output={generated.as_posix()}', '-P',
                    str(component / 'cortexm_source.cmake')], check=True)
    source = generated.read_text()
    assert '#include "probe_stm32_attach.h"' in source
    poll = function(source, 'cortexm_halt_poll')
    assert poll.index('CORTEXM_DHCSR_S_HALT') < poll.index('probe_stm32_attach_fault')
    assert poll.index('probe_stm32_attach_fault') < poll.index('cortexm_fault_unwind')
    (out / 'halt_poll.inc').write_text(poll + '\n')
    exe = out / 'blank_attach.exe'
    subprocess.run([args.cc, '-std=c11', '-Wall', '-Wextra', '-Werror',
                    '-I', str(component / 'port'), '-I', str(out),
                    str(root / 'tests/blank_attach_test.c'), '-o', str(exe)], check=True)
    subprocess.run([str(exe)], check=True)


if __name__ == '__main__':
    main()

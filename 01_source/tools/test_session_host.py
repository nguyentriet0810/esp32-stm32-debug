#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Test exact production session/mailbox functions with controlled ACK/FIN/RTOS timing."""
import argparse
from pathlib import Path
import shutil
import subprocess


def function(source, name):
    import re
    match = re.search(r'^([^\n;]*\b' + re.escape(name) + r'\([^;]*?\))\s*\{', source, re.M)
    assert match, f'Production function missing: {name}'
    depth = 1
    end = match.end()
    while depth:
        depth += (source[end] == '{') - (source[end] == '}')
        end += 1
    return source[match.start():end]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cc', default='gcc')
    parser.add_argument('--mutations', action='store_true', help='Require lifecycle bug mutations to fail')
    args = parser.parse_args()
    cc = shutil.which(args.cc)
    assert cc, 'Host compiler not found'
    root = Path(__file__).resolve().parents[1]
    source = (root / 'components/probe_debug/probe_debug.c').read_text()
    out = root / '.cache/session_tests'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'esp_err.h').write_text('#include "session_backend.h"\n')
    (out / 'general.h').write_text('#include "session_backend.h"\n')
    names = ('debug_disconnect', 'debug_receive', 'gdb_if_init', 'gdb_if_getchar',
             'gdb_if_getchar_to', 'gdb_if_flush', 'gdb_if_putchar', 'debug_poll',
             'debug_listener', 'debug_owner', 'debug_live_process', 'debug_live_submit',
             'probe_debug_live_read', 'probe_debug_target_info',
             'probe_debug_configuration_lock', 'probe_debug_configuration_unlock')
    declarations = source[source.index('typedef struct'):source.index('static void debug_disconnect')]
    extracted = '#include "session_backend.h"\n#include "probe_debug.h"\n' + declarations + '\n'
    extracted += '\n'.join(function(source, name) for name in names)
    (out / 'session_under_test.inc').write_text(extracted)
    executable = out / 'session_test.exe'
    bmd = root / 'external/blackmagic/src'
    exception_object = out / 'exception.o'
    includes = ['-I', str(out), '-I', str(root / 'tests'),
                '-I', str(root / 'components/probe_debug/include'), '-I', str(bmd / 'include')]
    subprocess.run([cc, '-std=c11', '-Wall', '-Wextra', '-Werror', *includes,
                    '-c', str(bmd / 'exception.c'), '-o', str(exception_object)], check=True)
    # No source algorithm is reimplemented in the fixture; only RTOS/socket/AP boundaries are fake.
    command = [cc, '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-Wconversion',
                    '-Wsign-conversion', '-Wshadow', '-Wstrict-prototypes', '-Wmissing-prototypes',
                    '-pedantic', *includes, str(root / 'tests/session_test.c'),
                    str(exception_object), '-o', str(executable)]
    subprocess.run(command, check=True)
    subprocess.run([str(executable)], check=True)
    if args.mutations:
        mutations = {
            'control-reply-fin-race': ('detaching || (cur_target == NULL)', 'detaching'),
            'missing-bounded-handoff': ('if (!reserved && atomic_load(&debug_handoff_pending))',
                'if (false && !reserved && atomic_load(&debug_handoff_pending))'),
            'short-reconnect-window': ('INT64_C(200000)', 'INT64_C(50000)'),
            'late-owner-work': ('esp_timer_get_time() > live_deadline_us', 'false'),
            'read-during-flash': ('((cur_target != NULL) && cur_target->flash_mode)', 'false')}
        try:
            for name, (before, after) in mutations.items():
                assert before in extracted, name
                (out / 'session_under_test.inc').write_text(extracted.replace(before, after, 1))
                mutant = out / (name + '.exe')
                subprocess.run([*command[:-1], str(mutant)], check=True)
                result = subprocess.run([str(mutant)], capture_output=True, text=True)
                assert result.returncode != 0 and 'Assertion failed' in result.stderr, name
                (out / (name + '.log')).write_text(result.stderr)
                print('PASS regression rejects mutation:', name)
        finally:
            (out / 'session_under_test.inc').write_text(extracted)


if __name__ == '__main__':
    main()

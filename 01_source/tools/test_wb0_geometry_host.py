#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check actual generated WB0 map/controller address translation against official NVM_BASE."""
import argparse
from pathlib import Path
import re
import shutil
import subprocess
from test_session_host import function


def main():
    parser=argparse.ArgumentParser(description=__doc__); parser.add_argument('--cc',default='gcc')
    args=parser.parse_args(); root=Path(__file__).resolve().parents[1]
    out=root/'.cache/wb0_geometry_tests'; out.mkdir(parents=True,exist_ok=True)
    source=root/'external/blackmagic/src/target/stm32wb0.c'
    adapted=out/'stm32wb0_probe.c'; generator=root/'components/probe_bmd/wb0_source.cmake'
    cmake=shutil.which('cmake'); cc=shutil.which(args.cc); assert cmake and cc
    subprocess.run([cmake,f'-Dprobe_wb0_input={source.as_posix()}',f'-Dprobe_wb0_output={adapted.as_posix()}',
                    '-P',str(generator)],check=True)
    text=adapted.read_text()
    constants='\n'.join(re.findall(r'^#define\s+\w+\s+[^\n]+',text,re.M))
    names=('stm32wb0_add_flash','stm32wb0_ram_size','stm32wb0_probe','stm32wb0_flash_erase','stm32wb0_flash_write')
    (out/'wb0_under_test.inc').write_text(constants+'\n'+'\n'.join(function(text,name) for name in names)+'\n')
    exe=out/'wb0_geometry_test.exe'
    command=[cc,'-std=c11','-Wall','-Wextra','-Werror','-Wconversion','-Wsign-conversion','-Wshadow',
             '-Wstrict-prototypes','-Wmissing-prototypes','-pedantic','-I',str(out),
             str(root/'tests/wb0_geometry_test.c'),'-o',str(exe)]
    subprocess.run(command,check=True); subprocess.run([str(exe)],check=True)
    (out/'wb0_under_test.inc').write_text((out/'wb0_under_test.inc').read_text().replace('0x10040000U','0x10000000U',1))
    mutant=out/'wrong-rom-base.exe'; subprocess.run([*command[:-1],str(mutant)],check=True)
    failed=subprocess.run([str(mutant)],capture_output=True,text=True)
    assert failed.returncode!=0 and 'Assertion failed' in failed.stderr
    (out/'wrong-rom-base.log').write_text(failed.stderr)
    (out/'wb0_under_test.inc').write_text(constants+'\n'+'\n'.join(function(text,name) for name in names)+'\n')
    changed=out/'changed-upstream.c'; changed.write_text(source.read_text().replace('STM32WB0_FLASH_BANK_BASE','CHANGED_BASE'))
    rejected=subprocess.run([cmake,f'-Dprobe_wb0_input={changed.as_posix()}',f'-Dprobe_wb0_output={adapted.as_posix()}',
                             '-P',str(generator)],capture_output=True,text=True)
    assert rejected.returncode!=0 and 'anchor missing' in rejected.stderr
    print('PASS WB0 regression rejects ROM-base mutation and upstream drift')


if __name__=='__main__':main()

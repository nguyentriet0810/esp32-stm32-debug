#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check new UID profiles against independent official ST header facts and real client behavior."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cc',default='gcc')
    parser.add_argument('--mutations',action='store_true')
    args=parser.parse_args(); cc=shutil.which(args.cc); assert cc
    root=Path(__file__).resolve().parents[1]; out=root/'.cache/uid_profile_tests'
    include=out/'include'; include.mkdir(parents=True,exist_ok=True)
    for name in ('probe_debug.h','esp_app_desc.h','general.h','exception.h','gdb_main.h',
                 'gdb_packet.h','target_internal.h','cortexm.h'):
        (include/name).write_text('#include "monitor_backend.h"\n')
    rows=json.loads((root/'docs/uid_sources.json').read_text())['devices']
    cases=[]
    for row in rows:
        driver=row['header'].removesuffix('.h').replace('xx','').upper()
        part=0x4590 if row['family']=='u0' and '031' in row['header'] else (0x4890 if row['family']=='u0' else (0x485 if row['family']=='h7rs' else 0))
        encoding={'kib':'PROBE_SIGNATURE_KIB','words-minus-one':'PROBE_SIGNATURE_WORDS_MINUS_ONE','fixed-64k':'PROBE_SIGNATURE_FIXED_64K','none':'PROBE_SIGNATURE_NONE'}[row['encoding']]
        cases.append(f'{{"{driver}",{part}U,{row["device_address"]}U,{row["flash_size_address"]}U,{row["uid_address"]}U,{row["flash_start"]}U,{row["uid_bits"]//32}U,{row["size_width"]}U,{encoding}}}')
    (out/'uid_source_cases.inc').write_text('static const source_case_t source_cases[]={\n'+',\n'.join(cases)+'\n};\n')
    component=root/'components/probe_debug'; exe=out/'uid_profiles_test.exe'
    command=[cc,'-std=c11','-Wall','-Wextra','-Werror','-Wconversion','-Wsign-conversion','-Wshadow',
        '-Wstrict-prototypes','-Wmissing-prototypes','-pedantic','-I',str(include),'-I',str(out),'-I',str(root/'tests'),
        '-I',str(component/'include'),'-I',str(component/'port'),'-I',str(root/'components/probe_bmd/port'),
        str(component/'port/probe_target_model.c'),str(component/'port/probe_magic_info.c'),str(component/'port/probe_monitor.c'),
        str(root/'tests/uid_profiles_test.c'),'-o',str(exe)]
    subprocess.run(command,check=True)
    result=subprocess.run([str(exe)],capture_output=True,text=True)
    (out/'responses.log').write_text(result.stdout)
    assert result.returncode==0,result.stderr
    extension=Path(os.environ.get('MAGIC_EXTENSION_ROOT',root.parent/'04_extension_for_vscode'))
    subprocess.run(['node',str(root/'tools/test_uid_client.cjs'),str(out/'responses.log'),str(extension)],check=True)
    print(result.stdout.splitlines()[-1])
    if args.mutations:
        mutations=[('uid64-overread','probe_monitor.c','word < profile->uid_words','word < 3U'),
                   ('wba2-wrong-layout','probe_magic_info.c','0x0bf8d700U','0x0bf90700U'),
                   ('unsafe-legacy-client','probe_monitor.c','!metadata_client &&','false && !metadata_client &&'),
                   ('truncated-console-json','probe_monitor.c','monitor_send_output();','(void)monitor_send_output; gdb_out(monitor_output);')]
        for name,file,before,after in mutations:
            source=component/'port'/file; text=source.read_text(); assert before in text,name
            copy=out/(name+'.c'); copy.write_text(text.replace(before,after,1))
            mutant=out/(name+'.exe')
            mutate=[str(copy) if item==str(source) else item for item in command]
            mutate[-1]=str(mutant); subprocess.run(mutate,check=True)
            failed=subprocess.run([str(mutant)],capture_output=True,text=True)
            assert failed.returncode!=0 and 'Assertion failed' in failed.stderr,name
            (out/(name+'.log')).write_text(failed.stderr)
            print('PASS regression rejects mutation:',name)


if __name__=='__main__':main()

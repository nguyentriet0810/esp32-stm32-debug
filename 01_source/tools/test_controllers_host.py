#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Compile full production WBA/WL3 controllers against independent ST facts/register model."""
import argparse,json,shutil,subprocess
from pathlib import Path
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cc',default='gcc');p.add_argument('--mutations',action='store_true');a=p.parse_args()
    root=Path(__file__).resolve().parents[1];out=root/'.cache/controller-tests';include=out/'include';include.mkdir(parents=True,exist_ok=True)
    for name in ('general.h','target.h','target_internal.h','cortex.h'):(include/name).write_text('#include "controller_backend.h"\n')
    facts=json.loads((root/'docs/controller_sources.json').read_text());rows=facts['devices']
    cases=[f'{{"{r["header"]}",{r["part"]}U,{r["flash_start"]}U,{r["size_address"]}U,{r["page_bytes"]}U,{r["write_bytes"]}U}}' for r in rows]
    layouts=['{'+','.join(str(row[key])+'U' for key in ('kib','sram1_bytes','sram2_start','sram2_bytes','bank2_start'))+'}' for row in facts['manual_layouts']]
    constants=[f'#define FACT_{name} {value}U' for name,value in facts['register_facts'].items()]
    (out/'controller_cases.inc').write_text('\n'.join(constants)+'\nstatic const source_case_s controller_cases[]={\n'+',\n'.join(cases)+'\n};\nstatic const manual_case_s manual_layouts[]={\n'+',\n'.join(layouts)+'\n};\n')
    cc=shutil.which(a.cc);assert cc
    bmd=root/'external/blackmagic/src';obj=out/'exception.o';exe=out/'controllers.exe'
    flags=[cc,'-std=c11','-O1','-Wall','-Wextra','-Werror','-I',str(include),'-I',str(root/'tests'),'-I',str(bmd/'include')]
    subprocess.run([*flags,'-c',str(bmd/'exception.c'),'-o',str(obj)],check=True)
    strict=['-Wconversion','-Wsign-conversion','-Wshadow','-Wstrict-prototypes','-Wmissing-prototypes','-pedantic','-I',str(out),'-I',str(root/'components/probe_bmd/port'),'-I',str(root/'components/probe_bmd/targets')]
    source=root/'tests/controllers_test.c'
    subprocess.run([*flags,*strict,str(source),str(obj),'-o',str(exe)],check=True)
    subprocess.run([str(exe)],check=True)
    if a.mutations:
        mutations={
            'wrong-bank-swap':('wba','bank ^= 1U;','bank ^= 0U;'),
            'wrong-wl3-status-register':('wl3','#define WL3_IRQRAW 0x40001010U','#define WL3_IRQRAW 0x40001008U'),
            'trustzone-write-advertised':('wba','if ((options & 0xffU) != 0xaaU || (options & WBA_TZEN) != 0U)','if ((options & 0xffU) != 0xaaU)'),
            'missing-ecc-guard':('wba','(ecc & 0x80000000U) != 0U','(ecc & 0U) != 0U')}
        mutations['inflated-wba6-sram']=('wba','kib == 2048U ? 0x70000U : 0x30000U','kib == 2048U ? 0x70000U : 0x70000U')
        mutations['unchecked-wba6-alias']=('wba','(id & 0xfffU) != part ||','(target->part_id != 0x4b00U && (id & 0xfffU) != part) ||')
        mutations['missing-wba6-bwr']=('wba','#define WBA6_BWR 0x4000U','#define WBA6_BWR 0U')
        mutations['unchecked-wba6-blank']=('wba','memcmp(src, readback, length) == 0','true')
        for name,(family,before,after) in mutations.items():
            target=root/f'components/probe_bmd/targets/probe_stm32{family}.c';original=target.read_text()
            assert before in original,name
            mutant=out/(name+'.c');mutant.write_text(original.replace(before,after,1))
            test=source.read_text()
            for driver in ('wba','wl3'):
                path=mutant if driver==family else root/f'components/probe_bmd/targets/probe_stm32{driver}.c'
                test=test.replace(f'../components/probe_bmd/targets/probe_stm32{driver}.c',path.as_posix())
            runner=out/(name+'-test.c');runner.write_text(test);binary=out/(name+'.exe')
            subprocess.run([*flags,*strict,str(runner),str(obj),'-o',str(binary)],check=True)
            result=subprocess.run([str(binary)],capture_output=True,text=True)
            assert result.returncode!=0 and 'Assertion failed' in result.stderr,name
            (out/(name+'.log')).write_text(result.stderr)
            print('PASS regression rejects mutation:',name)
if __name__=='__main__':main()

/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** Reference consumer of probe identity metadata; intended for the extension integration handoff. */
const assert = require('node:assert/strict');
function u32(value) {
    const parsed = typeof value === 'number' ? value : /^0x[0-9a-f]{1,8}$/i.test(value) ? Number.parseInt(value,16) : NaN;
    assert(Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 0xffffffff, 'Invalid uint32');
    return parsed;
}
function parse(output) {
    const line = output.split(/\r?\n/).find(value => value.startsWith('MAGIC_INFO_V1 '));
    assert(line && Buffer.byteLength(line) <= 1024, 'Missing/oversized probe metadata');
    const data = JSON.parse(line.slice('MAGIC_INFO_V1 '.length));
    assert.equal(data.proto,1);
    const target=data.target;
    assert(target && typeof target.can_flash === 'boolean');
    if (target.uid_status === 'ok') {
        const words=target.identity?.uid_words;
        assert(words===2 || words===3, 'Missing UID width');
        assert.equal(target.uid_format,words===2 ? 'stm32-u32-words64-hex' : 'stm32-u32-words-hex');
        assert(new RegExp(`^[0-9a-f]{${words*8}}$`).test(target.uid));
        assert(!/^(0+|f+)$/.test(target.uid), 'Invalid factory UID');
    }
    return data;
}
function guardPlan(data) {
    const t=data.target, id=t.identity;
    assert(t.attached && t.map_valid && t.can_flash && !t.error && t.uid_status==='ok', 'Target unavailable');
    assert.equal(id?.schema,1);
    const checks=[];
    const add=(address,bytes,mask,expected,kind) => {
        address=u32(address);
        assert((bytes===2 || bytes===4) && address%bytes===0 && address+bytes<=0x100000000);
        checks.push({address,bytes,mask:u32(mask),expected:u32(expected),kind});
    };
    add(0xe000ed00,4,0xffffffff,u32(t.cpuid),'cpuid');
    add(id.device_addr,4,0xffffffff,u32(t.device_id),'device');
    const uid=u32(id.uid_addr);
    for(let word=0;word<id.uid_words;word++) add(uid+word*4,4,0xffffffff,
        Number.parseInt(t.uid.slice(word*8,word*8+8),16),'uid');
    const kib=t.flash_signature_kib;
    assert(Number.isSafeInteger(kib) && kib>=8 && kib<=4096);
    switch(id.flash_size_encoding) {
    case 'kib': assert.equal(id.flash_size_width,2); add(id.flash_size_addr,2,0xffff,kib,'size'); break;
    case 'low-byte-kib': assert.equal(id.flash_size_width,2); add(id.flash_size_addr,2,0xff,kib,'size'); break;
    case 'l1-category4':
        assert(kib===256 || kib===384); assert.equal(id.flash_size_width,2);
        add(id.flash_size_addr,2,0xffff,kib===384?0:1,'size'); break;
    case 'words-minus-one':
        assert.equal(id.flash_size_width,4);
        add(id.flash_size_addr,4,0xffff,kib*256-1,'size');
        add(id.flash_size_addr,4,0x180000,0,'protection'); break;
    case 'fixed-64k':
        assert.equal(kib,64); assert.equal(u32(t.device_id)&0xfff,0x485);
        assert.equal(id.flash_size_width,0); assert.equal(id.flash_size_addr,null); break;
    default: throw new Error('Unsupported flash signature encoding');
    }
    return checks;
}
function verify(checks, read) {
    for(const item of checks) {
        const actual=u32(read(item.address,item.bytes));
        assert.equal((actual & item.mask)>>>0,item.expected,`${item.kind} changed; operation aborted`);
    }
}
function gdbCommands(checks) {
    return checks.flatMap(item=>[
        `if ((*(unsigned ${item.bytes===2?'short':'int'} *)0x${item.address.toString(16)} & 0x${item.mask.toString(16)}) != 0x${item.expected.toString(16)})`,
        '  echo Target identity changed; operation aborted\\n','  quit 1','end']);
}
module.exports={parse,guardPlan,verify,gdbCommands};

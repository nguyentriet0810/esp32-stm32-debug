/* SPDX-License-Identifier: GPL-3.0-or-later */
/** Production H5/C5 callbacks; independent expected register addresses/command fields. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
typedef uint32_t target_addr_t;
typedef struct { unsigned int unused; } target_s;
typedef struct { unsigned int unused; } platform_timeout_s;
typedef struct { target_s *t; uint32_t start; } target_flash_s;
typedef struct { target_flash_s flash; uint32_t bank_and_sector_count; } stm32h5_flash_s;
static struct {
    uint32_t status,control,commands[2],cleared,key_step,expected_address;
    unsigned int command_count,resets,writes,polls;
    bool bus_error,locked;
    uint8_t bytes[16];
} model;
#define DEBUG_ERROR(...) do {} while (0)
static uint32_t target_mem32_read32(target_s *target,uint32_t address) {
    (void)target;
    if(address==0x40022020U){++model.polls;assert(model.polls<4U);return model.status;}
    assert(address==0x40022028U);return model.control;
}
static bool target_check_error(target_s *target){(void)target;return model.bus_error;}
static void target_print_progress(platform_timeout_s *timeout){(void)timeout;}
static void target_reset(target_s *target){(void)target;++model.resets;}
static void target_mem32_write32(target_s *target,uint32_t address,uint32_t value){
    (void)target;
    if(address==0x40022030U){model.cleared=value;return;}
    if(address==0x40022004U){
        if(model.key_step++==0U)assert(value==0x45670123U);
        else {assert(value==0xcdef89abU);if(!model.locked)model.control=0U;}
        return;
    }
    assert(address==0x40022028U);model.control=value;
    if(model.command_count<2U)model.commands[model.command_count]=value;
    ++model.command_count;
}
static bool target_mem32_write(target_s *target,uint32_t address,const void *data,size_t size){
    (void)target;assert(address==model.expected_address && size==16U && model.control==2U);
    (void)memcpy(model.bytes,data,size);++model.writes;return false;
}
#include "h5_callbacks.inc"
int main(void);
int main(void){
    target_s target={0};unsigned int cases=0U;
    /* H503, H523/533, H562/563/573 and C53/54, C55/56, C59/5A bank capacities. */
    const uint32_t sectors[]={8U,32U,128U,16U,32U,64U};
    for(size_t row=0U;row<sizeof(sectors)/sizeof(sectors[0]);row++)for(uint32_t bank=0U;bank<2U;bank++){
        stm32h5_flash_s flash={{&target,0x08000000U+bank*sectors[row]*8192U},(bank<<31U)|sectors[row]};
        const uint32_t positions[]={0U,sectors[row]-1U};
        for(size_t position=0U;position<2U;position++){
            (void)memset(&model,0,sizeof(model));
            uint32_t page=positions[position],address=flash.flash.start+page*8192U;
            assert(stm32h5_flash_erase(&flash.flash,address,8192U));
            uint32_t expected=(bank<<31U)|4U|(page<<6U);
            assert(model.command_count==2U && model.commands[0]==expected && model.commands[1]==(expected|32U));++cases;
        }
    }
    for(uint32_t bit=18U;bit<24U;bit++){
        (void)memset(&model,0,sizeof(model));model.status=1U<<bit;
        assert(!stm32h5_flash_wait_complete(&target,NULL));
        assert(model.cleared==(1U<<bit));++cases;
    }
    (void)memset(&model,0,sizeof(model));model.status=1U<<16U;
    assert(stm32h5_flash_wait_complete(&target,NULL) && model.cleared==model.status);++cases;
    (void)memset(&model,0,sizeof(model));model.bus_error=true;
    assert(!stm32h5_flash_wait_complete(&target,NULL));++cases;
    for(unsigned int denied=0U;denied<2U;denied++){
        (void)memset(&model,0,sizeof(model));model.control=1U;model.locked=denied!=0U;
        assert(stm32h5_enter_flash_mode(&target)==(denied==0U));
        assert(model.key_step==2U && model.resets==1U);++cases;
    }
    (void)memset(&model,0,sizeof(model));
    assert(stm32h5_exit_flash_mode(&target) && model.control==1U && model.resets==1U);++cases;
    (void)memset(&model,0,sizeof(model));model.expected_address=0x08100000U;
    target_flash_s flash={&target,0x08100000U};uint8_t bytes[16];(void)memset(bytes,0xa5,sizeof(bytes));
    assert(stm32h5_flash_write(&flash,model.expected_address,bytes,sizeof(bytes)));
    assert(model.writes==1U && memcmp(bytes,model.bytes,sizeof(bytes))==0 && model.control==0U);++cases;
    printf("PASS pinned H5/C5 production callbacks: %u bank/sector/status/lock/program cases (no silicon HIL)\n",cases);
    return 0;
}

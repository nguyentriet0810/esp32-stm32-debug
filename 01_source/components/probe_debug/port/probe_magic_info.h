/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_magic_info.h @brief Pure ICD v1.3 identity, map validation and bounded JSON. */
#ifndef PROBE_MAGIC_INFO_H
#define PROBE_MAGIC_INFO_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#define PROBE_MAGIC_MAX_REGIONS 64U
#define PROBE_MAGIC_MAX_LINE 1024U

typedef enum
{
    /* Profiles distinguish KiB counts, encoded densities and controllers without a size field. */
    PROBE_SIGNATURE_KIB,
    PROBE_SIGNATURE_LOW_BYTE,
    PROBE_SIGNATURE_L1_CATEGORY4,
    PROBE_SIGNATURE_WORDS_MINUS_ONE,
    PROBE_SIGNATURE_FIXED_64K,
    PROBE_SIGNATURE_NONE
} probe_signature_encoding_t;

typedef struct
{
    const char *family;
    uint32_t device_address;
    /* Factory size register address. flash_start below is the programmable base. */
    uint32_t flash_address;
    uint32_t uid_address;
    probe_signature_encoding_t encoding;
    uint8_t uid_words;
    uint8_t size_width; /**< Bytes to read, zero for profiles without a size register. */
    uint32_t flash_start;
    bool client_metadata_required;
} probe_magic_profile_t;

typedef struct
{
    uint32_t start;
    uint32_t length;
    uint32_t blocksize;
    bool flash;
    bool writable;
} probe_magic_region_t;

typedef enum
{
    PROBE_UID_UNSUPPORTED,
    PROBE_UID_OK,
    PROBE_UID_READ_ERROR
} probe_uid_status_t;

typedef struct
{
    bool attached;
    char driver[96];
    const char *family;
    uint32_t cpuid;
    uint32_t device_id;
    bool device_valid;
    /* Keep driver coverage, silicon capacity and the accepted limit distinct for diagnostics. */
    uint32_t flash_map_kib;
    uint32_t flash_signature_kib;
    uint32_t flash_usable_kib;
    bool signature_valid;
    bool map_valid;
    bool can_flash;
    probe_uid_status_t uid_status;
    uint8_t uid[12];
    const char *error;
    probe_magic_profile_t profile;
} probe_magic_info_t;

/**
 * @brief Resolve the factory register layout for an identified backend driver.
 * @param[in] driver NUL-terminated BMD name, including any clone prefix.
 * @param[in] part Device identifier reported by the driver.
 * @param[out] profile Caller storage for a copy with a static family name.
 * @return True only when the variant has a known layout.
 * @note A failed match can leave a family hint. Never read registers from that hint.
 */
bool probe_magic_profile(const char *driver, uint16_t part, probe_magic_profile_t *profile);

/**
 * @brief Convert the factory field into a capacity with a common unit.
 * @param[in] encoding Interpretation selected by the device profile.
 * @param[in] raw Register value with unused high bytes cleared.
 * @param[out] kib Caller storage for capacity in KiB, zero for invalid sizes.
 * @return True for a decoded multiple of 8 KiB in the range 8 to 4096 KiB.
 */
bool probe_magic_signature(probe_signature_encoding_t encoding, uint32_t raw, uint32_t *kib);

/**
 * @brief Format the actual UID width without inventing padding words.
 * @param[in] uid Factory bytes in address order, up to 12 bytes.
 * @param[in] words Two or three 32-bit words, as selected by the profile.
 * @param[out] output Caller buffer of 25 bytes including the terminator.
 * @return True for a usable UID. On failure the supplied output is empty.
 * @pre Input and output storage must be disjoint.
 */
bool probe_magic_uid(const uint8_t uid[12], uint8_t words, char output[25]);

/**
 * @brief Reconcile the contiguous primary Flash range with factory capacity.
 * @param[in,out] info Session snapshot receiving sizes, validity and capability flags.
 * @param[in] regions Borrowed RAM and Flash descriptors in any order.
 * @param[in] count Number of descriptors, limited to PROBE_MAGIC_MAX_REGIONS.
 * @pre Populate identity and attachment state before calling.
 * @note Invalid maps disable flashing. An earlier identity error takes precedence.
 */
void probe_magic_map(probe_magic_info_t *info, const probe_magic_region_t *regions, size_t count);

/**
 * @brief Build one MAGIC_INFO_V1 response without heap allocation.
 * @param[in] info Completed identity and map snapshot.
 * @param[in] firmware NUL-terminated firmware version.
 * @param[in] live_ready Whether to include Live Watch in the capability list.
 * @param[out] output Caller buffer for the line and final NUL.
 * @param[in] capacity Available bytes including space for the NUL.
 * @return Bytes including newline and excluding NUL, or zero on invalid data or overflow.
 * @note A writable buffer is cleared on failure. Allow PROBE_MAGIC_MAX_LINE + 1 bytes.
 */
size_t probe_magic_encode(const probe_magic_info_t *info, const char *firmware, bool live_ready,
                          char *output, size_t capacity);
#endif

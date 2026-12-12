/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file portmacro.h @brief Replace the SDK spinlock with a real Windows host lock in tests. */
#ifndef DIAGNOSTICS_TEST_PORTMACRO_H
#define DIAGNOSTICS_TEST_PORTMACRO_H
typedef int portMUX_TYPE;
#define portMUX_INITIALIZER_UNLOCKED 0
void diagnostics_test_enter(portMUX_TYPE *lock);
void diagnostics_test_exit(portMUX_TYPE *lock);
#define portENTER_CRITICAL(lock) diagnostics_test_enter(lock)
#define portEXIT_CRITICAL(lock) diagnostics_test_exit(lock)
#endif

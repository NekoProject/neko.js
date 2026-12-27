/* What mimalloc needs of Apple's header, which zig does not ship. */
#pragma once

#include <stdint.h>

enum { kCCSuccess = 0 };

typedef int32_t CCCryptorStatus;

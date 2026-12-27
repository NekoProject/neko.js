/*
 * What libwebsockets' apple-resolv.c needs of Apple's CoreFoundation, which zig
 * does not ship. Declarations follow https://github.com/apple-oss-distributions/CF.
 * A function added here also goes into CoreFoundation.tbd.
 */
#pragma once

#include <stdint.h>

typedef unsigned char Boolean;
typedef signed long CFIndex;
typedef uint32_t CFStringEncoding;

typedef const void *CFTypeRef;
typedef const struct __CFAllocator *CFAllocatorRef;
typedef const struct __CFString *CFStringRef;
typedef const struct __CFArray *CFArrayRef;
typedef struct __CFArray *CFMutableArrayRef;
typedef const struct __CFDictionary *CFDictionaryRef;

/* Only ever passed by address, so its layout is not needed. */
typedef struct CFArrayCallBacks CFArrayCallBacks;
extern const CFArrayCallBacks kCFTypeArrayCallBacks;

enum { kCFStringEncodingUTF8 = 0x08000100 };

#define CFSTR(cStr) ((CFStringRef) __builtin___CFStringMakeConstantString("" cStr ""))

void CFRelease(CFTypeRef cf);
Boolean CFEqual(CFTypeRef cf1, CFTypeRef cf2);

CFMutableArrayRef CFArrayCreateMutable(CFAllocatorRef allocator, CFIndex capacity, const CFArrayCallBacks *callBacks);
void CFArrayAppendValue(CFMutableArrayRef theArray, const void *value);
CFIndex CFArrayGetCount(CFArrayRef theArray);
const void *CFArrayGetValueAtIndex(CFArrayRef theArray, CFIndex idx);

CFIndex CFDictionaryGetCount(CFDictionaryRef theDict);
const void *CFDictionaryGetValue(CFDictionaryRef theDict, const void *key);
void CFDictionaryGetKeysAndValues(CFDictionaryRef theDict, const void **keys, const void **values);

Boolean CFStringGetCString(CFStringRef theString, char *buffer, CFIndex bufferSize, CFStringEncoding encoding);

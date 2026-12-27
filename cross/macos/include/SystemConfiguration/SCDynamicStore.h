/*
 * What libwebsockets' apple-resolv.c needs of Apple's SystemConfiguration, which zig
 * does not ship. Declarations follow https://github.com/apple-oss-distributions/configd.
 * A function added here also goes into SystemConfiguration.tbd.
 */
#pragma once

#include <CoreFoundation/CoreFoundation.h>
#include <dispatch/dispatch.h>

typedef const struct __SCDynamicStore *SCDynamicStoreRef;

typedef struct {
    CFIndex version;
    void *info;
    const void *(*retain)(const void *info);
    void (*release)(const void *info);
    CFStringRef (*copyDescription)(const void *info);
} SCDynamicStoreContext;

typedef void (*SCDynamicStoreCallBack)(SCDynamicStoreRef store, CFArrayRef changedKeys, void *info);

SCDynamicStoreRef SCDynamicStoreCreate(CFAllocatorRef allocator,
                                       CFStringRef name,
                                       SCDynamicStoreCallBack callout,
                                       SCDynamicStoreContext *context);
CFDictionaryRef SCDynamicStoreCopyMultiple(SCDynamicStoreRef store, CFArrayRef keys, CFArrayRef patterns);
Boolean SCDynamicStoreSetNotificationKeys(SCDynamicStoreRef store, CFArrayRef keys, CFArrayRef patterns);
Boolean SCDynamicStoreSetDispatchQueue(SCDynamicStoreRef store, dispatch_queue_t queue);

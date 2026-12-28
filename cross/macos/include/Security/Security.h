/*
 * What src/system-ca.c needs of Apple's Security, which zig does not ship.
 * Declarations follow https://github.com/apple-oss-distributions/Security.
 * A function added here also goes into Security.tbd.
 */
#pragma once

#include <CoreFoundation/CoreFoundation.h>

typedef int32_t OSStatus;

enum { errSecSuccess = 0 };

typedef struct OpaqueSecCertificateRef *SecCertificateRef;
typedef struct OpaqueSecPolicyRef *SecPolicyRef;

typedef uint32_t SecTrustSettingsDomain;
enum {
    kSecTrustSettingsDomainUser = 0,
    kSecTrustSettingsDomainAdmin,
};

enum {
    kSecTrustSettingsResultTrustRoot = 1,
    kSecTrustSettingsResultTrustAsRoot,
    kSecTrustSettingsResultDeny,
};

#define kSecTrustSettingsPolicy       CFSTR("kSecTrustSettingsPolicy")
#define kSecTrustSettingsApplication  CFSTR("kSecTrustSettingsApplication")
#define kSecTrustSettingsPolicyString CFSTR("kSecTrustSettingsPolicyString")
#define kSecTrustSettingsKeyUsage     CFSTR("kSecTrustSettingsKeyUsage")
#define kSecTrustSettingsResult       CFSTR("kSecTrustSettingsResult")

extern const CFStringRef kSecPolicyOid;
extern const CFStringRef kSecPolicyAppleSSL;

OSStatus SecTrustSettingsCopyCertificates(SecTrustSettingsDomain domain, CFArrayRef *certArray);
OSStatus SecTrustSettingsCopyTrustSettings(SecCertificateRef certRef,
                                           SecTrustSettingsDomain domain,
                                           CFArrayRef *trustSettings);
CFDataRef SecCertificateCopyData(SecCertificateRef certificate);
CFDictionaryRef SecPolicyCopyProperties(SecPolicyRef policyRef);

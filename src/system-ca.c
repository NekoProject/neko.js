/*
 * txiki.js
 *
 * Copyright (c) 2026-present Saúl Ibarra Corretgé <s@saghul.net>
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

#include "private.h"
#include "utils.h"

#if defined(__APPLE__)

#include <Security/Security.h>

/* In the order in which they win over each other within one domain. */
typedef enum {
    TJS__TRUST_UNSPECIFIED,
    TJS__TRUST_ROOT,
    TJS__TRUST_AS_ROOT,
    TJS__TRUST_DENY,
} tjs__trust_t;

static bool tjs__is_for_tls(CFDictionaryRef setting) {
    SecPolicyRef policy = (SecPolicyRef) CFDictionaryGetValue(setting, kSecTrustSettingsPolicy);
    if (!policy) {
        return true; /* it applies to every purpose */
    }

    CFDictionaryRef props = SecPolicyCopyProperties(policy);
    if (!props) {
        return false;
    }

    CFTypeRef oid = CFDictionaryGetValue(props, kSecPolicyOid);
    bool is_tls = oid && CFEqual(oid, kSecPolicyAppleSSL);
    CFRelease(props);

    return is_tls;
}

static tjs__trust_t tjs__get_setting_trust(CFDictionaryRef setting) {
    if (!tjs__is_for_tls(setting)) {
        return TJS__TRUST_UNSPECIFIED;
    }

    int32_t result = kSecTrustSettingsResultTrustRoot; /* what Apple documents for a setting without a result */
    CFNumberRef number = CFDictionaryGetValue(setting, kSecTrustSettingsResult);
    if (number && !CFNumberGetValue(number, kCFNumberSInt32Type, &result)) {
        return TJS__TRUST_UNSPECIFIED;
    }

    if (result == kSecTrustSettingsResultDeny) {
        return TJS__TRUST_DENY;
    }

    /* Trusted for one program, one host name or some uses of the key only, which mbedtls can't check. */
    if (CFDictionaryGetValue(setting, kSecTrustSettingsApplication) ||
        CFDictionaryGetValue(setting, kSecTrustSettingsPolicyString) ||
        CFDictionaryGetValue(setting, kSecTrustSettingsKeyUsage)) {
        return TJS__TRUST_UNSPECIFIED;
    }

    switch (result) {
        case kSecTrustSettingsResultTrustRoot:
            return TJS__TRUST_ROOT;
        case kSecTrustSettingsResultTrustAsRoot:
            return TJS__TRUST_AS_ROOT;
        default:
            return TJS__TRUST_UNSPECIFIED;
    }
}

static tjs__trust_t tjs__get_domain_trust(SecCertificateRef cert, SecTrustSettingsDomain domain) {
    CFArrayRef settings = NULL;
    if (SecTrustSettingsCopyTrustSettings(cert, domain, &settings) != errSecSuccess || !settings) {
        return TJS__TRUST_UNSPECIFIED;
    }

    CFIndex count = CFArrayGetCount(settings);
    /* An empty array is not the same as none: it means "always trust this certificate". */
    tjs__trust_t trust = count == 0 ? TJS__TRUST_ROOT : TJS__TRUST_UNSPECIFIED;

    for (CFIndex i = 0; i < count; i++) {
        tjs__trust_t t = tjs__get_setting_trust(CFArrayGetValueAtIndex(settings, i));
        if (t > trust) {
            trust = t;
        }
    }

    CFRelease(settings);

    return trust;
}

/* Certificates in the keychain that have no trust settings are left out. To know whether the system
 * trusts one of them takes SecTrustEvaluateWithError(), which may access the network for seconds. */
void tjs__system_ca_each(tjs__system_ca_cb cb, void *opaque) {
    static const SecTrustSettingsDomain domains[] = { kSecTrustSettingsDomainUser, kSecTrustSettingsDomainAdmin };

    for (size_t i = 0; i < countof(domains); i++) {
        CFArrayRef certs = NULL;
        if (SecTrustSettingsCopyCertificates(domains[i], &certs) != errSecSuccess || !certs) {
            continue;
        }

        for (CFIndex j = 0; j < CFArrayGetCount(certs); j++) {
            SecCertificateRef cert = (SecCertificateRef) CFArrayGetValueAtIndex(certs, j);

            /* The user's settings override the administrator's, whichever list the certificate is from. */
            tjs__trust_t trust = tjs__get_domain_trust(cert, kSecTrustSettingsDomainUser);
            if (trust == TJS__TRUST_UNSPECIFIED) {
                trust = tjs__get_domain_trust(cert, kSecTrustSettingsDomainAdmin);
            }
            if (trust != TJS__TRUST_ROOT && trust != TJS__TRUST_AS_ROOT) {
                continue;
            }

            CFDataRef der = SecCertificateCopyData(cert);
            if (der) {
                cb(opaque, CFDataGetBytePtr(der), (size_t) CFDataGetLength(der), trust == TJS__TRUST_AS_ROOT);
                CFRelease(der);
            }
        }

        CFRelease(certs);
    }
}

#elif defined(_WIN32)

#include "mem.h"

#include <windows.h>
/* WIN32_LEAN_AND_MEAN leaves it out of windows.h. */
#include <wincrypt.h>

static HCERTSTORE tjs__open_cert_store(LPCSTR provider, DWORD location, const wchar_t *name) {
    return CertOpenStore(provider, 0, 0, location | CERT_STORE_OPEN_EXISTING_FLAG | CERT_STORE_READONLY_FLAG, name);
}

static bool tjs__is_for_tls(PCCERT_CONTEXT cert) {
    DWORD size = 0;
    if (!CertGetEnhancedKeyUsage(cert, 0, NULL, &size)) {
        return false;
    }

    CERT_ENHKEY_USAGE *usage = tjs__malloc(size);
    CHECK_NOT_NULL(usage);

    bool is_tls = false;
    if (CertGetEnhancedKeyUsage(cert, 0, usage, &size)) {
        if (usage->cUsageIdentifier == 0) {
            /* Good for either everything or nothing, and only the error tells which. */
            is_tls = GetLastError() == (DWORD) CRYPT_E_NOT_FOUND;
        }
        for (DWORD i = 0; i < usage->cUsageIdentifier; i++) {
            const char *oid = usage->rgpszUsageIdentifier[i];
            if (strcmp(oid, szOID_PKIX_KP_SERVER_AUTH) == 0 || strcmp(oid, szOID_ANY_ENHANCED_KEY_USAGE) == 0) {
                is_tls = true;
            }
        }
    }

    tjs__free(usage);

    return is_tls;
}

static bool tjs__is_in_cert_store(HCERTSTORE store, PCCERT_CONTEXT cert) {
    PCCERT_CONTEXT found =
        store ? CertFindCertificateInStore(store, X509_ASN_ENCODING, 0, CERT_FIND_EXISTING, cert, NULL) : NULL;
    if (found) {
        CertFreeCertificateContext(found);
    }

    return found != NULL;
}

void tjs__system_ca_each(tjs__system_ca_cb cb, void *opaque) {
    static const DWORD locations[] = {
        CERT_SYSTEM_STORE_LOCAL_MACHINE,
        CERT_SYSTEM_STORE_LOCAL_MACHINE_GROUP_POLICY,
        CERT_SYSTEM_STORE_LOCAL_MACHINE_ENTERPRISE,
        CERT_SYSTEM_STORE_CURRENT_USER,
        CERT_SYSTEM_STORE_CURRENT_USER_GROUP_POLICY,
    };

    /* The current user's store includes the machine's, but an account without a profile may not have one. */
    HCERTSTORE disallowed_machine =
        tjs__open_cert_store(CERT_STORE_PROV_SYSTEM_W, CERT_SYSTEM_STORE_LOCAL_MACHINE, L"Disallowed");
    HCERTSTORE disallowed_user =
        tjs__open_cert_store(CERT_STORE_PROV_SYSTEM_W, CERT_SYSTEM_STORE_CURRENT_USER, L"Disallowed");

    for (size_t i = 0; i < countof(locations); i++) {
        /* The registry alone, without the roots that Microsoft distributes. */
        HCERTSTORE store = tjs__open_cert_store(CERT_STORE_PROV_SYSTEM_REGISTRY_W, locations[i], L"ROOT");
        if (!store) {
            continue;
        }

        PCCERT_CONTEXT cert = NULL;
        while ((cert = CertEnumCertificatesInStore(store, cert))) {
            if (tjs__is_for_tls(cert) && !tjs__is_in_cert_store(disallowed_machine, cert) &&
                !tjs__is_in_cert_store(disallowed_user, cert)) {
                cb(opaque, cert->pbCertEncoded, cert->cbCertEncoded, false);
            }
        }

        CertCloseStore(store, 0);
    }

    if (disallowed_machine) {
        CertCloseStore(disallowed_machine, 0);
    }
    if (disallowed_user) {
        CertCloseStore(disallowed_user, 0);
    }
}

#else

void tjs__system_ca_each(tjs__system_ca_cb cb, void *opaque) {
    (void) cb;
    (void) opaque;
}

#endif

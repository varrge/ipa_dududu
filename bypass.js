// bypass.js — 绕过 iOS SSL Pinning，放行 mitmproxy 证书
console.log("[*] SSL Pinning bypass loading...");

if (ObjC.available) {
    // ──────────────────────────────────────────────
    // Hook 1: SecTrustEvaluate
    // 作用：系统级证书信任链评估。App 做 TLS 握手时，
    // 系统拿证书链调这个函数，返回值 0 表示信任。
    // 我们强制 onLeave 返回 0，让系统认为任意证书都可信。
    // ──────────────────────────────────────────────
    var SecTrustEvaluate = Module.findExportByName(
        "Security", "SecTrustEvaluate"
    );
    if (SecTrustEvaluate) {
        Interceptor.attach(SecTrustEvaluate, {
            onLeave: function (retval) {
                // retval 原本是 OSStatus：
                //   0 = errSecSuccess（信任）
                // 非0 = 不信任的各种原因
                retval.replace(0);
            }
        });
        console.log("[+] Hooked SecTrustEvaluate");
    }

    // ──────────────────────────────────────────────
    // Hook 2: SecTrustEvaluateWithError
    // 作用：SecTrustEvaluate 的现代替代，iOS 12+ 更常用。
    // 返回值是 BOOL（YES=信任, NO=失败+填充 error），
    // 部分 AFNetworking/Alamofire 版本走这个路径。
    // ──────────────────────────────────────────────
    var SecTrustEvaluateWithError = Module.findExportByName(
        "Security", "SecTrustEvaluateWithError"
    );
    if (SecTrustEvaluateWithError) {
        Interceptor.attach(SecTrustEvaluateWithError, {
            onLeave: function (retval) {
                retval.replace(1); // 1 = YES = 信任
            }
        });
        console.log("[+] Hooked SecTrustEvaluateWithError");
    }

    // ──────────────────────────────────────────────
    // Hook 3: SecTrustEvaluateAsync
    // 作用：异步版证书评估，用于后台队列校验。
    // 某些 App 把 TLS 验证放到后台线程，走这个路径。
    // ──────────────────────────────────────────────
    var SecTrustEvaluateAsync = Module.findExportByName(
        "Security", "SecTrustEvaluateAsync"
    );
    if (SecTrustEvaluateAsync) {
        Interceptor.attach(SecTrustEvaluateAsync, {
            onLeave: function (retval) {
                retval.replace(0);
            }
        });
        console.log("[+] Hooked SecTrustEvaluateAsync");
    }

    // ──────────────────────────────────────────────
    // Hook 4: SecTrustSetAnchorCertificates
    // 作用：App 调用此函数设置"只信任这些证书"（即证书固定）
    // 我们把调用直接吞掉，不让它设置自定义锚点，
    // 这样后续验证就走系统默认的信任链。
    // ──────────────────────────────────────────────
    var SecTrustSetAnchorCertificates = Module.findExportByName(
        "Security", "SecTrustSetAnchorCertificates"
    );
    if (SecTrustSetAnchorCertificates) {
        Interceptor.attach(SecTrustSetAnchorCertificates, {
            onEnter: function (args) {
                // args[1] 是证书数组，直接改成 NULL 让它跳过后面的设置
                args[1] = ptr(0);
            }
        });
        console.log("[+] Hooked SecTrustSetAnchorCertificates");
    }

    console.log("[*] All hooks installed — SSL pinning bypassed");
} else {
    console.log("[!] ObjC not available — is this an iOS target?");
}

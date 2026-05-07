# Frida 免越狱抓包指南

**架构：Frida 绕过证书固定 → 流量走 mitmproxy 代理 → mitm_debug.py 拦截保存**

```
[iPhone App] ──(TLS, 证书校验被 Frida 强制通过)──▶ [mitmproxy :8080] ──▶ [真实服务器]
                                                    │
                                                    └── captured/*.json
```

- Frida 只做一件事：让 App 接受 mitmproxy 的假证书
- mitmproxy + mitm_debug.py 负责拦包、解析、存 JSON
- 两件事各干各的，结果就是你现有的 mitm_debug.py 不用动，数据照常落 `captured/`

---

## 1. 准备工具

```bash
pip install frida-tools objection
```

下载 **Sideloadly**（IPA 签名安装工具）：https://sideloadly.io

## 2. 获取脱壳 IPA

App Store 的 IPA 是加密的，需先脱壳：

- **有越狱设备**：用 `frida-ios-dump` dump 出解密 IPA
- **无越狱设备**：从 ipa.im / 第三方商店下载已脱壳版本

拿到 `YourApp.ipa`。

## 3. 注入 Frida Gadget

这一步把 Frida 的通信库（Gadget.dylib）塞进 IPA，让 App 启动时加载，之后电脑就能 attach 上去。

> **注意：这一步必须在 macOS 上做。** Windows 没有 `codesign` 等 iOS 签名工具链，objection patchipa 会直接报错退出。

**Mac 上执行**：

```bash
pip install objection

objection patchipa -s YourApp.ipa \
  --codesign-signature "-" \
  --gadget-config '{"interaction":{"type":"listen","address":"0.0.0.0:27042","on_load":"resume"}}'
```

**参数说明**：

| 参数 | 值 | 作用 |
|------|----|------|
| `-s` | `YourApp.ipa` | 源 IPA 路径 |
| `-c` / `--codesign-signature` | `"-"` | 签名身份，`"-"` = ad-hoc 签名（不需要开发者证书）。只是让二进制先跑过签名，安装时 Sideloadly 会重签 |
| `type` | `"listen"` | Gadget 在手机上起 TCP 端口，等电脑 Frida 连过来 |
| `address` | `"0.0.0.0:27042"` | 监听 IP:端口，`0.0.0.0` 接受 WiFi + USB 连接 |
| `on_load` | `"resume"` | Gadget 加载完后直接放行 App 启动。`"wait"` 会让 App 卡在启动页直到 Frida attach |

成功输出：

```
Patched IPA: YourApp-frida.ipa
```

**Mac 也没有的话**：把 IPA 发给有 Mac 的人操作这一步，拿到注入后的 IPA 再继续第 4 步。或者直接在网上找别人已经注入 Frida 的 IPA。

## 4. 签名安装

Sideloadly → 拖入 `YourApp-frida.ipa` → 填入 Apple ID → Start。

免费账号 7 天过期，到期重签即可。

## 5. 证书固定绕过脚本

脚本已存为仓库里的 `bypass.js`，核心思路：**Hook Security.framework 的底层 C 函数**，这些是 iOS 上所有 HTTPS 验证的必经入口。无论 App 用 NSURLSession / Alamofire / AFNetworking / CFNetwork，最终 TLS 握手验证都会落到下面四个函数之一。

```
App 网络层 (NSURLSession / Alamofire / ...)
          │
          ▼
    ATS (App Transport Security)
          │
          ▼
    Security.framework
          │
          ├── SecTrustSetAnchorCertificates  ← Hook: 吞掉 App 设置的自定义证书锚点
          ├── SecTrustEvaluate              ← Hook: 强制返回 "信任"
          ├── SecTrustEvaluateWithError     ← Hook: 强制返回 YES
          └── SecTrustEvaluateAsync        ← Hook: 强制返回 "信任"
```

**逐个 Hook 说明**：

| Hook | 触发时机 | 做什么 |
|------|---------|--------|
| `SecTrustSetAnchorCertificates` | App 设置"只信这些证书"时（也就是 pinning 本身） | `onEnter` 把证书数组参数置为 NULL，让它设不上自定义锚点，后续校验回到系统默认信任链 |
| `SecTrustEvaluate` | 同步证书信任评估（老一点但覆盖面最大） | `onLeave` 把返回值改成 `0`（errSecSuccess），无论实际验证结果是什么，对调用方说"证书没问题" |
| `SecTrustEvaluateWithError` | 同步证书评估的现代版（iOS 12+，AFNetworking 4+ 常用） | `onLeave` 把返回值改成 `1`（YES），等同于"验证通过" |
| `SecTrustEvaluateAsync` | 异步证书评估（后台线程校验，部分框架用） | `onLeave` 同上，防止 App 走异步路径绕过前两个 hook |

**几个重要点**：

- Hook 的是 C 函数不是 ObjC 方法，所以用 `Module.findExportByName` 而非 ObjC class swizzling——覆盖面更广，不受 App 内的 HTTP 库选型影响
- `onLeave` 改返回值对上层完全透明，App 的 HTTP 库感知不到，日志也不会报 anyssl 异常
- 四个 hook 是"或"的关系，只要覆盖到 App 实际走的那条路径就行。全 hook 上的好处是不用猜 App 到底用了哪个 API
- 不需要动 `Info.plist` 或 ATS 配置，系统层面的 ATS 策略同样在 `SecTrustEvaluate` 这里被截胡了

## 6. 启动代理

启动 mitmproxy（用你现有的脚本）：

```bash
mitmdump -s mitm_debug.py --listen-port 8080 --allow-hosts "ios.chat.openai.com"
```

## 7. iPhone 配代理 + 装证书

**配代理**：
```
设置 → Wi-Fi → 当前网络 (i) → HTTP 代理 → 手动
  服务器: 电脑局域网 IP
  端口: 8080
```

**装证书**（只需做一次）：
```
Safari 访问 http://mitm.it → 下载 iOS 证书 →
设置 → 通用 → VPN 与设备管理 → 安装 →
设置 → 通用 → 关于本机 → 证书信任设置 → 开启 mitmproxy
```

## 8. 连接 Frida 并启动 App

确保 iPhone 和电脑同一 WiFi，USB 连着也行：

```bash
frida-ps -Uai           # 找到 App 的 Bundle ID
```

打开 App，然后立刻（或先 attach 再打开）：

```bash
frida -U -l bypass.js <Bundle ID>
# bypass.js 就是仓库根目录那个，不用重新保存
```

终端看到 `[*] Hooks installed` 就表示绕过生效了。

## 9. 流程核对

1. `bypass.js` 在 App 内 Hook 了 `SecTrustEvaluate` 等函数，强制返回成功
2. App 发 HTTPS 请求 → 经过 WiFi 代理 → 到达电脑的 mitmproxy
3. mitmproxy 用自己的证书和 App 握手 → App 调用 SecTrustEvaluate → 被 Frida 强制返回信任
4. TLS 握手成功，mitmproxy 拿到明文 → `mitm_debug.py` 保存到 `captured/`
5. mitmproxy 再和真实服务器建 TLS → 转发请求 → 收到响应 → 回传 App

**全程 App 以为自己在和 OpenAI 直连，实际上中间站了 mitmproxy。**

## 常见坑

| 问题 | 原因 | 解决 |
|------|------|------|
| `frida-ps -U` 看不到设备 | 驱动问题 | Windows 装 iTunes；Mac 不需要 |
| `Failed to attach` | App 还没完全启动或 Gadget 未注入成功 | 等 2 秒再试；检查 objection patch 输出 |
| 配了代理后 App 完全连不上网 | 证书固定太底层，hook 没覆盖 | `bypass.js` 加 `SecTrustEvaluateAsync` 等更多 Hook |
| 7 天签名过期 | 免费 Apple ID 限制 | 重新 Sideloadly 签一次即可 |

## 清理

Frida: `Ctrl+C` 退出
mitmproxy: `Ctrl+C` 退出
iPhone: 关闭 HTTP 代理

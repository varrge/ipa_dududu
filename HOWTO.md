# mitmproxy 调试指南

## 1. 安装 mitmproxy

```bash
pip install mitmproxy
```

## 2. 配置脚本

打开 `mitm_debug.py`，修改目标域名：

```python
TARGET_HOST = "api.vsakura.top"   # 改成你的目标域名
```

脚本只做拦截和保存，不修改任何请求/响应。

## 3. 启动代理

```bash
mitmdump -s mitm_debug.py --listen-port 8080 --allow-hosts "api.vsakura.top"
```

## 4. iPhone 配置代理

```
设置 → Wi-Fi → 点击当前网络的 (i) → HTTP 代理 → 手动
  服务器: 电脑的局域网 IP（如 192.168.1.100）
  端口: 8080
```

## 5. 安装证书

iPhone Safari 访问 `http://mitm.it`，下载 iOS 证书，然后：

```
设置 → 通用 → VPN 与设备管理 → 安装证书
设置 → 通用 → 关于本机 → 证书信任设置 → 开启 mitmproxy
```

## 6. 查看输出

拦截的数据保存在 `captured/` 目录下，文件名格式：

```
时间戳_路径.json
```

## 7. 停止

终端按 `Ctrl+C`，iPhone 上关闭代理即可恢复正常上网。

## TLS 固定证书绕过

如果遇到 `Client TLS handshake failed`，说明 App 有证书固定（SSL Pinning）。绕过方法：

### Frida (免越狱)
用 Frida Gadget 注入 IPA 后重签，配合 pinning 绕过脚本：
```bash
frida -U -l bypass.js 应用名
# 脚本: https://codeshare.frida.re/@pcipolloni/universal-ios-ssl-pinning-bypass/
```

### 越狱设备
Cydia 安装 **SSL Kill Switch 2**，一键全局禁用证书校验。安装后到 设置 → SSL Kill Switch → 启用。

"""
mitmproxy 调试脚本 — 拦截并保存请求/响应 JSON
运行: mitmdump -s mitm_debug.py --listen-port 8080
"""

import json
import os
from datetime import datetime
from mitmproxy import http, ctx

TARGET_HOST = "ios.chat.openai.com"
OUTPUT_DIR = "captured"


class Debugger:
    def __init__(self):
        os.makedirs(OUTPUT_DIR, exist_ok=True)

    def _match_host(self, flow: http.HTTPFlow) -> bool:
        return TARGET_HOST in flow.request.pretty_url

    def request(self, flow: http.HTTPFlow):
        if not self._match_host(flow):
            return
        ctx.log.info(f"[REQ] {flow.request.method} {flow.request.path}")

    def response(self, flow: http.HTTPFlow):
        if not self._match_host(flow):
            return
        ctx.log.info(f"[RES] {flow.response.status_code} {flow.request.path}")
        self._save(flow)

    def _save(self, flow: http.HTTPFlow):
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        safe_path = (flow.request.path or "/").replace("/", "_").replace("?", "_q_")

        record = {
            "timestamp": timestamp,
            "method": flow.request.method,
            "url": flow.request.pretty_url,
            "status_code": flow.response.status_code if flow.response else None,
            "request_headers": dict(flow.request.headers),
            "response_headers": dict(flow.response.headers) if flow.response else {},
        }

        try:
            record["request_body"] = flow.request.json()
        except Exception:
            record["request_body"] = flow.request.get_text()

        if flow.response:
            try:
                record["response_body"] = flow.response.json()
            except Exception:
                record["response_body"] = flow.response.get_text()[:2000]

        filename = f"{timestamp}_{safe_path}.json"
        filepath = os.path.join(OUTPUT_DIR, filename)
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False, indent=2)


addons = [Debugger()]

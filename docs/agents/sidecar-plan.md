# Native Sidecar Plan

Tylina MVP 的真实 Typst 能力由 native sidecar 提供。这个文档记录 sidecar 的目标边界。

## 第一版目标

- 启动一个本地 Rust 进程。
- 前端通过 stdio JSON-RPC 或本地 WebSocket 调用。
- sidecar 持有 workspace source、当前成功编译结果和 diagnostics。
- sidecar 提供 page coordinate 到 source range 的查询。

## 最小请求

```json
{ "method": "workspace/syncFiles", "params": { "files": [] } }
{ "method": "document/compile", "params": { "mainFile": "/main.typ", "revision": 1 } }
{ "method": "document/resolveFrameLoc", "params": { "pageNo": 1, "x": 72.0, "y": 96.0, "revision": 1 } }
{ "method": "document/diagnostics", "params": {} }
```

## 最小响应

```json
{
  "file": "/main.typ",
  "byteRange": [0, 7],
  "lineColumnRange": {
    "start": [0, 0],
    "end": [0, 7]
  },
  "kind": "text",
  "confidence": "exact"
}
```

## 非目标

- 第一版不做完整 AI。
- 第一版不做包专用编辑器。
- 第一版不做 browser-only WASM。
- 第一版不做 SVG 文本匹配。


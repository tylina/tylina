# Pi browser harness acceptance

This isolated research probe uses `@earendil-works/pi-agent-core` and `pi-ai` **0.85.1**.
It exercises the full `AgentHarness` and `JsonlSessionRepo`, not only the low-level Agent loop.
No Pi dependency is added to the shipped editor. No Tylina server or local Agent process is needed
by the browser runtime. The test runner only hosts static build files and drives Chromium.

```sh
pnpm build:web
node apps/desktop/tests/integrations/pi-harness/run.mjs --install
```

`--install` prepares pinned dependencies under the ignored `.benchmarks/pi-harness-deps` directory
without install scripts. Later runs can omit it. The test bundles for `platform: browser` without
Node polyfills, uses a disposable browser origin, and writes its report under `.benchmarks/pi-harness-probe`.

The controlled model fixture drives four **real** embedded Tylina tools: read, SHA-guarded write,
WASM validation, and page PNG rendering. All 18 shared tool definitions are supplied to Pi with
sequential execution and `replay: never`. Pi persists the messages and receipts in its own JSONL
session through an OPFS byte adapter. Reload must preserve the source, transcript, session name and
`max` effort without any model calls, tool replay or additional session appends. An injected OPFS
write failure must fault the Harness before a model call. The fixture does not prove live inference
or DeepSeek provider compatibility.

The measured probe bundle is approximately 441 KB minified / 121 KB gzip. This is the research
bundle, not a promised production increment: it includes the controlled provider and storage adapter,
and excludes a real provider's subsequently imported transport chunks and the existing editor.

## Product integration decision

Pi is a viable **additional browser harness candidate**. Retain the current AI SDK implementation
until a complete product adapter passes the following boundaries:

- Import existing Tylina sessions without losing tool-call identity, interrupted receipts or images;
  select a harness per session and make that choice durable. Never silently reinterpret an active run.
- Own one durable session writer across tabs; enforce storage limits and recovery from quota denial.
- Kill a browser after the canonical document write but before its tool receipt, then prove that
  explicit continuation preserves the write and does not replay it. Test cancellation and stale hashes.
- Integrate Pi lane events, branches, compaction, effort and provider model identity with the shared
  conversation dock, history and final-compilation verification. Model context and session storage
  compaction are separate concerns.
- Verify live DeepSeek tool continuation, model changes, image input, failure handling and usage.

The inspected upstream commit is `9767ba275f3e9a5ee0f5c5342249b629ab1b2282` in
[earendil-works/pi](https://github.com/earendil-works/pi).
Its [Harness contract](https://github.com/earendil-works/pi/blob/9767ba275f3e9a5ee0f5c5342249b629ab1b2282/packages/agent/docs/harness.md)
explicitly marks format 4 as WIP: JSONL snapshot compaction is unimplemented, session-wide watch
throws, search is a skeleton, and parts of branch transfer remain in progress. Pinning the version
alone does not provide migrations or bounded browser storage.

The current [plugin design](https://github.com/earendil-works/pi/blob/9767ba275f3e9a5ee0f5c5342249b629ab1b2282/packages/agent/docs/plugins.md)
is experimental. Existing TUI, shell and filesystem plugins are not assumed browser-compatible.
Start with Tylina's shared tools and progressively loaded Skills; admit extra plugins only when their
browser execution and presentation requirements are implemented. The older `pi-web-ui` package does
not provide a drop-in UI for this version of the Harness. dsh bundles continue using dsh's own
session/Agent runtime and the same shared Tylina tools.

# Pi browser harness acceptance

This isolated research probe uses `@earendil-works/pi-agent-core` and `pi-ai` **0.85.1**.
It exercises the full `AgentHarness` and `JsonlSessionRepo`, not only the low-level Agent loop.
The research probe is separate from the product UI. The browser host pins the same packages and
integrates them with the shared conversation dock for supported official DeepSeek V4 connections. No Tylina server or
local Agent process is needed by the browser runtime. The test runner hosts static build files and
a controlled HTTP/SSE model fixture, then drives Chromium.

```sh
pnpm build:web
node apps/desktop/tests/integrations/pi-harness/run.mjs --install
```

`--install` prepares pinned dependencies under the ignored `.benchmarks/pi-harness-deps` directory
without install scripts. Later runs can omit it. The test bundles for `platform: browser` without
Node polyfills, uses a disposable browser origin, and writes its report under `.benchmarks/pi-harness-probe`.

The product Pi provider sends real HTTP/SSE requests to the controlled model fixture, preserving
reasoning, exact tool IDs, image receipts, usage and the selected effort. It drives the six public
browser tools: `tylina`, `read`, `edit`, `write`, `remove` and `list`. The fixture uses `read` and
`write`, then invokes real WASM validation and page PNG rendering through `tylina`.
Concurrency revisions stay inside the browser host. Pi receives only these six definitions,
with sequential execution and `replay: never`. Pi persists the messages and receipts in its own JSONL
session through an OPFS byte adapter. Reload must preserve the source, transcript, session name and
`max` effort without any model calls, tool replay or additional session appends. An injected OPFS
write failure must fault the Harness before a model call. The fixture does not prove live inference
or DeepSeek provider compatibility.

A separate crash scenario uses the production IndexedDB byte adapter and closes the actual browser
page after the embedded host durably acknowledges a real write, before Pi receives its tool result.
Opening the session must be read-only. Explicit continuation must retain the document, create one
interrupted tool receipt and complete without replaying the write. A second reload must preserve
that transcript without another model call, tool execution or session append.

The product `openBrowserPiSession` runtime is also exercised directly with the same HTTP fixture,
the transactional IndexedDB store and the six public tools. It owns Pi's session, tool execution,
model calls, cancellation and final document verification. Reload preserves the transcript, name
and effort without writes or requests. Cancellation immediately after a real write and an HTTP 503
after the write both retain the document; explicit continuation runs validation and rendering without
repeating the write. The separate `agent-pi.pw.ts` product tests exercise the actual shared dock, offline transcript and
usage restoration, model/effort selection, cancellation, HTTP failure and interrupted reload.

The report measures the combined research bundle, including controlled providers, fault injection
and both storage adapters. It is not a promised production increment and excludes a real provider's
subsequently imported transport chunks and the existing editor.

## Product integration decision

Pi is an additional browser harness. AI SDK remains available for compatible endpoints and existing
conversations. The product boundary and remaining acceptance requirements are:

- Select a harness per new session and make that choice durable. Existing AI SDK conversations keep
  their original runtime; importing them into Pi is optional and does not gate new Pi conversations.
  Never silently reinterpret an active run or discard existing conversations.
- Carry the verified interrupted-write recovery into the actual conversation dock, with explicit
  continuation, cancellation and stale-revision rejection. The isolated probe does not prove that UI.
- Integrate Pi lane events, branches, compaction, effort and provider model identity with the shared
  conversation dock, history and final-compilation verification. Model context and session storage
  compaction are separate concerns.
- Verify live DeepSeek tool continuation, model changes, image input, failure handling and usage.

The shared browser session lock now prevents concurrent writers across tabs. Pi's browser file
adapter uses transactional IndexedDB chunks with a 64 MiB / 1,024-record budget per conversation;
append, replacement, rename, deletion and quota failures are covered by real browser tests. Removing
a conversation also removes its Pi files atomically and prevents stale adapters from recreating them.
The provider and runtime checks establish execution and storage boundaries. Product tests additionally
cover harness selection and reconstruction of the durable transcript in the shared conversation UI.
The integrated production build also passes live DeepSeek V4 Flash: real edits, WASM compilation,
PDF export, exact Undo/Redo and restored follow-up conversation. A second live run sends real PNG
input to V4 Flash Vision, then reloads and switches the same conversation to V4 Flash without
forwarding retained images to the text model or changing the source. The integrated adapter is
published at [Tylina Web](https://tylina.github.io/app/) with Web artifact revision `b17eeafe7fc4`;
the public deployment suite and controlled-model Pi dock acceptance both pass.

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

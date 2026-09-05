# Tylina Agent tools

Portable document tools for Electron MCP, browser function calling and embedding hosts.

- `catalog` owns the tool names, Zod schemas, defaults, annotations and result projection.
  `registry` validates calls and exposes the same definitions as JSON Schema.
- `tools` owns provider-backed validation, source semantics, rendering and app-control actions.
  `ports` keeps workspace snapshots, hashing, templates, resource reads and lifecycle with the host.
- `memory-snapshot` captures canonical browser source and resources before asynchronous work.
  Electron's adapter reads its filesystem and owns its sidecar.
- `templates` bounds results from the shared template registry. Template inspection and
  materialization contracts live in `@tylina/templates/inspection`.
- `skills` owns trusted text-resource semantics. `skill-assets` lazily reads the content-addressed
  Web build assets, verifies their size and SHA-256, and bounds its cache.

There is no model connection, credential store, conversation state or canonical editor state here.
Image results contain real provider PNG bytes; source structure comes from Tinymist/Typst.

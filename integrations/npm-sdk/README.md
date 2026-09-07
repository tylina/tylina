# Compiled npm integration boundary

This private build directory publishes only the SDK API and compiled product artifacts:

- `@tylina/sdk`: minified client/Node adapters and bundled public `.d.ts` declarations.
- `@tylina/web-assets`: built Web editor, WASM, lazy fonts, templates and authoring Skills.
- `@tylina/native-<os>-<arch>`: platform-specific compiler and language-server executables.

Prepare the Web and native runtime with the root build commands, then run:

```sh
pnpm build:npm-sdk
pnpm verify:npm-sdk
pnpm --dir release/npm/sdk pack --pack-destination ..
pnpm --dir release/npm/web-assets pack --pack-destination ..
pnpm --dir release/npm/native-darwin-arm64 pack --pack-destination ..
```

The build uses an explicit list of public adapter entry points. Declaration bundling includes only
reachable API types; it does not require consumers to resolve private workspace packages.
The verifier rejects original TS/Rust, source maps, private metadata, credentials and files outside
the package allowlists. The original proprietary license is retained; compiled browser JavaScript
remains inspectable. Fonts, templates and Skill scripts are intentionally distributable resources.

`dsh-tylina` consumes exact npm versions and owns its own lockfile, build, tests and CI. It must never
clone the private core, use a core deploy key or depend on a parent workspace checkout.
Validate packed installs in the actual Harness before publishing the corresponding immutable versions.

# Compiled npm integration boundary

This build directory publishes only the SDK API and compiled product artifacts:

- `tylina-sdk`: minified client/Node adapters and bundled public `.d.ts` declarations.
- `tylina-web-assets`: built Web editor, WASM, templates and authoring Skills.
- `tylina-font-assets-*`: bounded resource packages with original font filenames and licenses.
  `tylina-web-assets` resolves their read-only roots; both dsh variants reuse them without copying.
  Browser fetches remain lazy; installing a dsh bundle installs its complete resource dependencies.
- `tylina-native-<os>-<arch>`: platform-specific compiler and language-server executables. Linux builds target glibc (Ubuntu 22.04 baseline).

Generated SDK, Web and Native packages use the root `package.json` version. Font asset shards use the
`FONT_ASSET_VERSION` content version in `web-resources.mjs`; leave it unchanged unless font bytes, licenses,
catalog or shard partition changes. Local core releases use `<next-stable>-alpha.N` on npm's `alpha` channel;
stable releases require the full platform CI matrix.
Run `pnpm release:version <version>` and `pnpm verify:version` before building.

```sh
pnpm build:npm-sdk
pnpm verify:npm-sdk
pnpm --dir release/npm/sdk pack --pack-destination ..
pnpm --dir release/npm/web-assets pack --pack-destination ..
pnpm --dir release/npm/native-darwin-arm64 pack --pack-destination ..
```

To generate and verify only the SDK (without building Web assets or native runtime):

```sh
pnpm build:npm-sdk --sdk-only
pnpm verify:npm-sdk --sdk-only
pnpm --dir release/npm/sdk pack --pack-destination ..
```

The SDK verifier checks its bundled-dependency notice inventory as well as
compiled artifact boundaries. Exact version-specific supplements for packages
that lack standalone notices are documented in
[license-overrides](license-overrides/README.md). Missing notices now fail
packaging rather than silently omitting them. This is a notice preservation
gate, not a complete distribution/license audit.

For SDK and Web updates with an unchanged native runtime, build the Web editor first,
then use the same scope for both packaging and verification:

```sh
pnpm build:npm-sdk --web-only
pnpm verify:npm-sdk --web-only
pnpm --dir release/npm/sdk pack --pack-destination ..
pnpm --dir release/npm/web-assets pack --pack-destination ..
```

Native packaging generates a target-filtered Cargo source inventory for the
sidecar and Tinymist CLI under `licenses/dependencies.json`, preserving
available upstream notice bytes and source provenance. Structural verification
is part of native smoke tests. The separate formal release guard rejects
unresolved notice/source-review items. Exact-version registry and inherited
notice evidence is documented in [native-notice-overrides](native-notice-overrides/README.md); see
[NATIVE_NOTICE_REVIEW.md](NATIVE_NOTICE_REVIEW.md).
The artifact-only native workflow also builds the SDK once and installs the
exact same SDK/native candidate on each of its six target runners, without
publishing; graphical host acceptance remains separate.

This prepares and checks the SDK, Web resources and font packages without reading or
rebuilding platform binaries. Existing native output is untouched and is not verified by
this command; it must not be treated as a newly validated native release. Generated font
directories retain their independent content version and must not be republished when unchanged.

The build uses an explicit list of public adapter entry points. Declaration bundling includes only
reachable API types; it does not require consumers to resolve private workspace packages.
The verifier rejects original TS/Rust, source maps, private metadata, credentials and files outside
the package allowlists. MIT license and third-party notices are included. Application source is available in the public repository; compiled browser JavaScript remains inspectable. Fonts, templates and Skill scripts are intentionally distributable resources.

`dsh-tylina` consumes exact npm versions and owns its own lockfile, build, tests and CI. It must never
clone the core at build time, use a core deploy key or depend on a parent workspace checkout.
Validate packed installs in the actual Harness before publishing the corresponding immutable versions.

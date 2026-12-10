# Pinned upstream notice supplements

These files are copied unmodified from the identified official repositories.
They supplement npm tarballs that lack standalone license files; this is not a
claim that all distribution obligations have been reviewed.

- `resvg-wasm-2.6.2-LICENSE`: the [MPL-2.0 license at the npm release's gitHead](https://github.com/yisibl/resvg-js/blob/9ca058462ac529120c8cc84ddcd6fef644cc5406/LICENSE).
  The published `@resvg/resvg-wasm@2.6.2` package declares MPL-2.0 and its README
  contains copyright information; that README is also copied from the installed
  package. The corresponding source is [this exact tree](https://github.com/yisibl/resvg-js/tree/9ca058462ac529120c8cc84ddcd6fef644cc5406).
  Review applicable source obligations for the actual bundled artifacts.
- `tr46-0.0.3-LICENSE.md`: the published `tr46@0.0.3` package and
  [its gitHead manifest](https://github.com/jsdom/tr46/blob/a8009f9ce80ff5dbe71dd71e203afe4e4c878d28/package.json)
  declare MIT but have no separate license file. The author added the
  [MIT license](https://github.com/jsdom/tr46/blob/3a6f29721e7063b9ffd421e461a54beae6170001/LICENSE.md)
  in the [immediate child commit](https://github.com/jsdom/tr46/commit/3a6f29721e7063b9ffd421e461a54beae6170001),
  whose only changed file is that license, in response to
  [upstream issue #4](https://github.com/jsdom/tr46/issues/4).
- `isarray@1.0.0` ships the MIT license text in its README, also present at
  [the npm release gitHead](https://github.com/juliangruber/isarray/blob/2a23a281f369e9ae06394c0fb4d2381355a6ba33/README.md).
  Packaging copies that README unchanged from the installed package.

Only these exact package versions are covered. For new versions, verify their
own packaged and upstream notices, and update the explicit mapping.

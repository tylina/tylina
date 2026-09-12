# @tylina/templates

Shared template catalogs, library state, and trusted native template directory resolution.
Desktop and the Web build use the same bundled Slides and scenario definitions in
`integrations/tylina-skill/skills`. The Web build packages complete template directories as
individual, content-addressed ZIP assets; the browser downloads only the selected template.

Catalog and state modules are browser-safe. Filesystem discovery and copying live under
`node/`. Hosts own persistence, downloads and workspace activation; this package never edits
canonical source or chooses a user's workspace.

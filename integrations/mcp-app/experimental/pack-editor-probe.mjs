import { readFile, writeFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join, basename } from 'node:path'
import { gzipSync } from 'node:zlib'

// This consumes only the dedicated, disposable Vite build. The ordinary
// npm package has a separate explicit allowlist and never serves this artifact.
const root = fileURLToPath(new URL('../dist/editor-probe-build/', import.meta.url))
let html = await readFile(join(root, 'mcp-editor-probe.html'), 'utf8')
const script = html.match(/<script type="module" crossorigin src="(\.\/assets\/[\w.-]+\.js)"><\/script>/)
const style = html.match(/<link rel="stylesheet" crossorigin href="(\.\/assets\/[\w.-]+\.css)">/)
if (!script || !style) throw Error('Unexpected editor-probe build layout')
const javascript = await readFile(join(root, 'assets', basename(script[1])))
const css = await readFile(join(root, 'assets', basename(style[1])))
const payload = bytes => gzipSync(bytes, { level: 9 }).toString('base64')
// Both payloads are fixed, built assets, not document text or tool data.
// An inline module preserves the original document base; blob imports have
// a non-hierarchical import.meta.url and broke relative URL construction.
const loader = `<script type="module">
window.probeCspViolations = [];
document.addEventListener('securitypolicyviolation', event => window.probeCspViolations.push({ directive: event.violatedDirective, blocked: event.blockedURI }));
const unpack = async encoded => new Response(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const style = document.createElement('style');
style.textContent = await unpack('${payload(css)}');
document.head.appendChild(style);
const script = document.createElement('script');
script.type = 'module';
script.textContent = await unpack('${payload(javascript)}');
document.head.appendChild(script);
</script>`
html = html.replace(script[0], () => loader).replace(style[0], '')
  .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'wasm-unsafe-eval\' blob:; style-src \'unsafe-inline\'; img-src data: blob:; font-src data: blob:; worker-src blob: data:; connect-src blob: data:">')
const bytes = Buffer.byteLength(html)
// The pinned MCP SDK defaults to a 10 MiB stdio read buffer, with protocol
// envelope overhead. Leave headroom rather than increasing the client limit.
if (bytes >= 9 * 1024 * 1024) throw Error('Experimental inline HTML exceeded 9 MiB')
await writeFile(new URL('../dist/editor-probe.html', import.meta.url), html)
await rm(root, { recursive: true, force: true })
console.log(`Synthetic editor probe: ${bytes} compressed HTML bytes (not a production asset budget)`)

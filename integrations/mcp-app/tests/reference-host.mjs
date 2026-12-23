import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'

// Same official AppBridge for both direct MCP and Codex AppServer acceptance.
// The iframe is the host-owned MCP Apps sandbox; there is no iframe inside the View.
export async function createReferenceHost(html, initial, invokeMcp, { secureOrigin = false } = {}) {
  let browser
  try {
    const adapter = await build({ stdin: { contents: `
      import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
      window.startHost = async (html, initial) => {
        const iframe = document.createElement('iframe');
        iframe.id = 'view'; iframe.setAttribute('sandbox','allow-scripts');
        iframe.style.cssText = 'width:760px;height:700px;border:0';
        document.body.appendChild(iframe);
        const bridge = new AppBridge(null, {name:'Tylina test host',version:'1'}, {serverTools:{},updateModelContext:{text:{}}},
          {hostContext:{locale:'en-US',theme:'light',displayMode:'inline',availableDisplayModes:['inline','fullscreen']}});
        window.updateHost = (context) => bridge.setHostContext(context);
        bridge.onrequestdisplaymode = async ({mode}) => ({mode});
        bridge.onupdatemodelcontext = async (params) => { window.sharedContext = params; return {}; };
        bridge.oncalltool = (params) => window.invokeMcp(params);
        bridge.oninitialized = () => {
          void bridge.sendToolInput({arguments:{}}).then(() => bridge.sendToolResult(initial));
        };
        await bridge.connect(new PostMessageTransport(iframe.contentWindow,iframe.contentWindow));
        iframe.srcdoc = html;
      };
    `, resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false, format:'iife', platform:'browser', minify:true })
    browser = await chromium.launch({ headless: true })
    const page = await browser.newPage({ viewport: { width: 800, height: 760 } })
    const errors = []
    const blockedRequests = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.exposeFunction('invokeMcp', invokeMcp)
    if (secureOrigin) {
      const origin = 'http://127.0.0.1:4198/'
      await page.route('**/*', route => {
        if (route.request().url() === origin) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' })
        // No separate HTTP assets or network services are available to the View.
        if (route.request().frame().parentFrame()) blockedRequests.push(route.request().url())
        return route.abort('blockedbyclient')
      })
      await page.goto(origin)
    } else await page.setContent('<!doctype html><html><body></body></html>')
    await page.addScriptTag({ content: adapter.outputFiles[0].text })
    await page.evaluate(async ({ html, initial }) => window.startHost(html, initial), { html, initial })
    const frame = page.frameLocator('#view')
    return { browser, page, frame, errors, blockedRequests }
  } catch (error) {
    await browser?.close()
    throw error
  }
}

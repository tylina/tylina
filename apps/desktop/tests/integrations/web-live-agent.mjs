import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readBrowserWorkspace } from './web-live-workspace.mjs';
import { verifyLiveSelection } from './web-live-selection.mjs';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const { chromium, expect } = createRequire(join(root, 'apps/web/package.json'))('@playwright/test');
let apiKey = process.env.TYLINA_LIVE_API_KEY?.trim() ?? '';
delete process.env.TYLINA_LIVE_API_KEY;
if (!apiKey) throw new Error('Set TYLINA_LIVE_API_KEY to explicitly enable this paid, live DeepSeek check.');
// No trace, HAR, request bodies, keys or browser storage are written to test artifacts.
const browser = await chromium.launch({ headless: Boolean(process.env.CI) });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage(); page.setDefaultTimeout(30_000);
const images = process.env.TYLINA_LIVE_IMAGES === '1';
const effort = process.env.TYLINA_LIVE_EFFORT;
const requestedEfforts = [];
const statuses = []; let sent = 0, imageInputs = 0;
page.on('response', r => { if (new URL(r.url()).origin === 'https://api.deepseek.com') {
  statuses.push({ path: new URL(r.url()).pathname, status: r.status() });
  console.log('DeepSeek HTTP', new URL(r.url()).pathname, r.status());
} });
page.on('request', r => {
  if (r.url() !== 'https://api.deepseek.com/chat/completions') return;
  sent++;
  requestedEfforts.push(r.postDataJSON().reasoning_effort);
  // Observe only image-input counts, never record messages or credentials.
  imageInputs += r.postDataJSON().messages.flatMap(m=>Array.isArray(m.content) ? m.content : [])
    .filter(part=>part.type==='image_url' && part.image_url.url.startsWith('data:image/png;base64,')).length;
});
const workspace = () => readBrowserWorkspace(page);
const saved = async () => { const w = await workspace(); return w?.files[w.mainFilePath]?.contents ?? null; };
const pdf = async () => Object.entries((await workspace())?.resources ?? {}).find(([path])=>path.endsWith('/exports/DeepSeek.pdf'))?.[1];
try {
  await page.addInitScript(() => localStorage.setItem('tylina.locale','en'));
  await page.goto(process.env.TYLINA_LIVE_URL || 'https://tylina.github.io/app/');
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status','success',{timeout:90_000});
  await expect.poll(saved).not.toBeNull();
  const original = await saved();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  const settings = page.getByRole('dialog',{name:'Settings',exact:true});
  await settings.locator('[data-settings-category="agent"]').click();
  await settings.getByRole('button',{name:'Add connection',exact:true}).click();
  await settings.getByLabel('API key',{exact:true}).fill(apiKey);
  await settings.getByRole('button',{name:'Load models',exact:true}).click();
  const model = settings.getByRole('combobox',{name:'Model',exact:true});
  await expect(model).not.toHaveValue('',{timeout:40_000});
  const models = await model.locator('option').evaluateAll(xs=>xs.map(x=>x.value).filter(Boolean));
  console.log('Available models', JSON.stringify(models));
  const selected = process.env.TYLINA_LIVE_MODEL || 'deepseek-v4-flash';
  expect(models).toContain(selected);
  await model.selectOption(selected); console.log('Selected',selected);
  if (images) await settings.getByLabel('This model supports images',{exact:true}).check();
  await settings.getByRole('button',{name:'Save connection',exact:true}).click();
  await expect(settings.getByLabel('API key',{exact:true})).not.toBeVisible();
  await settings.getByRole('radio',{name:'Default connection: DeepSeek',exact:true}).check();
  await settings.locator('.appSettingsClose').click();
  const agent = page.locator('#web-toolbar').getByRole('button',{name:'Agent',exact:true});
  if(await agent.isVisible()) await agent.click();
  else { await page.getByRole('button',{name:'Tools',exact:true}).click(); await page.getByRole('menuitem',{name:'Agent',exact:true}).click(); }
  const prompt = page.getByLabel('Ask the Agent to work in this document…',{exact:true});
  await expect(prompt).toBeEnabled();
  if (process.env.TYLINA_LIVE_HARNESS) {
    await page.locator('.workspaceAgentSessionConfigSummary').click();
    const harness = page.getByRole('combobox', { name: 'Agent harness', exact: true });
    await harness.selectOption(process.env.TYLINA_LIVE_HARNESS);
    await expect(harness).toHaveValue(process.env.TYLINA_LIVE_HARNESS);
    await page.keyboard.press('Escape');
    console.log('Harness', process.env.TYLINA_LIVE_HARNESS);
  }
  if (effort) {
    await page.locator('.workspaceAgentSessionConfigSummary').click();
    await page.getByRole('combobox', { name: 'Reasoning effort', exact: true }).selectOption(effort);
    await expect(page.getByRole('combobox', { name: 'Reasoning effort', exact: true })).toHaveValue(effort);
    await page.screenshot({ path: join(root, '.benchmarks/web-live-effort.png') });
    await page.keyboard.press('Escape');
  }
  await prompt.fill('This is an empty disposable test document. Use your real workspace tools to read its main file and then replace it with a short Typst document titled "DeepSeek browser verification", containing the exact sentence "Edited by a real model through browser tools." and the equation $ x^2 + y^2 = z^2 $. Compile and validate the final document with your tools, then export a PDF to exports/DeepSeek.pdf. Keep this task small; do not install templates or create unrelated files. Finally say briefly what you actually verified.' +
    (images ? ' Render page 1 with the Tylina page-rendering tool. Inspect the actual returned PNG image and describe the heading and equation you can see.' : ''));
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.getByRole('button',{name:'Stop',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Stop',exact:true})).not.toBeVisible({timeout:240_000});
  const panel = page.getByRole('complementary',{name:'Agent',exact:true});
  expect((await panel.getByRole('alert').allTextContents()).filter(x=>x.trim())).toEqual([]);
  if (images) expect(imageInputs).toBeGreaterThan(0);
  await expect.poll(saved,{timeout:60_000}).toContain('Edited by a real model through browser tools.');
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status','success');
  const changed = await saved();
  expect(Buffer.from((await pdf()).contentsBase64,'base64').subarray(0,5).toString()).toBe('%PDF-');
  await page.screenshot({path:join(root,'.benchmarks/web-live-deepseek.png')});
  await page.getByRole('button',{name:'Split',exact:true}).click();
  await page.getByTestId('monaco-source-editor').click({position:{x:100,y:12}});
  await page.keyboard.press('ControlOrMeta+Z');
  await expect.poll(pdf).toBeUndefined();
  expect(await saved()).toBe(changed);
  await page.keyboard.press('ControlOrMeta+Z');
  await expect.poll(saved).toBe(original);
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect.poll(saved).toBe(changed);
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect.poll(pdf).toBeTruthy();
  await page.reload();
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status','success');
  await expect.poll(saved).toBe(changed);
  const requestsBeforeRestore=sent;
  if (!await prompt.isVisible()) await page.locator('#web-toolbar').getByRole('button',{name:'Agent',exact:true}).click();
  await expect(prompt).toBeEnabled();
  await expect(page.locator('.workspaceAgentIdentity strong')).toContainText('This is an empty disposable test document.');
  await expect(panel).toContainText('DeepSeek browser verification');
  expect(sent).toBe(requestsBeforeRestore);
  if (process.env.TYLINA_LIVE_FOLLOWUP_MODEL) {
    await page.locator('.workspaceAgentSessionConfigSummary').click();
    await page.getByRole('combobox', { name: 'Model', exact: true }).selectOption(process.env.TYLINA_LIVE_FOLLOWUP_MODEL);
    await page.keyboard.press('Escape');
    console.log('Follow-up model', process.env.TYLINA_LIVE_FOLLOWUP_MODEL);
  }
  await prompt.fill('One more verification: read the main file and validate the current document with your tools, without modifying any file. Keep the answer short.');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.getByRole('button',{name:'Stop',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Stop',exact:true})).not.toBeVisible({timeout:180_000});
  expect(await saved()).toBe(changed);
  expect(sent).toBeGreaterThan(requestsBeforeRestore);
  expect((await panel.getByRole('alert').allTextContents()).filter(x=>x.trim())).toEqual([]);
  await page.screenshot({path:join(root,'.benchmarks/web-live-deepseek.png')});
  if (process.env.TYLINA_LIVE_SELECTION === '1') await verifyLiveSelection({ page, expect, saved, prompt, panel });
  if (effort) expect(requestedEfforts.every(value => value === effort)).toBe(true);
  console.log('Verified request efforts', JSON.stringify(requestedEfforts));
  console.log('PASS: browser-origin real model discovery, streaming Agent tools, real WASM compilation, exact Undo/Redo and reload persistence.',JSON.stringify({selected,sent,imageInputs,statuses}));
} catch(error) {
  console.error(String(error).replaceAll(apiKey,'[REDACTED]').slice(0,3500));
  console.error('Visible errors',JSON.stringify(await page.getByRole('alert').allTextContents()).replaceAll(apiKey,'[REDACTED]'));
  process.exitCode=1;
} finally { apiKey=''; await context.close(); await browser.close(); }

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readBrowserWorkspace } from './web-live-workspace.mjs';

if (process.env.TYLINA_LIVE_GITHUB !== '1') throw new Error('Set TYLINA_LIVE_GITHUB=1 to enable the authenticated GitHub check.');
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const { chromium, expect } = createRequire(join(root, 'apps/web/package.json'))('@playwright/test');
const repository = 'tylina/tylina-issues';
const branch = `acceptance/browser-${Date.now()}-${process.pid}`;
const filename = 'web-acceptance.typ';
const initial = '= Browser Git verification\n\nThe first shared draft.\n';
const edited = initial + '\nWritten in the browser and pushed to GitHub.\n';
const incoming = edited + '\nA remote revision reviewed in the browser.\n';
const github = (path, method = 'GET', body) => {
  const args = ['api', path, '--method', method];
  if (body) args.push('--input', '-');
  const response = execFileSync('gh', args, { encoding: 'utf8', input: body ? JSON.stringify(body) : undefined,
    stdio: ['pipe', 'pipe', 'pipe'] });
  return response.trim() ? JSON.parse(response) : null;
};
let created = false, browser;
try {
  const { default_branch: base } = github(`repos/${repository}`);
  const head = github(`repos/${repository}/git/ref/heads/${base}`).object.sha;
  github(`repos/${repository}/git/refs`, 'POST', { ref: `refs/heads/${branch}`, sha: head });
  created = true;
  github(`repos/${repository}/contents/${filename}`, 'PUT', { branch, message: 'Create disposable browser acceptance document', content: Buffer.from(initial).toString('base64') });
  console.log('Created isolated acceptance branch:', branch);
  browser = await chromium.launch({ headless: Boolean(process.env.CI) });
  // No trace, HAR, credential screenshot or browser-storage artifact is recorded.
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(45_000);
  await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'));
  const url = new URL(process.env.TYLINA_LIVE_URL || 'https://tylina.github.io/app/');
  url.searchParams.set('repo', `https://github.com/${repository}`);
  url.searchParams.set('ref', branch); url.searchParams.set('main', filename);
  const saved = async () => { const workspace = await readBrowserWorkspace(page); return workspace?.files[workspace.mainFilePath]?.contents ?? null; };
  await page.goto(url.href);
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success', { timeout: 90_000 });
  await expect.poll(saved, { timeout: 45_000 }).toBe(initial);
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Git', exact: true }).click();
  const panel = page.locator('.workspaceSidebarToolPanel').filter({ has: page.locator('.gitPanel') });
  await panel.getByRole('button', { name: 'Connect GitHub', exact: true }).click();
  const account = page.getByRole('dialog', { name: 'Connect GitHub', exact: true });
  await account.getByLabel('Personal access token', { exact: true }).waitFor();
  let token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try { await account.getByLabel('Personal access token', { exact: true }).fill(token); }
  catch { throw new Error('Could not enter the GitHub credential into the account dialog.'); }
  finally { token = ''; }
  await account.getByRole('button', { name: 'Connect GitHub', exact: true }).click();
  await expect(account).toBeHidden();
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  await page.getByTestId('monaco-source-editor').click({ position: { x: 120, y: 12 } });
  await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.insertText(edited);
  await expect.poll(saved).toBe(edited);
  await panel.getByRole('button', { name: 'Stage all changes', exact: true }).click();
  await expect(panel.getByRole('region', { name: 'Staged changes', exact: true }).locator('li')).toHaveCount(1);
  await panel.getByLabel('Commit message', { exact: true }).fill('Verify browser push against the real GitHub API');
  await panel.getByRole('button', { name: 'Commit staged changes', exact: true }).click();
  await expect(panel.getByLabel('Commit message', { exact: true })).toHaveValue('');
  await panel.getByRole('button', { name: /^Push/ }).click();
  await expect(panel.getByRole('region', { name: 'Local commits', exact: true })).toHaveCount(0, { timeout: 90_000 });
  const stored = github(`repos/${repository}/contents/${filename}?ref=${encodeURIComponent(branch)}`);
  assert.equal(Buffer.from(stored.content, 'base64').toString(), edited);
  console.log('PASS: browser-created commit and exact source bytes reached GitHub.');
  github(`repos/${repository}/contents/${filename}`, 'PUT', { branch, sha: stored.sha, message: 'Add remote acceptance revision', content: Buffer.from(incoming).toString('base64') });
  await panel.getByRole('button', { name: 'Pull…', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Review remote changes', exact: true });
  await expect(review).toBeVisible({ timeout: 90_000 });
  await expect(review).toContainText('A remote revision reviewed in the browser.');
  assert.equal(await saved(), edited);
  await review.getByRole('button', { name: 'Apply pull', exact: true }).click();
  await expect(review).toBeHidden(); await expect.poll(saved).toBe(incoming);
  await page.reload();
  await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success');
  await expect.poll(saved).toBe(incoming);
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Git', exact: true }).click();
  await panel.getByRole('button', { name: 'View commit history', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Version History', exact: true });
  await expect(history.locator('.gitCommitSubject h3')).toHaveText('Add remote acceptance revision');
  await expect(history.locator('.workspaceHistoryDiff')).toContainText('A remote revision reviewed in the browser.');
  await history.getByRole('button', { name: 'View parent commit', exact: true }).click();
  await expect(history.locator('.gitCommitSubject h3')).toHaveText('Verify browser push against the real GitHub API');
  await page.screenshot({ path: join(root, '.benchmarks/web-live-github-history.png') });
  console.log('PASS: real GitHub pull, read-only review, refresh recovery and immutable parent comparison.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Live GitHub verification failed.');
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (created) {
    github(`repos/${repository}/git/refs/heads/${branch}`, 'DELETE');
    console.log('Removed acceptance branch:', branch);
  }
}

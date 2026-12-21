// Rendered check: serve the built UI (mock bridge), drive it in Chromium, save screenshots, and fail on
// any console error or missing behaviour. Run with `npm run e2e` after `npm run build`.
import { createServer } from 'node:http';
import { existsSync, readdirSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../dist/gifbox-ui/browser/', import.meta.url));
const shots = fileURLToPath(new URL('../e2e-screenshots/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

await mkdir(shots, { recursive: true });
// Playwright wants the exact browser build it shipped with; when that is not downloaded, use any
// installed Chromium (GIFBOX_CHROMIUM overrides the search).
function installedChromium() {
  if (process.env.GIFBOX_CHROMIUM) return process.env.GIFBOX_CHROMIUM;
  if (existsSync(chromium.executablePath())) return undefined;
  const dir = join(process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache', 'ms-playwright'));
  if (!existsSync(dir)) return undefined;
  const found = readdirSync(dir)
    .filter((d) => d.startsWith('chromium_headless_shell-'))
    .sort()
    .reverse()
    .flatMap((d) => readdirSync(join(dir, d)).map((s) => join(dir, d, s, 'chrome-headless-shell')))
    .find(existsSync);
  return found;
}
const browser = await chromium.launch({ executablePath: installedChromium() });
const errors = [];
const page = await browser.newPage({ viewport: { width: 960, height: 680 }, deviceScaleFactor: 1 });
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => errors.push(`request failed: ${r.url().slice(0, 80)}`));
// Nothing may leave the machine: the only requests are to the local server or inline data.
page.on('request', (r) => {
  const u = r.url();
  if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) errors.push(`outside request: ${u.slice(0, 80)}`);
});

const settle = () => page.waitForTimeout(450);
const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) });

try {
  await page.goto(base);
  await page.waitForSelector('[data-testid=query]');
  check(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'query'), 'search box has the focus on open');
  check((await page.locator('[data-testid=results]').count()) === 0, 'no results before a query');
  check((await page.locator('[data-testid=launch-settings]').count()) === 1, 'search landing offers a launchpad');
  await page.waitForSelector('[data-testid=setup-banner]');
  check((await page.locator('[data-testid=setup-banner]').count()) === 1, 'setup banner shows on an unfinished install');
  await page.waitForSelector('[data-testid=recent]');
  check((await page.locator('[data-testid=recent]').innerText()).includes('facepalm'), 'recent searches show on the landing');
  await settle();
  await shot('landing');

  // Type a query: results appear live, and Enter copies the top hit with a visible confirmation.
  await page.fill('[data-testid=query]', 'happy dance');
  await page.waitForSelector('[data-testid=results] [data-testid=card]');
  const cards = await page.locator('[data-testid=card]').count();
  check(cards >= 2, `results grid shows hits (${cards})`);
  check((await page.locator('[data-testid=skipped]').innerText()).includes('TENOR_API_KEY'), 'skipped strip names TENOR_API_KEY');
  check((await page.locator('[data-testid=copied]').count()) === 0, 'no confirmation before Enter');
  await settle();
  await shot('search');
  await page.press('[data-testid=query]', 'Enter');
  await page.waitForSelector('[data-testid=copied]');
  check(/Copied/.test(await page.locator('[data-testid=copied]').innerText()), 'Enter shows a copied confirmation');
  await shot('copied');

  // Command palette: jump away and back without touching the mouse.
  await page.keyboard.press('Control+K');
  await page.waitForSelector('[data-testid=palette-input]');
  await page.fill('[data-testid=palette-input]', 'taste');
  await page.press('[data-testid=palette-input]', 'Enter');
  await page.waitForSelector('[data-testid=nav-taste][aria-current=page]');
  check(true, 'command palette jumps to a screen');
  await page.click('[data-testid=nav-search]');
  await page.waitForSelector('[data-testid=results] [data-testid=card]');

  // Other ideas become chips; trying one searches through the variant.
  await page.getByRole('button', { name: /Other ideas/ }).click();
  await page.waitForSelector('[data-testid=ideas] .chip');
  const chips = await page.locator('[data-testid=ideas] .chip').count();
  check(chips >= 1, `other ideas offers variant chips (${chips})`);
  await page.locator('[data-testid=ideas] .chip').first().click();
  await page.waitForSelector('[data-testid=ideas] .chip.on');
  await page.locator('[data-testid=card] .pic').nth(1).click();
  await page.waitForSelector('[data-testid=copied]');

  // Editor: pick a GIF from the results, add a caption, the preview changes.
  await page.locator('[data-testid=card] button[aria-label=Edit]').first().click();
  await page.waitForSelector('[data-testid=preview] img');
  const before = await page.locator('[data-testid=preview] img').getAttribute('src');
  await page.fill('[data-testid=top]', 'WHEN IT SHIPS');
  await page.waitForFunction((b) => document.querySelector('[data-testid=preview] img')?.getAttribute('src') !== b, before);
  check(true, 'editor preview changes with a caption');
  await settle();
  await shot('editor');

  for (const [id, name] of [['history', 'history'], ['taste', 'taste'], ['lab', 'lab'], ['settings', 'doctor']]) {
    await page.click(`[data-testid=nav-${id}]`);
    await settle();
    await shot(name);
  }
  check((await page.locator('[data-testid=doctor] li').count()) >= 1, 'doctor lists checks');
  check((await page.locator('[data-testid=setup-overview]').innerText()).includes('to finish'), 'settings shows setup progress');

  // Settings: create the local folder, save a key, then clear it with double confirmation.
  await page.click('[data-testid=folder-create]');
  await page.waitForSelector('[data-testid=folder-ready]');
  check((await page.locator('[data-testid=folder-ready]').innerText()).includes('~/Pictures/gifs'), 'settings creates the local GIF folder');
  const keyInput = page.locator('[data-testid=env-GIPHY_API_KEY]');
  check((await keyInput.getAttribute('type')) === 'password', 'keys stay masked');
  await keyInput.fill('demo-key-value');
  await page.click('[data-testid=env-save]');
  await page.waitForSelector('[data-testid=env-saved]');
  check((await keyInput.inputValue()) === '', 'saved key is never shown again');
  await page.click('[data-testid=env-clear-GIPHY_API_KEY]');
  await page.waitForFunction(() => document.querySelector('[data-testid=env-clear-GIPHY_API_KEY]')?.textContent?.includes('Confirm'));
  check((await page.locator('[data-testid=env-clear-GIPHY_API_KEY]').innerText()).includes('Confirm'), 'clear asks for confirmation');
  await page.click('[data-testid=env-clear-GIPHY_API_KEY]');
  await page.waitForFunction(() => document.querySelector('[data-testid=env-saved]')?.textContent?.includes('cleared'));
  check(true, 'stored key can be cleared from the app');
  await page.fill('[data-testid=env-GIFBOX_HOTKEY]', 'Alt+Space');
  await page.click('[data-testid=env-save]');
  await page.waitForFunction(() => document.querySelector('[data-testid=setup-overview]')?.textContent?.includes('Alt+Space'));
  check(true, 'a new hotkey is saved and applied');
  await page.locator('[data-testid=group-sources]').scrollIntoViewIfNeeded();
  await settle();
  await shot('settings-fields');
  await page.locator('[data-testid=setup-overview]').scrollIntoViewIfNeeded();
  await shot('settings-setup');
  await page.click('[data-testid=nav-history]');
  await page.waitForSelector('[data-testid=events] li');
  const kinds = await page.locator('[data-testid=events] .kind').allInnerTexts();
  check(kinds.includes('search') && kinds.includes('copy'), `history records what happened (${[...new Set(kinds)].join(', ')})`);

  // History: find narrows it, Use again copies a past GIF, Undo records itself.
  const allEvents = await page.locator('[data-testid=events] li').count();
  await page.fill('[data-testid=history-find]', 'party time');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid=events] li').length < n, allEvents);
  check((await page.locator('[data-testid=events] li').count()) === 1, 'history find narrows to matching event');
  await page.fill('[data-testid=history-find]', '');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid=events] li').length >= n, allEvents);
  await page.locator('[data-testid=reuse]').first().click();
  await page.waitForSelector('[data-testid=copied]');
  check(/Copied/.test(await page.locator('[data-testid=copied]').innerText()), 'history use again copies the GIF');
  await page.click('[data-testid=undo]');
  await page.waitForFunction(() => document.querySelector('[data-testid=events] .kind')?.textContent?.trim() === 'undo');
  check(true, 'history undo shows its own event');
  await shot('history');

  await page.click('[data-testid=nav-lab]');
  await page.waitForSelector('[data-testid=lab] .lab-row', { timeout: 3000 }).catch(() => {});
  check((await page.locator('[data-testid=lab] .lab-row').count()) >= 1, 'lab shows variant bars');

  // Generate shows spend as a plain number.
  await page.click('[data-testid=nav-generate]');
  await page.fill('[data-testid=prompt]', 'a cat shipping a release');
  await page.getByRole('button', { name: /Generate and copy/ }).click();
  await page.waitForSelector('[data-testid=generated]');
  check(/Spent so far: \$\d/.test(await page.locator('[data-testid=spend]').innerText()), 'generate shows spend');
  await shot('generate');
  await page.click('[data-testid=edit-generated]');
  await page.waitForSelector('[data-testid=preview] img');
  check(true, 'generated GIF opens in the editor');

  // A fresh start (no history) shows friendly empty states rather than blanks.
  await page.goto(`${base}?empty`);
  await page.click('[data-testid=nav-taste]');
  await page.waitForSelector('[data-testid=taste-empty]');
  check(/No history yet/.test(await page.locator('[data-testid=taste-empty]').innerText()), 'taste says "No history yet" on an empty home');
  await page.click('[data-testid=nav-history]');
  await settle();
  check(/Nothing here yet/.test(await page.locator('main').innerText()), 'history empty state');
  await shot('taste-empty');

  check(errors.length === 0, `zero console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failures.push(`crashed: ${e.message}`);
  console.log(`FAIL ${e.message}`);
  await shot('failure').catch(() => {});
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\nrendered check passed');

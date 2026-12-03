import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const playwrightModuleSpec =
  process.env.PLAYWRIGHT_MODULE ||
  (fsSync.existsSync('/Volumes/Dev/mira-imessage/node_modules/playwright/index.mjs')
    ? '/Volumes/Dev/mira-imessage/node_modules/playwright/index.mjs'
    : 'playwright');
const { chromium } = await import(playwrightModuleSpec);

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CARGO_TARGET_DIR =
  process.env.CARGO_TARGET_DIR ||
  (fsSync.existsSync('/Volumes/Dev/.cargo-target') ? '/Volumes/Dev/.cargo-target' : path.join(REPO_ROOT, 'target'));
const BINARY = path.join(CARGO_TARGET_DIR, 'debug', 'dopa-api');
const STATIC_DIR = path.join(REPO_ROOT, 'apps/web/dist');
const DATA_DIR = '/tmp/dopa-browser-qa-data';
const SHOTS_DIR = '/tmp/dopa-qa-shots';

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 18790;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(url, timeoutMs = 45000) {
  const start = Date.now();
  let lastErr = '';
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return await res.json();
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}/api/health (lastErr=${lastErr})`);
}

async function checkHorizontalOverflow(page, label) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    dims.scrollWidth <= dims.innerWidth,
    `${label}: horizontal overflow detected (scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth})`,
  );
}

async function main() {
  await fs.rm(DATA_DIR, { recursive: true, force: true });
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.rm(SHOTS_DIR, { recursive: true, force: true });
  await fs.mkdir(SHOTS_DIR, { recursive: true });

  const port = await findFreePort();
  const BASE_URL = `http://127.0.0.1:${port}`;

  const server = spawn(BINARY, [], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      DOPA_BIND: `127.0.0.1:${port}`,
      DOPA_DATA_DIR: DATA_DIR,
      DOPA_STATIC_DIR: STATIC_DIR,
      RUST_LOG: 'info',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLogs = '';
  server.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

  let browser;
  try {
    const health = await waitForHealth(BASE_URL);
    assert.equal(health.status, 'ok');
    assert.equal(health.service, 'dopa-api');
    assert.equal(health.algorithm, 'ML-DSA-65');
    assert.equal(health.ledgerValid, true);

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      colorScheme: 'dark',
    });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const unexpectedHttpErrors = [];
    let allowX402Challenge = false;

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        if (allowX402Challenge && msg.text().includes('402')) return;
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      const status = res.status();
      if (status >= 400) {
        if (allowX402Challenge && status === 402 && res.url().includes('/api/markets/x402/signal')) {
          return;
        }
        unexpectedHttpErrors.push(`${status} ${res.url()}`);
      }
    });

    // 1. Landing `/` (Dark 1440, Light 1440, Mobile 390)
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);

    const fontsOk = await page.evaluate(() => document.fonts.size > 0);
    assert.ok(fontsOk, 'Web fonts did not load cleanly');

    const landingTitle = await page.locator('.hero-title').innerText();
    assert.ok(landingTitle.includes('Dopa'), `Expected Dopa hero title, got: ${landingTitle}`);

    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img')).filter((img) => !img.complete || img.naturalWidth === 0).length,
    );
    assert.equal(brokenImages, 0, 'Found broken images on /');

    await checkHorizontalOverflow(page, 'landing-dark-1440');
    await page.click('.hero-mascot-slot');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS_DIR, '01-landing-dark-1440.png') });

    // Scroll to StorySection & trigger header morph + live SSE run
    await page.locator('#how-it-works').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await page.waitForTimeout(350);
    const isScrolled = await page.evaluate(() =>
      document.querySelector('.site-header')?.classList.contains('is-scrolled'),
    );
    assert.equal(isScrolled, true, 'Header did not morph on scroll');

    const firstChip = page.locator('.scenario-chip').first();
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/demo/chat/stream') && res.status() === 200),
      firstChip.click(),
    ]);
    await page.waitForTimeout(200);

    // Hold 0.6s to Approve verification on VerifySection
    const holdBtn = page.locator('.hold-btn');
    await holdBtn.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const box = await holdBtn.boundingBox();
    assert.ok(box, 'Hold button missing');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(90);
    await page.mouse.up();
    await page.waitForTimeout(120);
    assert.ok((await holdBtn.innerText()).includes('Hold to approve'), 'Quick tap should not approve');

    await page.mouse.down();
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/demo/approvals/chk_rel_2_4/approve') && res.status() === 200,
      ),
      page.waitForTimeout(800),
    ]);
    await page.mouse.up();
    await page.waitForTimeout(200);
    assert.ok((await holdBtn.innerText()).includes('Signed (approved)'), 'Hold 0.6s did not approve');

    // Light theme 1440x900
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.click('.header-actions .icon-btn');
    await page.waitForTimeout(200);
    await checkHorizontalOverflow(page, 'landing-light-1440');
    await page.screenshot({ path: path.join(SHOTS_DIR, '02-landing-light-1440.png') });

    // Mobile 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await checkHorizontalOverflow(page, 'landing-light-390');
    await page.screenshot({ path: path.join(SHOTS_DIR, '03-landing-mobile-390.png') });

    // Switch back to dark & desktop 1280x800 for /workspace?view=markets
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.click('.header-actions .icon-btn');
    await page.waitForTimeout(150);

    // 2. /workspace?view=markets at 1280x800 sidebar check + 1440x900 interactive 4-track flows
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE_URL}/workspace?view=markets`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="markets-desk-view"]');

    const sidebarAudit = await page.evaluate(() => {
      const rooms = document.querySelectorAll('[data-testid="sidebar-rooms-group"] .ws-room-subitem').length;
      const sessions = document.querySelectorAll('[data-testid="sidebar-sessions-box"] .ws-session-pill-row').length;
      const lastRoom = Array.from(document.querySelectorAll('[data-testid="sidebar-rooms-group"] .ws-room-subitem')).at(-1);
      const lastRoomRect = lastRoom ? lastRoom.getBoundingClientRect() : null;
      return {
        rooms,
        sessions,
        lastRoomBottom: lastRoomRect ? Math.round(lastRoomRect.bottom) : 0,
      };
    });
    assert.equal(sidebarAudit.rooms, 5, 'Expected 5 market rooms in sidebar');
    assert.ok(sidebarAudit.sessions >= 4, 'Expected at least 4 switch sessions in sidebar');
    assert.ok(sidebarAudit.lastRoomBottom <= 800, `Rooms group clipped below 800px: ${sidebarAudit.lastRoomBottom}`);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);

    // Flow A: Tachi x402 HTTP 402 -> Pay 250 sats -> HTTP 200
    allowX402Challenge = true;
    await page.click('[data-testid="x402-request-btn"]');
    await page.waitForSelector('[data-testid="x402-challenge-box"]');
    assert.ok(
      (await page.locator('[data-testid="x402-status-pill"]').innerText()).includes('402'),
      'Expected HTTP 402 Required pill',
    );
    allowX402Challenge = false;

    await page.click('[data-testid="x402-pay-btn"]');
    await page.waitForSelector('[data-testid="x402-signal-box"]');
    assert.ok(
      (await page.locator('[data-testid="x402-status-pill"]').innerText()).includes('200'),
      'Expected HTTP 200 Unlocked pill after Tachi payment',
    );

    // Flow B: Uniswap v4 quote & stage warrant ($1,850 > $500 ENS autoCap)
    await page.fill('[data-testid="uniswap-notional-input"]', '1850');
    await page.fill('[data-testid="uniswap-slippage-input"]', '25');
    await page.click('[data-testid="uniswap-quote-btn"]');
    await page.waitForSelector('[data-testid="uniswap-quote-box"]');
    assert.equal(
      await page.locator('[data-testid="uniswap-verdict-pill"]').innerText(),
      'REQUIRE_HUMAN_HOLD',
    );
    await page.click('[data-testid="uniswap-stage-btn"]');
    await page.waitForSelector('[data-testid="uniswap-stage-status"]');
    assert.ok(
      (await page.locator('[data-testid="uniswap-stage-status"]').innerText()).includes('Staged'),
      'Expected staged checkpoint confirmation',
    );

    // Flow C: ENS policy update
    await page.fill('[data-testid="ens-autocap-input"]', '600');
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/markets/ens/policy/') && res.status() === 200),
      page.click('[data-testid="ens-save-btn"]'),
    ]);

    // Flow D: Hedera self-sustaining fee settlement
    const earnedBefore = await page.locator('[data-testid="hedera-earned-val"]').innerText();
    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/markets/hedera/settle') && res.status() === 200),
      page.click('[data-testid="hedera-earn-btn"]'),
    ]);
    await page.waitForTimeout(150);
    const earnedAfter = await page.locator('[data-testid="hedera-earned-val"]').innerText();
    assert.notEqual(earnedBefore, earnedAfter, 'Hedera earned fees did not update');

    await checkHorizontalOverflow(page, 'markets-dark-1440');
    await page.screenshot({ path: path.join(SHOTS_DIR, '04-markets-dark-1440.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await checkHorizontalOverflow(page, 'markets-dark-390');
    await page.screenshot({ path: path.join(SHOTS_DIR, '05-markets-mobile-390.png') });

    // 3. /deck & /updates routes
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/deck`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="deck-view"]');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    assert.ok((await page.locator('.deck-counter').innerText()).includes('02 / 08'));
    await checkHorizontalOverflow(page, 'deck-dark-1440');
    await page.screenshot({ path: path.join(SHOTS_DIR, '06-deck-dark-1440.png') });

    await page.goto(`${BASE_URL}/updates`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.updates-title');
    assert.ok((await page.locator('.updates-title').innerText()).includes('Dopa'));
    await checkHorizontalOverflow(page, 'updates-dark-1440');

    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(unexpectedHttpErrors, [], `Unexpected HTTP errors: ${unexpectedHttpErrors.join(' | ')}`);

    console.log('ALL_DOPA_BROWSER_QA_PASSED');
  } catch (err) {
    console.error('SERVER_LOGS:\n', serverLogs);
    throw err;
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
    await fs.rm(DATA_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

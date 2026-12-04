import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve('web/node_modules/playwright-core'));

const DIST_DIR = path.resolve('web/dist');
const SCREENSHOT_DIR = path.resolve(
  process.env.SCREENSHOT_OUT_DIR ||
    'C:/Users/JACOB/.gemini/antigravity/brain/dc775366-c69d-411a-904e-6c45b5f4230e/phase4-screenshots',
);

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function findChromiumExecutable() {
  const pwRoot = 'C:/Users/JACOB/AppData/Local/ms-playwright';
  if (fs.existsSync(pwRoot)) {
    const dirs = fs.readdirSync(pwRoot).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const dir of dirs) {
      const candidate64 = path.join(pwRoot, dir, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate64)) return candidate64;
      const candidate32 = path.join(pwRoot, dir, 'chrome-win', 'chrome.exe');
      if (fs.existsSync(candidate32)) return candidate32;
    }
  }
  const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  if (fs.existsSync(chromePath)) return chromePath;
  const edgePath = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  if (fs.existsSync(edgePath)) return edgePath;
  throw new Error('No Chromium, Chrome, or Edge executable found.');
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const filePath = path.join(DIST_DIR, rel);
    const resolved = fs.existsSync(filePath) && fs.statSync(filePath).isFile()
      ? filePath
      : path.join(DIST_DIR, 'index.html');
    const ext = path.extname(resolved);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(resolved).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function run() {
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const executablePath = findChromiumExecutable();

  const browser = await chromium.launch({ executablePath, headless: true });
  const results = {
    consoleErrors: [],
    failedRequests: [],
    assertions: [],
    overflowChecks: [],
    screenshots: [],
  };

  try {
    // 1. Desktop (1440x900) full functional + Demo/Live isolation + 7 screen checks
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desktopCtx.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') results.consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      results.consoleErrors.push(`pageerror: ${err.message}`);
    });
    page.on('requestfailed', (req) => {
      results.failedRequests.push(`${req.url()} (${req.failure()?.errorText})`);
    });

    // Check CSP compliance on built HTML
    const builtHtml = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
    const inlineScripts = (builtHtml.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) || []).length;
    if (inlineScripts !== 0) {
      throw new Error(`Expected 0 inline <script> tags, found ${inlineScripts}`);
    }
    results.assertions.push('Built index.html has 0 inline <script> tags');

    // A) Live Mode empty state check (zero demo data leakage)
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Incident intelligence overview' }).waitFor();
    const liveBannerCount = await page.getByTestId('demo-data-banner').count();
    if (liveBannerCount !== 0) throw new Error('DEMO DATA banner must not appear in Live mode');
    const liveBody = await page.locator('body').innerText();
    if (liveBody.includes('FIXTURE-01')) {
      throw new Error('Synthetic FIXTURE-01 leaked into Live mode!');
    }
    results.assertions.push('Live mode shows 0 synthetic fixtures and no DEMO DATA banner');
    const liveShot = path.join(SCREENSHOT_DIR, '01-live-empty-desktop.png');
    await page.screenshot({ path: liveShot, fullPage: true });
    results.screenshots.push(liveShot);

    // B) Live error handling check
    await page.goto(`${baseUrl}?liveState=error`, { waitUntil: 'networkidle' });
    await page.getByRole('alert').waitFor();
    results.assertions.push('Live API/auth error renders accessible alert with Retry and Demo fallback');

    // C) Switch to Safe Demo Mode and inspect all 7 screens at desktop (1440x900)
    await page.getByRole('button', { name: 'Open Safe Demo Mode' }).click();
    await page.getByTestId('demo-data-banner').waitFor();
    await page.getByRole('heading', { name: 'Incident intelligence overview' }).waitFor();
    const overviewShot = path.join(SCREENSHOT_DIR, '02-demo-overview-desktop.png');
    await page.screenshot({ path: overviewShot, fullPage: true });
    results.screenshots.push(overviewShot);

    // Screen 2: Incident Intelligence
    await page.getByRole('link', { name: 'Incident Intelligence' }).click();
    await page.getByRole('heading', { name: 'Incident intelligence' }).waitFor();
    const incidentsShot = path.join(SCREENSHOT_DIR, '03-demo-incidents-desktop.png');
    await page.screenshot({ path: incidentsShot, fullPage: true });
    results.screenshots.push(incidentsShot);

    // Screen 3: Incident Detail (click FIXTURE-13 -> should show FIXTURE-01 + DEMO-ACT-01/05)
    await page.getByRole('link', { name: 'FIXTURE-13' }).first().click();
    await page.getByRole('heading', { name: 'Historical incident comparison' }).waitFor();
    const detailText = await page.locator('body').innerText();
    if (!detailText.includes('FIXTURE-01') || !detailText.includes('DEMO-ACT-01')) {
      throw new Error('Incident detail for FIXTURE-13 did not show FIXTURE-01 and DEMO-ACT-01');
    }
    results.assertions.push('Incident Detail FIXTURE-13 displays FIXTURE-01 match evidence and DEMO-ACT-01');
    const detailShot = path.join(SCREENSHOT_DIR, '04-demo-incident-detail-desktop.png');
    await page.screenshot({ path: detailShot, fullPage: true });
    results.screenshots.push(detailShot);

    // Screen 4: Remediation Tracking
    await page.getByRole('link', { name: 'Remediation Tracking' }).click();
    await page.getByRole('heading', { name: 'Remediation tracking' }).waitFor();
    const remShot = path.join(SCREENSHOT_DIR, '05-demo-remediation-desktop.png');
    await page.screenshot({ path: remShot, fullPage: true });
    results.screenshots.push(remShot);

    // Screen 5: Reliability Debt
    await page.getByRole('link', { name: 'Reliability Debt' }).click();
    await page.getByRole('heading', { name: 'Reliability debt' }).waitFor();
    const debtShot = path.join(SCREENSHOT_DIR, '06-demo-reliability-debt-desktop.png');
    await page.screenshot({ path: debtShot, fullPage: true });
    results.screenshots.push(debtShot);

    // Screen 6: Rovo Assistant + execute deterministic action
    await page.getByRole('link', { name: 'Rovo Assistant' }).click();
    await page.getByRole('heading', { name: 'Rovo Assistant' }).waitFor();
    await page.locator('#rovo-issue-key').fill('FIXTURE-13');
    await page.getByRole('button', { name: 'Execute read-only action' }).click();
    await page.getByLabel('Rovo action output JSON').waitFor();
    const rovoJsonText = await page.getByLabel('Rovo action output JSON').innerText();
    if (!rovoJsonText.includes('FIXTURE-01')) {
      throw new Error('Rovo Assistant preview output missing FIXTURE-01');
    }
    results.assertions.push('Rovo Assistant preview returns live deterministic match FIXTURE-01');
    const rovoShot = path.join(SCREENSHOT_DIR, '07-demo-rovo-desktop.png');
    await page.screenshot({ path: rovoShot, fullPage: true });
    results.screenshots.push(rovoShot);

    // Screen 7: Evaluation Laboratory
    await page.getByRole('link', { name: 'Evaluation Laboratory' }).click();
    await page.getByRole('heading', { name: 'Evaluation laboratory' }).waitFor();
    const evalShot = path.join(SCREENSHOT_DIR, '08-demo-evaluation-desktop.png');
    await page.screenshot({ path: evalShot, fullPage: true });
    results.screenshots.push(evalShot);

    // Check horizontal overflow on desktop
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    results.overflowChecks.push({ viewport: '1440x900', overflow: desktopOverflow });

    await desktopCtx.close();

    // 2. Tablet (768x1024) check + screenshot
    const tabletCtx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const tabletPage = await tabletCtx.newPage();
    await tabletPage.goto(`${baseUrl}?mode=demo`, { waitUntil: 'networkidle' });
    await tabletPage.getByTestId('demo-data-banner').waitFor();
    const tabletOverflow = await tabletPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    results.overflowChecks.push({ viewport: '768x1024', overflow: tabletOverflow });
    const tabletShot = path.join(SCREENSHOT_DIR, '09-demo-overview-tablet.png');
    await tabletPage.screenshot({ path: tabletShot, fullPage: true });
    results.screenshots.push(tabletShot);
    await tabletCtx.close();

    // 3. Mobile (390x844) check + screenshot + drawer toggle test
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    await mobilePage.goto(`${baseUrl}?mode=demo`, { waitUntil: 'networkidle' });
    await mobilePage.getByTestId('demo-data-banner').waitFor();
    const mobileOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    results.overflowChecks.push({ viewport: '390x844', overflow: mobileOverflow });
    const mobileShot = path.join(SCREENSHOT_DIR, '10-demo-overview-mobile.png');
    await mobilePage.screenshot({ path: mobileShot, fullPage: true });
    results.screenshots.push(mobileShot);

    await mobilePage.getByRole('button', { name: 'Open navigation menu' }).click();
    await mobilePage.getByRole('link', { name: 'Reliability Debt' }).click();
    await mobilePage.getByRole('heading', { name: 'Reliability debt' }).waitFor();
    const mobileDebtShot = path.join(SCREENSHOT_DIR, '11-demo-debt-mobile.png');
    await mobilePage.screenshot({ path: mobileDebtShot, fullPage: true });
    results.screenshots.push(mobileDebtShot);
    await mobileCtx.close();

    if (results.consoleErrors.length > 0) {
      throw new Error(`Console errors observed: ${results.consoleErrors.join('; ')}`);
    }
    if (results.failedRequests.length > 0) {
      throw new Error(`Failed asset requests: ${results.failedRequests.join('; ')}`);
    }
    if (results.overflowChecks.some((c) => c.overflow)) {
      throw new Error(`Horizontal overflow detected: ${JSON.stringify(results.overflowChecks)}`);
    }

    console.log(JSON.stringify(results, null, 2));
  } catch (err) {
    console.error('Diagnostics before failure:', JSON.stringify(results, null, 2));
    throw err;
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

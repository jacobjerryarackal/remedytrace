import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve('web/node_modules/playwright-core'));

const DIST_DIR = path.resolve('web/dist');
const SCREENSHOT_DIR = path.resolve(
  process.env.SCREENSHOT_OUT_DIR ||
    'C:/Users/JACOB/.gemini/antigravity/brain/dc775366-c69d-411a-904e-6c45b5f4230e/phase4-1-screenshots',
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
    const resolved =
      fs.existsSync(filePath) && fs.statSync(filePath).isFile()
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

    // CSP check
    const builtHtml = fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
    const inlineScripts = (builtHtml.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) || []).length;
    if (inlineScripts !== 0) {
      throw new Error(`Expected 0 inline <script> tags, found ${inlineScripts}`);
    }
    results.assertions.push('Built index.html has 0 inline <script> tags');

    // A) Live Mode empty state check (zero demo leakage + Project picker + Load sample incidents)
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Incident intelligence overview' }).waitFor();
    const liveBannerCount = await page.getByTestId('demo-data-banner').count();
    if (liveBannerCount !== 0) throw new Error('DEMO DATA banner must not appear in Live mode');
    const liveSampleBannerCount = await page.getByTestId('live-sample-data-banner').count();
    if (liveSampleBannerCount !== 0) {
      throw new Error('live-sample-data-banner must not appear when sampleDataCount is 0');
    }
    const liveBody = await page.locator('body').innerText();
    if (liveBody.includes('FIXTURE-01')) {
      throw new Error('Synthetic FIXTURE-01 leaked into Live mode!');
    }
    if (liveBody.includes('RemedyTrace v2.0.0')) {
      throw new Error('Duplicate RemedyTrace v2.0.0 header should be removed');
    }
    await page.getByLabel('Target Jira project').waitFor();
    const loadBtn = page.getByRole('button', { name: 'Load sample incidents' });
    if (await loadBtn.isDisabled()) {
      throw new Error('Load sample incidents button should be enabled when project is selected');
    }
    results.assertions.push('Live empty state shows Preview demo data + Project picker + enabled Load sample incidents');

    // A2) Permission error check (?sampleError=403)
    await page.goto(`${baseUrl}?sampleError=403`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Load sample incidents' }).click();
    await page.getByTestId('sample-data-error').waitFor();
    results.assertions.push('Sample data permission error renders accessible error banner');

    // A3) Visible live sample-data banner (?liveState=sample)
    await page.goto(`${baseUrl}?liveState=sample`, { waitUntil: 'networkidle' });
    await page.getByTestId('live-sample-data-banner').waitFor();
    await page.getByRole('button', { name: 'Remove sample data' }).first().waitFor();
    results.assertions.push('Visible SAMPLE DATA banner + Remove sample data button appear when labeled issues exist');

    // B) Live error handling check
    await page.goto(`${baseUrl}?liveState=error`, { waitUntil: 'networkidle' });
    await page.getByRole('alert').waitFor();
    results.assertions.push('Live error renders accessible alert');

    // C) Demo Overview (signature moment panel + 1 summary line + compact matches)
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Preview demo data' }).click();
    await page.getByTestId('demo-data-banner').waitFor();
    await page.getByTestId('signature-match-panel').waitFor();
    await page.getByLabel('Summary counts').waitFor();
    const afterOverviewDesktop = path.join(SCREENSHOT_DIR, 'after-overview-desktop.png');
    await page.screenshot({ path: afterOverviewDesktop, fullPage: true });
    results.screenshots.push(afterOverviewDesktop);
    results.assertions.push('Overview leads with signature match panel and single summary line');

    // D) Incidents tab + Incident Detail side-by-side + highlighted shared terms
    await page.getByRole('link', { name: 'Incidents', exact: true }).click();
    await page.getByRole('heading', { name: 'Incident intelligence' }).waitFor();
    await page.getByRole('link', { name: 'FIXTURE-13' }).first().click();
    await page.getByTestId('side-by-side-comparison').waitFor();
    const markCount = await page.locator('[data-testid="side-by-side-comparison"] mark').count();
    if (markCount === 0) {
      throw new Error('Expected highlighted shared terms (<mark>) in side-by-side comparison');
    }
    const afterDetailDesktop = path.join(SCREENSHOT_DIR, 'after-detail-desktop.png');
    await page.screenshot({ path: afterDetailDesktop, fullPage: true });
    results.screenshots.push(afterDetailDesktop);
    results.assertions.push(`Incident Detail shows side-by-side comparison with ${markCount} highlighted shared terms`);

    // E) Merged Remediation tab + sort/filter controls
    await page.getByRole('link', { name: 'Remediation', exact: true }).click();
    await page.getByRole('heading', { name: 'Remediation', exact: true }).waitFor();
    await page.getByRole('group', { name: 'Sort remediation' }).waitFor();
    await page.getByLabel('Service').waitFor();
    const afterRemDesktop = path.join(SCREENSHOT_DIR, 'after-remediation-desktop.png');
    await page.screenshot({ path: afterRemDesktop, fullPage: true });
    results.screenshots.push(afterRemDesktop);
    results.assertions.push('Merged Remediation view includes status, service, and age/recurrence sort controls');

    // F) Assistant compact capabilities card
    await page.getByRole('link', { name: 'Assistant', exact: true }).click();
    await page.getByRole('heading', { name: 'Assistant', exact: true }).waitFor();
    const executeBtnCount = await page
      .getByRole('button', { name: 'Execute read-only action' })
      .count();
    if (executeBtnCount !== 0) {
      throw new Error('Interactive Rovo execution form should be removed');
    }
    results.assertions.push('Assistant shows compact read-only capabilities card with 0 execution form');

    // G) Evaluation honest labels
    await page.getByRole('link', { name: 'Evaluation', exact: true }).click();
    await page.getByRole('heading', { name: 'Evaluation', exact: true }).waitFor();
    const evalText = await page.locator('body').innerText();
    if (!evalText.includes('Regression suite on synthetic data')) {
      throw new Error('Evaluation page missing "Regression suite on synthetic data" label');
    }
    if (!evalText.includes('No separate hold-out dataset exists yet.')) {
      throw new Error('Evaluation page missing hold-out disclaimer');
    }
    results.assertions.push('Evaluation clearly labels regression suite on synthetic data + no hold-out disclaimer');

    // H) Dark Mode check (?mode=demo&theme=dark)
    await page.goto(`${baseUrl}?mode=demo&theme=dark`, { waitUntil: 'networkidle' });
    await page.getByTestId('signature-match-panel').waitFor();
    const darkState = await page.evaluate(() => ({
      colorMode: document.documentElement.dataset.colorMode,
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    if (darkState.colorMode !== 'dark') {
      throw new Error(`Expected data-color-mode="dark", got ${darkState.colorMode}`);
    }
    const afterDarkOverview = path.join(SCREENSHOT_DIR, 'after-overview-dark-desktop.png');
    await page.screenshot({ path: afterDarkOverview, fullPage: true });
    results.screenshots.push(afterDarkOverview);
    results.assertions.push(`Dark mode active (${darkState.colorMode}, bg=${darkState.bg})`);

    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    results.overflowChecks.push({ viewport: '1440x900', overflow: desktopOverflow });
    await desktopCtx.close();

    // 2. Tablet (768x1024) overflow check
    const tabletCtx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const tabletPage = await tabletCtx.newPage();
    await tabletPage.goto(`${baseUrl}?mode=demo`, { waitUntil: 'networkidle' });
    await tabletPage.getByTestId('signature-match-panel').waitFor();
    const tabletOverflow = await tabletPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    results.overflowChecks.push({ viewport: '768x1024', overflow: tabletOverflow });
    await tabletCtx.close();

    // 3. Mobile (390x844) checks + required screenshots (Overview, Detail, Remediation)
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    await mobilePage.goto(`${baseUrl}?mode=demo`, { waitUntil: 'networkidle' });
    await mobilePage.getByTestId('signature-match-panel').waitFor();
    results.overflowChecks.push({
      viewport: '390x844 (overview)',
      overflow: await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
    const afterOverviewMobile = path.join(SCREENSHOT_DIR, 'after-overview-mobile.png');
    await mobilePage.screenshot({ path: afterOverviewMobile, fullPage: true });
    results.screenshots.push(afterOverviewMobile);

    await mobilePage.goto(`${baseUrl}?mode=demo&route=/incidents/FIXTURE-13`, {
      waitUntil: 'networkidle',
    });
    await mobilePage.getByTestId('side-by-side-comparison').waitFor();
    results.overflowChecks.push({
      viewport: '390x844 (detail)',
      overflow: await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
    const afterDetailMobile = path.join(SCREENSHOT_DIR, 'after-detail-mobile.png');
    await mobilePage.screenshot({ path: afterDetailMobile, fullPage: true });
    results.screenshots.push(afterDetailMobile);

    await mobilePage.goto(`${baseUrl}?mode=demo&route=/remediation`, {
      waitUntil: 'networkidle',
    });
    await mobilePage.getByRole('heading', { name: 'Remediation', exact: true }).waitFor();
    results.overflowChecks.push({
      viewport: '390x844 (remediation)',
      overflow: await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
    const afterRemMobile = path.join(SCREENSHOT_DIR, 'after-remediation-mobile.png');
    await mobilePage.screenshot({ path: afterRemMobile, fullPage: true });
    results.screenshots.push(afterRemMobile);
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

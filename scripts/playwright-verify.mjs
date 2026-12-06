import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve('web/node_modules/playwright-core'));

const DIST_DIR = path.resolve('web/dist');
const SCREENSHOT_DIR = path.resolve(
  process.env.SCREENSHOT_OUT_DIR ||
    'C:/Users/JACOB/.gemini/antigravity/brain/dc775366-c69d-411a-904e-6c45b5f4230e/phase6-screenshots',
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

    // A) Live Mode empty state + accurate permission copy + confirmation required before Load
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Incident intelligence overview' }).waitFor();
    const liveBody = await page.locator('body').innerText();
    if (liveBody.includes('asUser read:jira-work only')) {
      throw new Error('Misleading "asUser read:jira-work only" text still present');
    }
    if (!liveBody.includes("Incident intelligence reads Jira using the current user's permissions")) {
      throw new Error('Accurate permission message missing from content header');
    }
    await page.getByRole('button', { name: 'Load sample incidents' }).click();
    await page.getByTestId('sample-confirmation-dialog').waitFor();
    const confirmLoadText = await page.getByTestId('sample-confirmation-dialog').innerText();
    if (!confirmLoadText.includes('MOBL')) {
      throw new Error('Load confirmation dialog did not identify target project MOBL');
    }
    await page.getByRole('button', { name: 'Cancel' }).click();

    // A1b) Confirm Load triggers 5 resumable steps progress panel
    await page.getByRole('button', { name: 'Load sample incidents' }).click();
    await page.getByRole('button', { name: /Confirm load into/ }).click();
    await page.getByTestId('sample-progress-panel').waitFor();
    const progressText = await page.getByTestId('sample-progress-panel').innerText();
    if (!progressText.includes('5/5 steps')) {
      throw new Error(`Expected 5/5 completed steps in sample-progress-panel, got: ${progressText}`);
    }
    results.assertions.push('Accurate permission wording, confirmation dialog, and 5/5 resumable step progress verified');

    // B) Permission error check (?sampleError=403 after confirmation click)
    await page.goto(`${baseUrl}?sampleError=403`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Load sample incidents' }).click();
    await page.getByRole('button', { name: /Confirm load into/ }).click();
    await page.getByTestId('sample-data-error').waitFor();
    results.assertions.push('Permission error (403) renders accessible alert after confirmation');

    // C) Sample Data active mode: visible SAMPLE DATA banner + confirmation on Remove + clean titles
    await page.goto(`${baseUrl}?liveState=sample`, { waitUntil: 'networkidle' });
    await page.getByTestId('live-sample-data-banner').waitFor();
    const sampleBody = await page.locator('body').innerText();
    if (sampleBody.includes('[DEMO]') || sampleBody.includes('[FIXTURE]')) {
      throw new Error('Raw [DEMO] or [FIXTURE] prefix leaked into clean display titles');
    }
    if (!sampleBody.includes('(simulated)')) {
      throw new Error('Expected simulated date/age indicator "(simulated)" in sample overview');
    }
    const sampleOverviewShot = path.join(SCREENSHOT_DIR, 'sample-unfinished-action-desktop.png');
    await page.screenshot({ path: sampleOverviewShot, fullPage: true });
    results.screenshots.push(sampleOverviewShot);

    await page.getByRole('button', { name: 'Remove sample data' }).first().click();
    await page.getByTestId('sample-confirmation-dialog').waitFor();
    const removeConfirmText = await page.getByTestId('sample-confirmation-dialog').innerText();
    if (!removeConfirmText.includes('remedytrace-demo')) {
      throw new Error('Remove confirmation must clearly mention remedytrace-demo scope');
    }
    await page.getByRole('button', { name: 'Cancel' }).click();
    results.assertions.push('Sample data banner, clean titles, and Remove confirmation verified');

    // D) Incident Detail (Strong match FIXTURE-17) + (No strong match FIXTURE-21)
    await page.goto(`${baseUrl}?liveState=sample&route=/incidents/FIXTURE-17`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('side-by-side-comparison').waitFor();
    const detailBody = await page.locator('body').innerText();
    if (!detailBody.includes('(simulated)')) {
      throw new Error('Expected simulated chronology label "(simulated)" on incident detail page');
    }
    const strongShot = path.join(SCREENSHOT_DIR, 'sample-strong-match-desktop.png');
    await page.screenshot({ path: strongShot, fullPage: true });
    results.screenshots.push(strongShot);

    // D2) Existing RemedyTrace escalation persistence panel keeps escalations separate from corrective actions
    await page.goto(`${baseUrl}?liveState=sample&escalationPreview=1&route=/incidents/FIXTURE-17`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('existing-escalations-panel').waitFor();
    const escPanelText = await page.getByTestId('existing-escalations-panel').innerText();
    if (!escPanelText.includes('MOBL-314') || !escPanelText.toLowerCase().includes('existing remedytrace escalations')) {
      throw new Error(`Expected MOBL-314 in Existing RemedyTrace escalations panel, got: ${escPanelText}`);
    }
    const correctiveTableText = await page.locator('table').last().innerText();
    if (correctiveTableText.includes('MOBL-314')) {
      throw new Error('Escalation MOBL-314 leaked into corrective actions table');
    }
    results.assertions.push('Existing RemedyTrace escalations panel separates MOBL-314 from corrective actions');

    await page.goto(`${baseUrl}?liveState=sample&route=/incidents/FIXTURE-21`, {
      waitUntil: 'networkidle',
    });
    await page.getByRole('heading', { name: /No reliable historical match found/i }).waitFor();
    const noMatchShot = path.join(SCREENSHOT_DIR, 'sample-no-match-desktop.png');
    await page.screenshot({ path: noMatchShot, fullPage: true });
    results.screenshots.push(noMatchShot);

    // E) Remediation responsiveness check at Desktop 1440x900 (table + Recurrence evidence visible)
    await page.goto(`${baseUrl}?liveState=sample&route=/remediation`, {
      waitUntil: 'networkidle',
    });
    await page.getByRole('heading', { name: 'Remediation', exact: true }).waitFor();
    const remediationBody = await page.locator('body').innerText();
    if (!remediationBody.includes('(simulated)')) {
      throw new Error('Expected simulated age/due indicator "(simulated)" on remediation page');
    }
    await page.getByRole('columnheader', { name: 'Recurrence evidence' }).waitFor();
    const recCellBox = await page
      .getByRole('columnheader', { name: 'Recurrence evidence' })
      .boundingBox();
    if (!recCellBox || recCellBox.x + recCellBox.width > 1440) {
      throw new Error(`Recurrence evidence column clipped on 1440px desktop: ${JSON.stringify(recCellBox)}`);
    }
    const remDesktopShot = path.join(SCREENSHOT_DIR, 'remediation-desktop.png');
    await page.screenshot({ path: remDesktopShot, fullPage: true });
    results.screenshots.push(remDesktopShot);

    // F) Assistant clarifies read-only Rovo vs confirmation-gated sample writes
    await page.getByRole('link', { name: 'Assistant', exact: true }).click();
    await page.getByRole('heading', { name: 'Assistant', exact: true }).waitFor();
    const rovoBody = await page.locator('body').innerText();
    if (!rovoBody.includes('separate from confirmation-gated')) {
      throw new Error('Assistant page did not clarify Rovo separation from sample-data operations');
    }

    // G) Dark Mode check (?mode=demo&theme=dark)
    await page.goto(`${baseUrl}?mode=demo&theme=dark`, { waitUntil: 'networkidle' });
    await page.getByTestId('signature-match-panel').waitFor();
    const darkState = await page.evaluate(() => ({
      colorMode: document.documentElement.dataset.colorMode,
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    if (darkState.colorMode !== 'dark') {
      throw new Error(`Expected data-color-mode="dark", got ${darkState.colorMode}`);
    }
    const darkShot = path.join(SCREENSHOT_DIR, 'overview-dark-desktop.png');
    await page.screenshot({ path: darkShot, fullPage: true });
    results.screenshots.push(darkShot);

    results.overflowChecks.push({
      viewport: '1440x900',
      overflow: await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    });
    await desktopCtx.close();

    // 2. Tablet (768x1024) Remediation responsiveness check (Recurrence evidence unclipped in stacked cards)
    const tabletCtx = await browser.newContext({ viewport: { width: 768, height: 1024 } });
    const tabletPage = await tabletCtx.newPage();
    await tabletPage.goto(`${baseUrl}?liveState=sample&route=/remediation`, {
      waitUntil: 'networkidle',
    });
    await tabletPage.getByTestId('remediation-card').first().waitFor();
    const tabletRecVisible = await tabletPage
      .getByTestId('remediation-card')
      .first()
      .getByText('Recurrence evidence')
      .isVisible();
    if (!tabletRecVisible) {
      throw new Error('Recurrence evidence missing on 768x1024 tablet Remediation card');
    }
    results.overflowChecks.push({
      viewport: '768x1024 (remediation)',
      overflow: await tabletPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
    const remTabletShot = path.join(SCREENSHOT_DIR, 'remediation-tablet.png');
    await tabletPage.screenshot({ path: remTabletShot, fullPage: true });
    results.screenshots.push(remTabletShot);
    await tabletCtx.close();

    // 3. Mobile (390x844) checks + screenshots
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    await mobilePage.goto(`${baseUrl}?liveState=sample`, { waitUntil: 'networkidle' });
    await mobilePage.getByTestId('signature-match-panel').waitFor();
    results.overflowChecks.push({
      viewport: '390x844 (overview)',
      overflow: await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
    const overviewMobileShot = path.join(SCREENSHOT_DIR, 'sample-overview-mobile.png');
    await mobilePage.screenshot({ path: overviewMobileShot, fullPage: true });
    results.screenshots.push(overviewMobileShot);

    await mobilePage.goto(`${baseUrl}?liveState=sample&route=/remediation`, {
      waitUntil: 'networkidle',
    });
    await mobilePage.getByTestId('remediation-card').first().waitFor();
    results.overflowChecks.push({
      viewport: '390x844 (remediation)',
      overflow: await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
    const remMobileShot = path.join(SCREENSHOT_DIR, 'remediation-mobile.png');
    await mobilePage.screenshot({ path: remMobileShot, fullPage: true });
    results.screenshots.push(remMobileShot);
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

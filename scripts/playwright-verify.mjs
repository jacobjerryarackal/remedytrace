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
    await page.getByTestId('judge-orientation-card').waitFor();
    const orientationText = await page.getByTestId('judge-orientation-card').innerText();
    if (!orientationText.includes('Live Jira') || !orientationText.includes('Demo Mode')) {
      throw new Error(`Expected Live Jira and Demo Mode boundary labels in judge-orientation-card, got: ${orientationText}`);
    }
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
    await page.getByTestId('incident-teamwork-graph-card').waitFor();
    await page.getByTestId('incident-twg-available').waitFor();
    await page.getByTestId('incident-twg-direct-FIXTURE-17').waitFor();
    await page.getByTestId('incident-twg-direct-DEMO-ACT-04').waitFor();
    await page.getByTestId('incident-twg-contextual-MOBL-296').waitFor();
    await page.getByTestId('incident-twg-teams-section').waitFor();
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
    if ((await page.getByTestId('create-escalation-button').count()) !== 0) {
      throw new Error('Create escalation button must not render when MOBL-314 already exists');
    }
    results.assertions.push('Existing RemedyTrace escalations panel separates MOBL-314 from corrective actions');

    // D3) Demo Mode blocks all Jira writes strictly & skips live TWG calls
    await page.goto(`${baseUrl}?mode=demo&route=/incidents/FIXTURE-17`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('incident-twg-demo-notice').waitFor();
    await page.getByTestId('demo-read-only-write-notice').waitFor();
    if (!(await page.getByTestId('notify-action-DEMO-ACT-04').isDisabled())) {
      throw new Error('Notify owner button must be disabled in Demo Mode');
    }
    if (!(await page.getByTestId('create-escalation-button').isDisabled())) {
      throw new Error('Create escalation button must be disabled in Demo Mode');
    }

    // D4) Live mode confirm-first comment & escalation modals (cancel safety + confirm + duplicate check + ?space nav)
    await page.goto(`${baseUrl}?liveState=sample&writePreview=1&route=/incidents/FIXTURE-17`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('notify-action-DEMO-ACT-04').click();
    await page.getByTestId('comment-confirmation-dialog').waitFor();
    const commentPreviewText = await page.getByTestId('comment-preview-body').innerText();
    if (!commentPreviewText.includes('[RemedyTrace] Possible recurring incident detected: FIXTURE-17')) {
      throw new Error(`Unexpected comment preview: ${commentPreviewText}`);
    }
    await page.getByTestId('comment-confirmation-dialog').getByRole('button', { name: 'Cancel' }).click();
    if ((await page.getByTestId('comment-confirmation-dialog').count()) !== 0) {
      throw new Error('Comment confirmation modal should close on Cancel');
    }

    await page.getByTestId('notify-action-DEMO-ACT-04').click();
    await page.getByTestId('confirm-add-comment-button').click();
    await page.getByTestId('comment-action-notice').waitFor();
    if (!(await page.getByTestId('notify-action-DEMO-ACT-04').isDisabled())) {
      throw new Error('Notify owner button should be disabled after comment is posted');
    }

    await page.getByTestId('create-escalation-button').click();
    await page.getByTestId('escalation-confirmation-dialog').waitFor();
    const escDescText = await page.getByTestId('escalation-preview-description').innerText();
    if (!escDescText.includes('[RemedyTrace-Escalation: FIXTURE-17 -> FIXTURE-05]')) {
      throw new Error(`Missing escalation signature in confirmation modal: ${escDescText}`);
    }
    const escModalShot = path.join(SCREENSHOT_DIR, 'incident-detail-escalation-modal.png');
    await page.screenshot({ path: escModalShot, fullPage: true });
    results.screenshots.push(escModalShot);

    await page.getByTestId('escalation-confirmation-dialog').getByRole('button', { name: 'Cancel' }).click();
    await page.getByTestId('create-escalation-button').click();
    await page.getByTestId('confirm-create-escalation-button').click();
    await page.getByTestId('escalation-action-notice').waitFor();
    const escCreatedPanel = await page.getByTestId('existing-escalations-panel').innerText();
    if (!escCreatedPanel.includes('MOBL-999')) {
      throw new Error(`Expected created escalation MOBL-999 in panel, got: ${escCreatedPanel}`);
    }
    if ((await page.getByTestId('create-escalation-button').count()) !== 0) {
      throw new Error('Create escalation button should disappear after escalation is created');
    }

    // D5) Duplicate escalation discovery during prepare preflight prevents second modal
    await page.goto(
      `${baseUrl}?liveState=sample&escalationDuplicate=1&route=/incidents/FIXTURE-17`,
      { waitUntil: 'networkidle' },
    );
    await page.getByTestId('create-escalation-button').click();
    await page.getByTestId('escalation-action-notice').waitFor();
    if ((await page.getByTestId('escalation-confirmation-dialog').count()) !== 0) {
      throw new Error('Duplicate preflight check should not open creation confirmation dialog');
    }
    if (!(await page.getByTestId('existing-escalations-panel').innerText()).includes('MOBL-314')) {
      throw new Error('Expected preflight duplicate check to surface MOBL-314');
    }

    // D6) Bi-directional navigation Incident Detail <-> Connected Context preserving ?space=
    await page.getByTestId('inspect-connected-context-link').click();
    await page.getByRole('heading', { name: 'Connected context', exact: true }).waitFor();
    await page.getByTestId('connected-context-space-select').selectOption('SAM1');
    await page.getByTestId('work-items-space-section').getByText('Jira space work items (SAM1)').waitFor();
    await page.getByTestId('work-items-space-section').getByText('Analyze FIXTURE-17').click();
    await page.getByTestId('side-by-side-comparison').waitFor();

    // D7) Incident Detail empty & permission-denied Teamwork Graph states keep Jira analysis intact
    await page.goto(`${baseUrl}?liveState=sample&twgPreview=empty&route=/incidents/FIXTURE-17`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('side-by-side-comparison').waitFor();
    await page.getByTestId('incident-twg-empty').waitFor();

    await page.goto(`${baseUrl}?liveState=sample&twgPreview=error&route=/incidents/FIXTURE-17`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('side-by-side-comparison').waitFor();
    await page.getByTestId('incident-twg-permission-error').waitFor();
    await page.getByTestId('incident-twg-retry').waitFor();
    results.assertions.push(
      'Global Page confirm-first comment & escalation modals, Demo Mode safety, duplicate guard, incident-level Teamwork Graph states, and ?space= navigation verified',
    );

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

    // F) Assistant accurately distinguishes 4 read-only MCP tools, Rovo Agent actions (incl. confirmation-gated create_escalation), and remedytrace-triage-skill
    await page.getByRole('link', { name: 'Assistant', exact: true }).click();
    await page.getByRole('heading', { name: 'Assistant', exact: true }).waitFor();
    await page.getByTestId('rovo-agent-section').waitFor();
    await page.getByTestId('rovo-example-prompts').waitFor();
    await page.getByTestId('rovo-skill-section').waitFor();
    await page.getByTestId('rovo-mcp-section').waitFor();
    await page.getByTestId('mcp-setup-steps').waitFor();
    const examplePromptsText = await page.getByTestId('rovo-example-prompts').innerText();
    if (examplePromptsText.includes('<ISSUE-KEY>') || !/\b[A-Z][A-Z0-9]+-\d+\b/.test(examplePromptsText)) {
      throw new Error(`Expected live/sample issue key in rovo-example-prompts, got: ${examplePromptsText}`);
    }
    const mcpSetupText = await page.getByTestId('mcp-setup-steps').innerText();
    if (!mcpSetupText.includes('<your Jira Cloud site>') || !mcpSetupText.includes('Connected apps') || !mcpSetupText.includes('OAuth 2.1')) {
      throw new Error(`Expected site selection, Connected apps, and OAuth 2.1 checklist in mcp-setup-steps, got: ${mcpSetupText}`);
    }
    // Verify accessible Copy prompt interaction + clipboard rejection fallback without unhandled errors
    await desktopCtx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseUrl });
    const firstCopyBtn = page.getByRole('button', { name: 'Copy prompt: Find similar & thresholds (GET)' });
    await firstCopyBtn.click();
    await page.getByRole('button', { name: 'Copy prompt: Find similar & thresholds (GET)' }).getByText('Copied').waitFor();
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    if (!clipboardText.includes('thresholds (0.36/0.54)')) {
      throw new Error(`Expected prompt text in clipboard, got: ${clipboardText}`);
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('Clipboard blocked by test frame')) },
      });
      document.execCommand = () => false;
    });
    await page.getByRole('button', { name: 'Copy MCP endpoint URL' }).click();
    await page.getByTestId('mcp-copy-fallback-notice').waitFor();
    const rovoBody = await page.locator('body').innerText();
    if (!rovoBody.includes('separate from confirmation-gated')) {
      throw new Error('Assistant page did not clarify Rovo separation from modal/sample operations');
    }
    if (rovoBody.includes('0 Rovo write actions')) {
      throw new Error('Assistant page still falsely claims 0 Rovo write actions');
    }
    if (
      !rovoBody.includes('create_escalation') ||
      !rovoBody.includes('remedytrace-triage-skill') ||
      !rovoBody.includes('Strictly Read-Only (4 GET tools)')
    ) {
      throw new Error(`Assistant page missing updated Rovo/Skill/MCP parity details: ${rovoBody}`);
    }
    const mcpSectionText = await page.getByTestId('rovo-mcp-section').innerText();
    if (!mcpSectionText.includes('Excluded from MCP:') || !mcpSectionText.includes('create_escalation')) {
      throw new Error(`MCP section did not explicitly show create_escalation excluded from MCP: ${mcpSectionText}`);
    }
    const assistantShot = path.join(SCREENSHOT_DIR, 'assistant-desktop.png');
    await page.screenshot({ path: assistantShot, fullPage: true });
    results.screenshots.push(assistantShot);

    // F1b) Switching dynamically from Live Sample to Demo Mode on /rovo AND loading ?mode=demo&route=/rovo must NEVER expose FIXTURE-* or MOBL-* keys
    await page.getByRole('button', { name: 'Demo Mode' }).click();
    await page.getByTestId('demo-data-banner').waitFor();
    await page.getByTestId('rovo-demo-mode-note').waitFor();
    const switchedAgentText = await page.getByTestId('rovo-agent-section').innerText();
    if (
      !switchedAgentText.includes('<ISSUE-KEY>') ||
      /\b(FIXTURE|MOBL)-\d+\b/i.test(switchedAgentText)
    ) {
      throw new Error(`Switching to Demo Mode leaked issue key into Ask Rovo section: ${switchedAgentText}`);
    }

    await page.goto(`${baseUrl}?mode=demo&route=/rovo`, { waitUntil: 'networkidle' });
    await page.getByTestId('rovo-demo-mode-note').waitFor();
    const demoAgentText = await page.getByTestId('rovo-agent-section').innerText();
    const demoPromptsText = await page.getByTestId('rovo-example-prompts').innerText();
    if (
      !demoPromptsText.includes('<ISSUE-KEY>') ||
      /\b(FIXTURE|MOBL)-\d+\b/i.test(demoAgentText)
    ) {
      throw new Error(`Demo Mode leaked synthetic/live key into Ask Rovo section: ${demoAgentText}`);
    }
    results.assertions.push(
      'Assistant Copy interaction, iframe clipboard fallback, and Demo Mode <ISSUE-KEY> guard verified',
    );

    // F2) Connected Context populated + interactive inspector + pagination + states
    await page.goto(`${baseUrl}?liveState=sample&twgPreview=available&route=/connected-context`, {
      waitUntil: 'networkidle',
    });
    await page.getByRole('heading', { name: 'Connected context', exact: true }).waitFor();
    await page.getByTestId('connected-context-graph').waitFor();
    await page.getByTestId('graph-node-FIXTURE-17').click();
    const inspectorText = await page.getByTestId('connected-context-inspector').innerText();
    if (!inspectorText.includes('FIXTURE-17') || !inspectorText.includes('Analyze') && !inspectorText.includes('Open incident analysis')) {
      throw new Error(`Expected FIXTURE-17 details in Connected Context inspector, got: ${inspectorText}`);
    }
    const spaceTeamsText = await page.getByTestId('space-teams-panel').innerText();
    if (!spaceTeamsText.includes('Direct space-team relationship unavailable')) {
      throw new Error(`Expected explicit space-team unavailable message, got: ${spaceTeamsText}`);
    }
    const userTeamsText = await page.getByTestId('user-teams-panel').innerText();
    if (!userTeamsText.includes('Team Pulse')) {
      throw new Error(`Expected user team membership Team Pulse, got: ${userTeamsText}`);
    }
    await page.getByTestId('work-items-assigned-section').waitFor();
    await page.getByTestId('work-items-reported-section').waitFor();
    const assignedText = await page.getByTestId('work-items-assigned-section').innerText();
    if (!assignedText.includes('DEMO-ACT-04')) {
      throw new Error(`Expected assigned work item DEMO-ACT-04, got: ${assignedText}`);
    }
    const beforeFilterAll = await page.getByTestId('graph-filter-all').innerText();
    const beforeFilterSpace = await page.getByTestId('graph-filter-SPACE_HAS_WORK_ITEM').innerText();
    const beforeFilterReported = await page
      .getByTestId('graph-filter-USER_REPORTED_WORK_ITEM')
      .innerText();
    if (!beforeFilterAll.includes('(30+)') || !beforeFilterSpace.includes('(5+)') || !beforeFilterReported.includes('(3+)')) {
      throw new Error(
        `Expected initial Relationship Explorer filter counts with + indicators, got: ${beforeFilterAll} / ${beforeFilterSpace} / ${beforeFilterReported}`,
      );
    }
    await page.getByTestId('paginate-atlassianUserReportedJiraWorkItems').click();
    await page.getByTestId('work-items-reported-section').getByText('MOBL-279').waitFor();
    const afterReportedFilter = await page
      .getByTestId('graph-filter-USER_REPORTED_WORK_ITEM')
      .innerText();
    if (!afterReportedFilter.includes('(4)') || afterReportedFilter.includes('+')) {
      throw new Error(`Expected User -> Reported count to update to (4), got: ${afterReportedFilter}`);
    }
    await page.getByTestId('paginate-jiraSpaceWorkItems').click();
    await page.getByTestId('work-items-space-section').getByText('MOBL-281').waitFor();
    const afterSpaceFilter = await page.getByTestId('graph-filter-SPACE_HAS_WORK_ITEM').innerText();
    const afterAllFilter = await page.getByTestId('graph-filter-all').innerText();
    if (!afterSpaceFilter.includes('(6)') || afterSpaceFilter.includes('+') || !afterAllFilter.includes('(32)') || afterAllFilter.includes('+')) {
      throw new Error(`Expected Relationship Explorer counts to match tables (6 / 32), got: ${afterSpaceFilter} / ${afterAllFilter}`);
    }
    await page.getByTestId('toggle-graph-teams').click();
    await page.getByTestId('graph-team-node-Team Nimbus').waitFor();
    await page.getByTestId('toggle-graph-teams').click();
    await page.getByTestId('graph-filter-USER_ASSIGNED_WORK_ITEM').click();
    await page.getByTestId('connected-context-graph').getByText('No Atlassian teams connected under the active relationship filter.').waitFor();
    await page.getByTestId('graph-filter-all').click();
    const remainingSpacePaginateCount = await page.getByTestId('paginate-jiraSpaceWorkItems').count();
    if (remainingSpacePaginateCount !== 0) {
      throw new Error('Completed page must not display Load next 25 button');
    }
    results.overflowChecks.push({
      viewport: '1440x900 (connected-context)',
      overflow: await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    });
    const ccDesktopShot = path.join(SCREENSHOT_DIR, 'connected-context-desktop.png');
    await page.screenshot({ path: ccDesktopShot, fullPage: true });
    results.screenshots.push(ccDesktopShot);

    // F3) Connected Context recoverable pagination failure preserves page-1 rows and supports retry
    await page.goto(
      `${baseUrl}?liveState=sample&twgPreview=available&twgPreviewPageError=permission&route=/connected-context`,
      { waitUntil: 'networkidle' },
    );
    await page.getByTestId('paginate-jiraSpaceWorkItems').click();
    await page.getByTestId('pagination-error-jiraSpaceWorkItems').waitFor();
    const spaceSectionAfterErr = await page.getByTestId('work-items-space-section').innerText();
    if (!spaceSectionAfterErr.includes('FIXTURE-17')) {
      throw new Error('Page-1 row FIXTURE-17 disappeared after page-2 permission error');
    }
    const ccPaginateErrShot = path.join(SCREENSHOT_DIR, 'connected-context-pagination-error.png');
    await page.screenshot({ path: ccPaginateErrShot, fullPage: true });
    results.screenshots.push(ccPaginateErrShot);
    await page.getByTestId('retry-paginate-jiraSpaceWorkItems').click();
    await page.getByTestId('work-items-space-section').getByText('MOBL-281').waitFor();
    if ((await page.getByTestId('pagination-error-jiraSpaceWorkItems').count()) !== 0) {
      throw new Error('Pagination error banner should clear after retry succeeds');
    }
    if ((await page.getByTestId('paginate-jiraSpaceWorkItems').count()) !== 0) {
      throw new Error('Completed retry page should hide pagination button');
    }
    results.assertions.push(
      'Connected Context pagination error preserves page-1 rows, renders inline retry alert, and clears on retry',
    );

    await page.goto(`${baseUrl}?liveState=sample&twgPreview=partial&route=/connected-context`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('connected-context-partial-banner').waitFor();
    const ccPartialShot = path.join(SCREENSHOT_DIR, 'connected-context-partial.png');
    await page.screenshot({ path: ccPartialShot, fullPage: true });
    results.screenshots.push(ccPartialShot);

    await page.goto(`${baseUrl}?liveState=sample&twgPreview=empty&route=/connected-context`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('connected-context-empty').waitFor();
    const ccEmptyShot = path.join(SCREENSHOT_DIR, 'connected-context-empty.png');
    await page.screenshot({ path: ccEmptyShot, fullPage: true });
    results.screenshots.push(ccEmptyShot);

    await page.goto(`${baseUrl}?liveState=sample&twgPreview=error&route=/connected-context`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('connected-context-permission-error').waitFor();
    const ccErrorShot = path.join(SCREENSHOT_DIR, 'connected-context-error.png');
    await page.screenshot({ path: ccErrorShot, fullPage: true });
    results.screenshots.push(ccErrorShot);
    results.assertions.push(
      'Connected Context verified: graph inspector, user vs space teams, assigned vs reported, pagination, partial/empty/error states',
    );

    // F4) Evaluation page separated benchmark sections
    await page.goto(`${baseUrl}?liveState=sample&route=/evaluation`, {
      waitUntil: 'networkidle',
    });
    await page.getByTestId('evaluation-scope-notice').waitFor();
    await page.getByTestId('eval-section-golden').waitFor();
    await page.getByTestId('eval-section-holdout').waitFor();
    await page.getByTestId('eval-section-baselines').waitFor();
    results.overflowChecks.push({
      viewport: '1440x900 (evaluation)',
      overflow: await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    });
    results.assertions.push(
      'Evaluation page separates golden benchmark, independent hold-out benchmark, and Okapi BM25 baseline comparison',
    );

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

    await tabletPage.goto(`${baseUrl}?liveState=sample&twgPreview=available&route=/connected-context`, {
      waitUntil: 'networkidle',
    });
    await tabletPage.getByTestId('connected-context-graph').waitFor();
    results.overflowChecks.push({
      viewport: '768x1024 (connected-context)',
      overflow: await tabletPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
    const ccTabletShot = path.join(SCREENSHOT_DIR, 'connected-context-tablet.png');
    await tabletPage.screenshot({ path: ccTabletShot, fullPage: true });
    results.screenshots.push(ccTabletShot);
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

    await mobilePage.goto(`${baseUrl}?liveState=sample&twgPreview=available&route=/connected-context`, {
      waitUntil: 'networkidle',
    });
    await mobilePage.getByTestId('connected-context-graph').waitFor();
    results.overflowChecks.push({
      viewport: '390x844 (connected-context)',
      overflow: await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });

    await mobilePage.goto(`${baseUrl}?liveState=sample&route=/rovo`, {
      waitUntil: 'networkidle',
    });
    await mobilePage.getByTestId('rovo-mcp-section').waitFor();
    results.overflowChecks.push({
      viewport: '390x844 (assistant)',
      overflow: await mobilePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    });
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

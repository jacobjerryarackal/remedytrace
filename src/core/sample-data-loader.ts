import { DEMO_CORRECTIVE_ACTION_SEEDS } from './demo-workspace';
import { GOLDEN_DATASET_FIXTURES } from './incident-intelligence';
import type { DatasetIncidentFixture } from './incident-intelligence';
import {
  appendSampleChronologyMarker,
  computeSimulatedDueDate,
  computeSimulatedTimestamp,
  formatActionChronologyMarker,
  formatIncidentChronologyMarker,
} from './sample-chronology';

export const SAMPLE_DATA_LABEL = 'remedytrace-demo';
export const SAMPLE_INCIDENT_LABEL = 'incident';
export const SAMPLE_CORRECTIVE_ACTION_LABEL = 'corrective-action';
export const JIRA_BULK_CREATE_MAX_ITEMS = 50;
export const DEFAULT_REMOVE_BATCH_SIZE = 15;

export const SAMPLE_LOAD_STEPS = [
  'incident-batch-1',
  'incident-batch-2',
  'corrective-actions',
  'issue-links',
  'status-transitions',
] as const;

export type SampleLoadStepId = (typeof SAMPLE_LOAD_STEPS)[number];

export interface JiraProjectOption {
  id: string;
  key: string;
  name: string;
  projectTypeKey: string | null;
}

export interface ProjectIssueTypeOption {
  id: string;
  name: string;
  subtask: boolean;
}

export interface ProjectComponentOption {
  id: string;
  name: string;
}

export interface JiraIssueLinkTypeOption {
  id: string;
  name: string;
  inward: string;
  outward: string;
}

export interface ExistingSampleIssueRecord {
  key: string;
  summary: string;
  labels: string[];
  issueType: string | null;
  statusCategoryKey: string | null;
  linkedIssueKeys: string[];
}

export interface CreateJiraIssuePayload {
  fields: {
    project: { key: string };
    issuetype: { id: string };
    summary: string;
    description?: Record<string, unknown>;
    labels: string[];
    components?: Array<{ id: string }>;
    assignee?: { accountId: string };
    duedate?: string;
  };
}

export interface BulkCreateIssueResult {
  createdKeys: string[];
  errors: Array<{ index: number; message: string }>;
  warnings?: string[];
}

export interface JiraSampleDataGateway {
  listProjects(): Promise<JiraProjectOption[]>;
  getProjectIssueTypes(projectKey: string): Promise<ProjectIssueTypeOption[]>;
  getProjectComponents(projectKey: string): Promise<ProjectComponentOption[]>;
  getIssueLinkTypes(): Promise<JiraIssueLinkTypeOption[]>;
  findSampleIssues(projectKey?: string): Promise<ExistingSampleIssueRecord[]>;
  createIssue(payload: CreateJiraIssuePayload): Promise<{ key: string }>;
  createIssuesBulk?(payloads: readonly CreateJiraIssuePayload[]): Promise<BulkCreateIssueResult>;
  createIssueLink(options: {
    linkTypeName: string;
    inwardIssueKey: string;
    outwardIssueKey: string;
  }): Promise<void>;
  transitionIssueToDone(issueKey: string): Promise<boolean>;
  deleteIssue(issueKey: string): Promise<void>;
}

export interface SampleLoadStepResult {
  step: SampleLoadStepId;
  projectKey: string;
  incidentIssueTypeUsed: string;
  usedIncidentLabelFallback: boolean;
  actionIssueTypeUsed: string;
  createdCount: number;
  reusedCount: number;
  skippedCount: number;
  createdKeys: string[];
  warnings?: string[];
  durationMs: number;
  message: string;
}

export interface LoadSampleIncidentsResult {
  projectKey: string;
  incidentIssueTypeUsed: string;
  usedIncidentLabelFallback: boolean;
  actionIssueTypeUsed: string;
  incidentsCreated: number;
  incidentsReused: number;
  correctiveActionsCreated: number;
  correctiveActionsReused: number;
  linksCreated: number;
  linksReused: number;
  transitionsApplied: number;
  createdKeys: string[];
  warnings?: string[];
  stepTimingsMs: Partial<Record<SampleLoadStepId, number>>;
  message: string;
}

export interface RemoveSampleStepResult {
  deletedCount: number;
  deletedKeys: string[];
  skippedNonDemoKeys: string[];
  remainingCount: number;
  hasMore: boolean;
  failedKeys: Array<{ key: string; error: string }>;
  durationMs: number;
  message: string;
}

export interface RemoveSampleDataResult {
  deletedCount: number;
  deletedKeys: string[];
  skippedNonDemoKeys: string[];
  failedKeys: Array<{ key: string; error: string }>;
  message: string;
}

export function formatSampleSummary(rawSummary: string): string {
  const trimmed = rawSummary.trim();
  if (/^\[FIXTURE\]\s*/i.test(trimmed)) {
    return trimmed.replace(/^\[FIXTURE\]\s*/i, '[DEMO] ');
  }
  if (/^\[DEMO\]\s*/i.test(trimmed)) {
    return trimmed;
  }
  return `[DEMO] ${trimmed}`;
}

export function buildAdfDescription(text: string | null): Record<string, unknown> | undefined {
  if (!text || !text.trim()) {
    return undefined;
  }
  const paragraphs = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: line }],
    }));

  if (paragraphs.length === 0) {
    return undefined;
  }

  return {
    type: 'doc',
    version: 1,
    content: paragraphs,
  };
}

function normalizeSummaryKey(summary: string): string {
  return summary.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function selectIncidentAndActionIssueTypes(
  issueTypes: readonly ProjectIssueTypeOption[],
): {
  incidentType: ProjectIssueTypeOption;
  usedIncidentLabelFallback: boolean;
  actionType: ProjectIssueTypeOption;
} {
  const standardTypes = issueTypes.filter((t) => !t.subtask);
  if (standardTypes.length === 0) {
    throw new Error('Selected Jira project has no standard (non-subtask) issue types available.');
  }

  const incidentExact =
    standardTypes.find((t) => t.name.trim().toLowerCase() === 'incident') ??
    standardTypes.find((t) => t.name.trim().toLowerCase() === '[system] incident') ??
    standardTypes.find((t) => t.name.trim().toLowerCase() === 'security incident');

  const taskType =
    standardTypes.find((t) => t.name.trim().toLowerCase() === 'task') ??
    standardTypes[0];

  const incidentType = incidentExact ?? taskType;
  const usedIncidentLabelFallback = !incidentExact;
  const actionType = taskType;

  return {
    incidentType,
    usedIncidentLabelFallback,
    actionType,
  };
}

export function resolveIssueLinkTypeName(
  availableTypes: readonly JiraIssueLinkTypeOption[],
  desiredRelationship: string,
): string {
  if (availableTypes.length === 0) {
    throw new Error('Jira site has no issue link types configured (or Issue Linking is disabled).');
  }

  const desiredLower = desiredRelationship.trim().toLowerCase();
  if (desiredLower.includes('block')) {
    const blocks = availableTypes.find(
      (t) =>
        t.name.trim().toLowerCase() === 'blocks' ||
        t.inward.trim().toLowerCase().includes('block') ||
        t.outward.trim().toLowerCase().includes('block'),
    );
    if (blocks) return blocks.name;
  }

  const relates = availableTypes.find(
    (t) =>
      t.name.trim().toLowerCase() === 'relates' ||
      t.inward.trim().toLowerCase().includes('relat') ||
      t.outward.trim().toLowerCase().includes('relat'),
  );
  if (relates) return relates.name;

  return availableTypes[0].name;
}

export function formatSampleDataPermissionError(error: unknown, operation: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('401') ||
    lower.includes('needs_authentication_err') ||
    lower.includes('unauthorized')
  ) {
    return `${operation} requires Jira authorization for read:jira-work and write:jira-work.`;
  }

  if (
    lower.includes('403') ||
    lower.includes('do not have permission') ||
    lower.includes('permission') ||
    lower.includes('forbidden')
  ) {
    return `${operation} was denied by Jira permissions. Check that your Jira account has Create Issues, Link Issues, Transition Issues, and Delete Issues permissions in the selected project. (${raw})`;
  }

  if (lower.includes('429') || lower.includes('rate limit')) {
    return `${operation} hit Jira API rate limits after retries (HTTP 429). Retry safely to resume from this step without duplicating existing records.`;
  }

  return raw || `${operation} failed with an unexpected Jira error.`;
}

function buildServiceFields(
  services: readonly string[],
  componentsByName: ReadonlyMap<string, ProjectComponentOption>,
): { componentIds: Array<{ id: string }>; svcLabels: string[] } {
  const componentIds: Array<{ id: string }> = [];
  const svcLabels: string[] = [];

  for (const svc of services) {
    const clean = svc.trim().toLowerCase();
    if (!clean) continue;
    const existing = componentsByName.get(clean);
    if (existing) {
      componentIds.push({ id: existing.id });
    } else {
      svcLabels.push(`svc-${clean}`);
    }
  }

  return { componentIds, svcLabels };
}

function deduplicateLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const label of labels) {
    const clean = label.trim().replace(/\s+/g, '-');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const limit = Math.max(1, concurrency);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });

  await Promise.all(runners);
}

/**
 * Splits the 25 fixture incidents into two causal batches:
 * - incident-batch-1: earliest 6 repeat-origin incidents + earliest 6 historical noise/decoys (12 total)
 * - incident-batch-2: remaining 13 incidents (late repeat incidents + recent decoys/edge cases)
 * Batch 1 finishes before Batch 2 so Jira `created` timestamps always preserve earlier-vs-later order.
 */
export function getIncidentFixtureBatches(
  fixtures: readonly DatasetIncidentFixture[] = GOLDEN_DATASET_FIXTURES,
): {
  batch1: DatasetIncidentFixture[];
  batch2: DatasetIncidentFixture[];
} {
  const origins = fixtures
    .filter((f) => f.fixtureRole === 'repeat-earlier')
    .sort((a, b) => a.incident.key.localeCompare(b.incident.key));
  const repeats = fixtures
    .filter((f) => f.fixtureRole === 'repeat-later')
    .sort((a, b) => a.incident.key.localeCompare(b.incident.key));
  const others = fixtures
    .filter((f) => f.fixtureRole !== 'repeat-earlier' && f.fixtureRole !== 'repeat-later')
    .sort((a, b) => {
      const aMs = a.incident.created ? Date.parse(a.incident.created) : 0;
      const bMs = b.incident.created ? Date.parse(b.incident.created) : 0;
      return aMs - bMs || a.incident.key.localeCompare(b.incident.key);
    });

  const batch1 = [...origins, ...others.slice(0, 6)];
  const batch2 = [...others.slice(6), ...repeats];
  return { batch1, batch2 };
}

function indexExistingSampleIssues(records: readonly ExistingSampleIssueRecord[]): {
  incidentsBySummary: Map<string, ExistingSampleIssueRecord>;
  actionsBySummary: Map<string, ExistingSampleIssueRecord>;
} {
  const incidentsBySummary = new Map<string, ExistingSampleIssueRecord>();
  const actionsBySummary = new Map<string, ExistingSampleIssueRecord>();

  for (const issue of records) {
    const hasDemoLabel = issue.labels.some((l) => l.toLowerCase() === SAMPLE_DATA_LABEL);
    if (!hasDemoLabel) continue;
    const key = normalizeSummaryKey(issue.summary);
    const isAction = issue.labels.some(
      (l) => l.toLowerCase() === SAMPLE_CORRECTIVE_ACTION_LABEL,
    );
    if (isAction) {
      if (!actionsBySummary.has(key)) actionsBySummary.set(key, issue);
    } else if (!incidentsBySummary.has(key)) {
      incidentsBySummary.set(key, issue);
    }
  }

  return { incidentsBySummary, actionsBySummary };
}

async function createBatchViaGateway(
  gateway: JiraSampleDataGateway,
  payloads: readonly CreateJiraIssuePayload[],
): Promise<{ createdKeys: string[]; warnings: string[] }> {
  if (payloads.length === 0) return { createdKeys: [], warnings: [] };

  if (gateway.createIssuesBulk && payloads.length <= JIRA_BULK_CREATE_MAX_ITEMS) {
    const bulkResult = await gateway.createIssuesBulk(payloads);
    if (bulkResult.errors.length > 0 && bulkResult.createdKeys.length === 0) {
      throw new Error(bulkResult.errors[0].message);
    }
    if (bulkResult.errors.length > 0) {
      throw new Error(
        `Partial failure in bulk issue creation (${bulkResult.createdKeys.length} created, ${bulkResult.errors.length} failed): ${bulkResult.errors[0].message}`,
      );
    }
    return {
      createdKeys: bulkResult.createdKeys,
      warnings: bulkResult.warnings ?? [],
    };
  }

  const createdKeys: string[] = [];
  await runWithConcurrency(payloads, 5, async (payload) => {
    const created = await gateway.createIssue(payload);
    createdKeys.push(created.key);
  });
  return { createdKeys, warnings: [] };
}

/**
 * Executes a single idempotent resumable sample-data load step (< 10s target per Forge invocation).
 */
export async function runSampleLoadStep(options: {
  projectKey: string;
  step: SampleLoadStepId;
  actorAccountId: string | null;
  gateway: JiraSampleDataGateway;
  nowIso?: string;
}): Promise<SampleLoadStepResult> {
  const startedMs = Date.now();
  const referenceNowIso = options.nowIso ?? new Date().toISOString();
  const projectKey = options.projectKey.trim().toUpperCase();
  if (!projectKey) {
    throw new Error('Please choose a Jira project before loading sample incidents.');
  }

  try {
    const [issueTypes, components, existingSampleIssues] = await Promise.all([
      options.gateway.getProjectIssueTypes(projectKey),
      options.gateway.getProjectComponents(projectKey),
      options.gateway.findSampleIssues(projectKey),
    ]);

    const { incidentType, usedIncidentLabelFallback, actionType } =
      selectIncidentAndActionIssueTypes(issueTypes);

    const componentsByName = new Map<string, ProjectComponentOption>(
      components.map((c) => [c.name.trim().toLowerCase(), c]),
    );
    const { incidentsBySummary, actionsBySummary } = indexExistingSampleIssues(existingSampleIssues);

    if (options.step === 'incident-batch-1' || options.step === 'incident-batch-2') {
      const { batch1, batch2 } = getIncidentFixtureBatches();
      const targetFixtures = options.step === 'incident-batch-1' ? batch1 : batch2;

      const payloadsToCreate: CreateJiraIssuePayload[] = [];
      let reusedCount = 0;

      for (const fixture of targetFixtures) {
        const summary = formatSampleSummary(fixture.incident.summary);
        if (incidentsBySummary.has(normalizeSummaryKey(summary))) {
          reusedCount += 1;
          continue;
        }

        const { componentIds, svcLabels } = buildServiceFields(
          fixture.incident.components,
          componentsByName,
        );
        const labels = deduplicateLabels([
          ...fixture.incident.labels,
          SAMPLE_DATA_LABEL,
          ...(usedIncidentLabelFallback ? [SAMPLE_INCIDENT_LABEL] : []),
          ...svcLabels,
        ]);

        const payload: CreateJiraIssuePayload = {
          fields: {
            project: { key: projectKey },
            issuetype: { id: incidentType.id },
            summary,
            labels,
          },
        };
        const simulatedOccurredAt = computeSimulatedTimestamp(
          fixture.incident.created ?? referenceNowIso,
          referenceNowIso,
        );
        const descWithChronology = appendSampleChronologyMarker(
          fixture.incident.description,
          formatIncidentChronologyMarker(simulatedOccurredAt),
        );
        const adfDesc = buildAdfDescription(descWithChronology);
        if (adfDesc) payload.fields.description = adfDesc;
        if (componentIds.length > 0) payload.fields.components = componentIds;
        payloadsToCreate.push(payload);
      }

      const { createdKeys, warnings } = await createBatchViaGateway(
        options.gateway,
        payloadsToCreate,
      );
      const durationMs = Date.now() - startedMs;
      return {
        step: options.step,
        projectKey,
        incidentIssueTypeUsed: incidentType.name,
        usedIncidentLabelFallback,
        actionIssueTypeUsed: actionType.name,
        createdCount: createdKeys.length,
        reusedCount,
        skippedCount: 0,
        createdKeys,
        warnings,
        durationMs,
        message: `${options.step}: ${createdKeys.length} created, ${reusedCount} reused (${durationMs}ms).`,
      };
    }

    if (options.step === 'corrective-actions') {
      const fixtureByKey = new Map<string, DatasetIncidentFixture>(
        GOLDEN_DATASET_FIXTURES.map((f) => [f.incident.key, f]),
      );
      const payloadsToCreate: CreateJiraIssuePayload[] = [];
      let reusedCount = 0;

      for (const seed of DEMO_CORRECTIVE_ACTION_SEEDS) {
        const summary = formatSampleSummary(seed.summary);
        if (actionsBySummary.has(normalizeSummaryKey(summary))) {
          reusedCount += 1;
          continue;
        }

        const sourceFixture = fixtureByKey.get(seed.linkedHistoricalIncidentKey);
        const { componentIds, svcLabels } = buildServiceFields(
          sourceFixture?.incident.components ?? [],
          componentsByName,
        );
        const labels = deduplicateLabels([
          SAMPLE_CORRECTIVE_ACTION_LABEL,
          SAMPLE_DATA_LABEL,
          ...svcLabels,
        ]);

        const simulatedOpenedAt = computeSimulatedTimestamp(seed.created, referenceNowIso);
        const simulatedDueAt = seed.dueDate
          ? computeSimulatedDueDate(seed.dueDate, referenceNowIso)
          : null;
        const actionDescAdf = buildAdfDescription(
          appendSampleChronologyMarker(
            null,
            formatActionChronologyMarker(simulatedOpenedAt, simulatedDueAt),
          ),
        );

        const payload: CreateJiraIssuePayload = {
          fields: {
            project: { key: projectKey },
            issuetype: { id: actionType.id },
            summary,
            labels,
          },
        };
        if (actionDescAdf) payload.fields.description = actionDescAdf;
        if (componentIds.length > 0) payload.fields.components = componentIds;
        if (seed.assignee !== null && options.actorAccountId) {
          payload.fields.assignee = { accountId: options.actorAccountId };
        }
        if (simulatedDueAt) {
          payload.fields.duedate = simulatedDueAt;
        }
        payloadsToCreate.push(payload);
      }

      const { createdKeys, warnings } = await createBatchViaGateway(
        options.gateway,
        payloadsToCreate,
      );
      const durationMs = Date.now() - startedMs;
      return {
        step: options.step,
        projectKey,
        incidentIssueTypeUsed: incidentType.name,
        usedIncidentLabelFallback,
        actionIssueTypeUsed: actionType.name,
        createdCount: createdKeys.length,
        reusedCount,
        skippedCount: 0,
        createdKeys,
        warnings,
        durationMs,
        message: `corrective-actions: ${createdKeys.length} created, ${reusedCount} reused (${durationMs}ms).`,
      };
    }

    if (options.step === 'issue-links') {
      const linkTypes = await options.gateway.getIssueLinkTypes();
      const fixtureSummaryByKey = new Map<string, string>(
        GOLDEN_DATASET_FIXTURES.map((f) => [
          f.incident.key,
          normalizeSummaryKey(formatSampleSummary(f.incident.summary)),
        ]),
      );

      let createdCount = 0;
      let reusedCount = 0;
      let skippedCount = 0;

      const missingLinks: Array<{
        linkTypeName: string;
        inwardIssueKey: string;
        outwardIssueKey: string;
      }> = [];

      for (const seed of DEMO_CORRECTIVE_ACTION_SEEDS) {
        const actionRecord = actionsBySummary.get(normalizeSummaryKey(formatSampleSummary(seed.summary)));
        const histSummaryNorm = fixtureSummaryByKey.get(seed.linkedHistoricalIncidentKey);
        const histRecord = histSummaryNorm ? incidentsBySummary.get(histSummaryNorm) : undefined;

        if (!actionRecord || !histRecord) {
          skippedCount += 1;
          continue;
        }

        const alreadyLinked =
          actionRecord.linkedIssueKeys.some((k) => k.toUpperCase() === histRecord.key.toUpperCase()) ||
          histRecord.linkedIssueKeys.some((k) => k.toUpperCase() === actionRecord.key.toUpperCase());

        if (alreadyLinked) {
          reusedCount += 1;
          continue;
        }

        missingLinks.push({
          linkTypeName: resolveIssueLinkTypeName(linkTypes, seed.relationshipType),
          inwardIssueKey: histRecord.key,
          outwardIssueKey: actionRecord.key,
        });
      }

      await runWithConcurrency(missingLinks, 4, async (linkReq) => {
        await options.gateway.createIssueLink(linkReq);
        createdCount += 1;
      });

      const durationMs = Date.now() - startedMs;
      return {
        step: options.step,
        projectKey,
        incidentIssueTypeUsed: incidentType.name,
        usedIncidentLabelFallback,
        actionIssueTypeUsed: actionType.name,
        createdCount,
        reusedCount,
        skippedCount,
        createdKeys: [],
        durationMs,
        message: `issue-links: ${createdCount} created, ${reusedCount} reused (${durationMs}ms).`,
      };
    }

    // status-transitions step: transition corrective actions AND incidents whose explicit fixture status is Resolved/Done
    let createdCount = 0;
    let reusedCount = 0;
    let skippedCount = 0;
    const warnings: string[] = [];

    const toTransition: string[] = [];
    for (const seed of DEMO_CORRECTIVE_ACTION_SEEDS) {
      if (seed.statusCategoryKey !== 'done') continue;
      const actionRecord = actionsBySummary.get(normalizeSummaryKey(formatSampleSummary(seed.summary)));
      if (!actionRecord) {
        skippedCount += 1;
        continue;
      }
      if (actionRecord.statusCategoryKey === 'done') {
        reusedCount += 1;
        continue;
      }
      toTransition.push(actionRecord.key);
    }

    for (const fixture of GOLDEN_DATASET_FIXTURES) {
      const intendedStatus = (fixture.incident.status ?? '').trim().toLowerCase();
      if (intendedStatus !== 'resolved' && intendedStatus !== 'done' && intendedStatus !== 'closed') {
        continue;
      }
      const incRecord = incidentsBySummary.get(
        normalizeSummaryKey(formatSampleSummary(fixture.incident.summary)),
      );
      if (!incRecord) {
        skippedCount += 1;
        continue;
      }
      if (incRecord.statusCategoryKey === 'done') {
        reusedCount += 1;
        continue;
      }
      toTransition.push(incRecord.key);
    }

    await runWithConcurrency(toTransition, 4, async (key) => {
      const done = await options.gateway.transitionIssueToDone(key);
      if (done) {
        createdCount += 1;
      } else {
        skippedCount += 1;
        warnings.push(`Jira workflow has no Done transition for ${key}; status remained open.`);
      }
    });

    const durationMs = Date.now() - startedMs;
    return {
      step: options.step,
      projectKey,
      incidentIssueTypeUsed: incidentType.name,
      usedIncidentLabelFallback,
      actionIssueTypeUsed: actionType.name,
      createdCount,
      reusedCount,
      skippedCount,
      createdKeys: [],
      warnings,
      durationMs,
      message: `status-transitions: ${createdCount} transitioned, ${reusedCount} already done (${durationMs}ms).`,
    };
  } catch (error) {
    throw new Error(formatSampleDataPermissionError(error, `Loading sample step "${options.step}"`));
  }
}

/**
 * Full pipeline orchestrator executing all 5 resumable steps sequentially.
 */
export async function loadSampleDataIntoJira(options: {
  projectKey: string;
  actorAccountId: string | null;
  gateway: JiraSampleDataGateway;
  nowIso?: string;
}): Promise<LoadSampleIncidentsResult> {
  const stepTimingsMs: Partial<Record<SampleLoadStepId, number>> = {};
  const createdKeys: string[] = [];
  const warnings: string[] = [];
  let incidentIssueTypeUsed = '';
  let usedIncidentLabelFallback = false;
  let actionIssueTypeUsed = '';
  let incidentsCreated = 0;
  let incidentsReused = 0;
  let correctiveActionsCreated = 0;
  let correctiveActionsReused = 0;
  let linksCreated = 0;
  let linksReused = 0;
  let transitionsApplied = 0;

  for (const step of SAMPLE_LOAD_STEPS) {
    const res = await runSampleLoadStep({
      projectKey: options.projectKey,
      step,
      actorAccountId: options.actorAccountId,
      gateway: options.gateway,
      nowIso: options.nowIso,
    });
    stepTimingsMs[step] = res.durationMs;
    incidentIssueTypeUsed = res.incidentIssueTypeUsed;
    usedIncidentLabelFallback = res.usedIncidentLabelFallback;
    actionIssueTypeUsed = res.actionIssueTypeUsed;
    createdKeys.push(...res.createdKeys);
    if (res.warnings) warnings.push(...res.warnings);

    if (step === 'incident-batch-1' || step === 'incident-batch-2') {
      incidentsCreated += res.createdCount;
      incidentsReused += res.reusedCount;
    } else if (step === 'corrective-actions') {
      correctiveActionsCreated += res.createdCount;
      correctiveActionsReused += res.reusedCount;
    } else if (step === 'issue-links') {
      linksCreated += res.createdCount;
      linksReused += res.reusedCount;
    } else if (step === 'status-transitions') {
      transitionsApplied += res.createdCount;
    }
  }

  const totalLoaded = incidentsCreated + incidentsReused;
  const normalizedProject = options.projectKey.trim().toUpperCase();
  const message =
    incidentsCreated === 0 && correctiveActionsCreated === 0 && linksCreated === 0
      ? `Sample data already loaded in ${normalizedProject} (${incidentsReused} incidents, ${correctiveActionsReused} corrective actions reused; zero duplicates created).`
      : `Loaded sample data into ${normalizedProject}: ${incidentsCreated} created / ${incidentsReused} reused incidents (${totalLoaded} total), ${correctiveActionsCreated} created / ${correctiveActionsReused} reused corrective actions, ${linksCreated} links created.`;

  return {
    projectKey: normalizedProject,
    incidentIssueTypeUsed,
    usedIncidentLabelFallback,
    actionIssueTypeUsed,
    incidentsCreated,
    incidentsReused,
    correctiveActionsCreated,
    correctiveActionsReused,
    linksCreated,
    linksReused,
    transitionsApplied,
    createdKeys,
    ...(warnings.length > 0 ? { warnings: Array.from(new Set(warnings)) } : {}),
    stepTimingsMs,
    message,
  };
}

/**
 * Deletes one bounded batch of Jira issues explicitly carrying the `remedytrace-demo` label.
 * Refuses to delete any issue missing the exact marker label.
 */
export async function runSampleRemoveStep(options: {
  projectKey?: string;
  batchSize?: number;
  gateway: JiraSampleDataGateway;
}): Promise<RemoveSampleStepResult> {
  const startedMs = Date.now();
  const batchSize = Math.max(1, Math.min(25, options.batchSize ?? DEFAULT_REMOVE_BATCH_SIZE));

  try {
    const candidates = await options.gateway.findSampleIssues(options.projectKey);
    const eligibleToDelete: ExistingSampleIssueRecord[] = [];
    const skippedNonDemoKeys: string[] = [];

    for (const issue of candidates) {
      const hasDemoMarker = issue.labels.some(
        (label) => label.trim().toLowerCase() === SAMPLE_DATA_LABEL,
      );
      if (hasDemoMarker) {
        eligibleToDelete.push(issue);
      } else {
        skippedNonDemoKeys.push(issue.key);
      }
    }

    const batch = eligibleToDelete.slice(0, batchSize);
    const remainingBefore = eligibleToDelete.length;
    const deletedKeys: string[] = [];
    const failedKeys: Array<{ key: string; error: string }> = [];

    await runWithConcurrency(batch, 4, async (issue) => {
      try {
        await options.gateway.deleteIssue(issue.key);
        deletedKeys.push(issue.key);
      } catch (err) {
        failedKeys.push({
          key: issue.key,
          error: formatSampleDataPermissionError(err, `Deleting ${issue.key}`),
        });
      }
    });

    deletedKeys.sort();
    if (failedKeys.length > 0 && deletedKeys.length === 0) {
      throw new Error(failedKeys[0].error);
    }

    const remainingCount = Math.max(0, remainingBefore - deletedKeys.length);
    const hasMore = remainingCount > 0 && failedKeys.length === 0;
    const durationMs = Date.now() - startedMs;

    const message =
      deletedKeys.length === 0
        ? 'No issues labeled remedytrace-demo were found to remove.'
        : `Removed ${deletedKeys.length} sample issues labeled ${SAMPLE_DATA_LABEL} (${remainingCount} remaining).`;

    return {
      deletedCount: deletedKeys.length,
      deletedKeys,
      skippedNonDemoKeys,
      remainingCount,
      hasMore,
      failedKeys,
      durationMs,
      message,
    };
  } catch (error) {
    throw new Error(formatSampleDataPermissionError(error, 'Removing sample data'));
  }
}

/**
 * Loops resumable removal batches until all `remedytrace-demo` issues are removed.
 */
export async function removeSampleDataFromJira(options: {
  projectKey?: string;
  batchSize?: number;
  gateway: JiraSampleDataGateway;
}): Promise<RemoveSampleDataResult> {
  const deletedKeys: string[] = [];
  const skippedSet = new Set<string>();
  const failedKeys: Array<{ key: string; error: string }> = [];

  for (let round = 0; round < 20; round += 1) {
    const res = await runSampleRemoveStep(options);
    deletedKeys.push(...res.deletedKeys);
    for (const k of res.skippedNonDemoKeys) skippedSet.add(k);
    failedKeys.push(...res.failedKeys);
    if (!res.hasMore) break;
  }

  deletedKeys.sort();
  const message =
    deletedKeys.length === 0
      ? 'No issues labeled remedytrace-demo were found to remove.'
      : `Removed ${deletedKeys.length} sample issues labeled ${SAMPLE_DATA_LABEL}.`;

  return {
    deletedCount: deletedKeys.length,
    deletedKeys,
    skippedNonDemoKeys: Array.from(skippedSet).sort(),
    failedKeys,
    message,
  };
}

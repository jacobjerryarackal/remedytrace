import { DEMO_CORRECTIVE_ACTION_SEEDS } from './demo-workspace';
import { GOLDEN_DATASET_FIXTURES } from './incident-intelligence';
import type { DatasetIncidentFixture } from './incident-intelligence';

export const SAMPLE_DATA_LABEL = 'remedytrace-demo';
export const SAMPLE_INCIDENT_LABEL = 'incident';
export const SAMPLE_CORRECTIVE_ACTION_LABEL = 'corrective-action';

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

export interface JiraSampleDataGateway {
  listProjects(): Promise<JiraProjectOption[]>;
  getProjectIssueTypes(projectKey: string): Promise<ProjectIssueTypeOption[]>;
  getProjectComponents(projectKey: string): Promise<ProjectComponentOption[]>;
  getIssueLinkTypes(): Promise<JiraIssueLinkTypeOption[]>;
  findSampleIssues(projectKey?: string): Promise<ExistingSampleIssueRecord[]>;
  createIssue(payload: CreateJiraIssuePayload): Promise<{ key: string }>;
  createIssueLink(options: {
    linkTypeName: string;
    inwardIssueKey: string;
    outwardIssueKey: string;
  }): Promise<void>;
  transitionIssueToDone(issueKey: string): Promise<boolean>;
  deleteIssue(issueKey: string): Promise<void>;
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

/**
 * Classifies Jira permission / REST errors into clear, actionable user guidance.
 */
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
 * Partition the 25 fixtures into causal waves by created timestamp so Jira's
 * server-side `created` timestamps strictly preserve earlier vs later ordering
 * without needing 25 sequential HTTP round-trips.
 */
function partitionFixturesByWave(
  fixtures: readonly DatasetIncidentFixture[],
): DatasetIncidentFixture[][] {
  const sorted = [...fixtures].sort((a, b) => {
    const aMs = a.incident.created ? Date.parse(a.incident.created) : 0;
    const bMs = b.incident.created ? Date.parse(b.incident.created) : 0;
    return aMs - bMs || a.incident.key.localeCompare(b.incident.key);
  });

  const origins = sorted.filter((f) => f.fixtureRole === 'repeat-earlier');
  const repeats = sorted.filter((f) => f.fixtureRole === 'repeat-later');
  const rest = sorted.filter(
    (f) => f.fixtureRole !== 'repeat-earlier' && f.fixtureRole !== 'repeat-later',
  );

  // Earlier historical origins first, then decoys/unrelated historical incidents,
  // then repeat/recent edge-case incidents last.
  return [origins, rest, repeats].filter((wave) => wave.length > 0);
}

/**
 * Idempotently loads the 25 deterministic fixture incidents and 7 corrective actions
 * (completed + open, one unassigned) into the chosen Jira project.
 */
export async function loadSampleDataIntoJira(options: {
  projectKey: string;
  actorAccountId: string | null;
  gateway: JiraSampleDataGateway;
}): Promise<LoadSampleIncidentsResult> {
  const projectKey = options.projectKey.trim().toUpperCase();
  if (!projectKey) {
    throw new Error('Please choose a Jira project before loading sample incidents.');
  }

  try {
    const [issueTypes, components, linkTypes, existingSampleIssues] = await Promise.all([
      options.gateway.getProjectIssueTypes(projectKey),
      options.gateway.getProjectComponents(projectKey),
      options.gateway.getIssueLinkTypes(),
      options.gateway.findSampleIssues(projectKey),
    ]);

    const { incidentType, usedIncidentLabelFallback, actionType } =
      selectIncidentAndActionIssueTypes(issueTypes);

    const componentsByName = new Map<string, ProjectComponentOption>(
      components.map((c) => [c.name.trim().toLowerCase(), c]),
    );

    const existingIncidentsBySummary = new Map<string, ExistingSampleIssueRecord>();
    const existingActionsBySummary = new Map<string, ExistingSampleIssueRecord>();

    for (const issue of existingSampleIssues) {
      const hasDemoLabel = issue.labels.some((l) => l.toLowerCase() === SAMPLE_DATA_LABEL);
      if (!hasDemoLabel) continue;
      const key = normalizeSummaryKey(issue.summary);
      const isAction = issue.labels.some(
        (l) => l.toLowerCase() === SAMPLE_CORRECTIVE_ACTION_LABEL,
      );
      if (isAction) {
        if (!existingActionsBySummary.has(key)) existingActionsBySummary.set(key, issue);
      } else if (!existingIncidentsBySummary.has(key)) {
        existingIncidentsBySummary.set(key, issue);
      }
    }

    const fixtureKeyToJiraKey = new Map<string, string>();
    const createdKeys: string[] = [];
    let incidentsCreated = 0;
    let incidentsReused = 0;

    const waves = partitionFixturesByWave(GOLDEN_DATASET_FIXTURES);
    for (const wave of waves) {
      await runWithConcurrency(wave, 5, async (fixture) => {
        const summary = formatSampleSummary(fixture.incident.summary);
        const norm = normalizeSummaryKey(summary);
        const existing = existingIncidentsBySummary.get(norm);
        if (existing) {
          fixtureKeyToJiraKey.set(fixture.incident.key, existing.key);
          incidentsReused += 1;
          return;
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
        const adfDesc = buildAdfDescription(fixture.incident.description);
        if (adfDesc) payload.fields.description = adfDesc;
        if (componentIds.length > 0) payload.fields.components = componentIds;

        const created = await options.gateway.createIssue(payload);
        fixtureKeyToJiraKey.set(fixture.incident.key, created.key);
        createdKeys.push(created.key);
        incidentsCreated += 1;
      });
    }

    let correctiveActionsCreated = 0;
    let correctiveActionsReused = 0;
    let linksCreated = 0;
    let linksReused = 0;
    let transitionsApplied = 0;

    const fixtureByKey = new Map<string, DatasetIncidentFixture>(
      GOLDEN_DATASET_FIXTURES.map((f) => [f.incident.key, f]),
    );

    await runWithConcurrency(DEMO_CORRECTIVE_ACTION_SEEDS, 4, async (seed) => {
      const summary = formatSampleSummary(seed.summary);
      const norm = normalizeSummaryKey(summary);
      const existingAction = existingActionsBySummary.get(norm);

      let actionJiraKey: string;
      let existingLinkedKeys: string[] = [];
      let isAlreadyDone = false;

      if (existingAction) {
        actionJiraKey = existingAction.key;
        existingLinkedKeys = existingAction.linkedIssueKeys;
        isAlreadyDone = existingAction.statusCategoryKey === 'done';
        correctiveActionsReused += 1;
      } else {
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

        const payload: CreateJiraIssuePayload = {
          fields: {
            project: { key: projectKey },
            issuetype: { id: actionType.id },
            summary,
            labels,
          },
        };
        if (componentIds.length > 0) payload.fields.components = componentIds;
        if (seed.assignee !== null && options.actorAccountId) {
          payload.fields.assignee = { accountId: options.actorAccountId };
        }
        if (seed.dueDate) {
          payload.fields.duedate = seed.dueDate;
        }

        const created = await options.gateway.createIssue(payload);
        actionJiraKey = created.key;
        createdKeys.push(actionJiraKey);
        correctiveActionsCreated += 1;
      }

      const targetIncidentJiraKey = fixtureKeyToJiraKey.get(seed.linkedHistoricalIncidentKey);
      if (targetIncidentJiraKey) {
        const alreadyLinked = existingLinkedKeys.some(
          (k) => k.toUpperCase() === targetIncidentJiraKey.toUpperCase(),
        );
        if (alreadyLinked) {
          linksReused += 1;
        } else {
          const linkTypeName = resolveIssueLinkTypeName(linkTypes, seed.relationshipType);
          await options.gateway.createIssueLink({
            linkTypeName,
            inwardIssueKey: targetIncidentJiraKey,
            outwardIssueKey: actionJiraKey,
          });
          linksCreated += 1;
        }
      }

      if (seed.statusCategoryKey === 'done' && !isAlreadyDone) {
        const transitioned = await options.gateway.transitionIssueToDone(actionJiraKey);
        if (transitioned) transitionsApplied += 1;
      }
    });

    const totalLoaded = incidentsCreated + incidentsReused;
    const message =
      incidentsCreated === 0 && correctiveActionsCreated === 0 && linksCreated === 0
        ? `Sample data already loaded in ${projectKey} (${incidentsReused} incidents, ${correctiveActionsReused} corrective actions reused; zero duplicates created).`
        : `Loaded sample data into ${projectKey}: ${incidentsCreated} created / ${incidentsReused} reused incidents (${totalLoaded} total), ${correctiveActionsCreated} created / ${correctiveActionsReused} reused corrective actions, ${linksCreated} links created.`;

    return {
      projectKey,
      incidentIssueTypeUsed: incidentType.name,
      usedIncidentLabelFallback,
      actionIssueTypeUsed: actionType.name,
      incidentsCreated,
      incidentsReused,
      correctiveActionsCreated,
      correctiveActionsReused,
      linksCreated,
      linksReused,
      transitionsApplied,
      createdKeys,
      message,
    };
  } catch (error) {
    throw new Error(formatSampleDataPermissionError(error, 'Loading sample incidents'));
  }
}

/**
 * Deletes ONLY Jira issues explicitly carrying the `remedytrace-demo` label.
 * Refuses to delete any issue missing the exact marker label.
 */
export async function removeSampleDataFromJira(options: {
  projectKey?: string;
  gateway: JiraSampleDataGateway;
}): Promise<RemoveSampleDataResult> {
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

    const deletedKeys: string[] = [];
    const failedKeys: Array<{ key: string; error: string }> = [];

    await runWithConcurrency(eligibleToDelete, 4, async (issue) => {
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

    const message =
      deletedKeys.length === 0
        ? 'No issues labeled remedytrace-demo were found to remove.'
        : `Removed ${deletedKeys.length} sample issues labeled ${SAMPLE_DATA_LABEL}.`;

    return {
      deletedCount: deletedKeys.length,
      deletedKeys,
      skippedNonDemoKeys,
      failedKeys,
      message,
    };
  } catch (error) {
    throw new Error(formatSampleDataPermissionError(error, 'Removing sample data'));
  }
}

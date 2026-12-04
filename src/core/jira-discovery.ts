import { isBoundedJql } from './jira-search';
import type { JiraSearchRequestBody } from './types';

export const DISCOVERY_MOBL_JQL = 'project = MOBL AND created >= -365d ORDER BY created DESC';
export const DISCOVERY_SITE_RECENT_JQL = 'created >= -365d ORDER BY created DESC';
export const DISCOVERY_MAX_RESULTS = 50;
export const DISCOVERY_MAX_PAGES = 2;

export const DISCOVERY_SEARCH_FIELDS = [
  'summary',
  'status',
  'issuetype',
  'labels',
  'components',
  'created',
  'project',
  'issuelinks',
  'subtasks',
  'description',
] as const;

export interface JiraIssueTypeInfo {
  id: string;
  name: string;
  subtask: boolean;
}

export interface DiscoveryLinkSummary {
  typeName: string | null;
  relationLabel: string | null;
  direction: 'inward' | 'outward' | 'unknown';
  targetKey: string;
}

export interface DiscoveryIssueRecord {
  key: string;
  projectKey: string | null;
  summary: string;
  issueType: string | null;
  status: string | null;
  statusCategory: string | null;
  labels: string[];
  components: string[];
  created: string | null;
  hasDescription: boolean;
  links: DiscoveryLinkSummary[];
  subtaskKeys: string[];
}

export interface DiscoverySingleIssueCheck {
  key: string;
  issueType: string | null;
  status: string | null;
  hasDescription: boolean;
  hasAssignee: boolean;
  hasDueDate: boolean;
  linkCount: number;
  subtaskCount: number;
  labels: string[];
  components: string[];
}

export interface JiraDiscoveryReport {
  availableIssueTypes: JiraIssueTypeInfo[];
  projectsObserved: string[];
  moblIssueCount: number;
  moblLimitReached: boolean;
  siteRecentCount: number;
  siteRecentLimitReached: boolean;
  issueTypeCounts: Record<string, number>;
  labelsFound: Array<{ label: string; count: number }>;
  componentsFound: Array<{ component: string; count: number }>;
  explicitIncidentKeys: string[];
  explicitIncidentLabelsFound: string[];
  explicitCorrectiveActionKeys: string[];
  issuesWithLinks: Array<{ key: string; links: DiscoveryLinkSummary[] }>;
  issuesWithSubtasks: Array<{ key: string; subtaskKeys: string[] }>;
  explicitIncidentActionLinks: Array<{
    incidentKey: string;
    actionKey: string;
    relation: string | null;
  }>;
  sampledSingleIssues: DiscoverySingleIssueCheck[];
  moblPreviewKeys: Array<{
    key: string;
    issueType: string | null;
    status: string | null;
    labels: string[];
    components: string[];
    linkCount: number;
    subtaskCount: number;
  }>;
  missingInformation: string[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

export function isExplicitIncidentRecord(issue: Pick<DiscoveryIssueRecord, 'issueType' | 'labels'>): boolean {
  const typeNorm = issue.issueType ? normalizeToken(issue.issueType) : '';
  if (typeNorm === 'incident' || typeNorm === '[system] incident') {
    return true;
  }
  return issue.labels.some((label) => {
    const norm = normalizeToken(label);
    return norm === 'incident';
  });
}

export function isExplicitCorrectiveActionRecord(
  issue: Pick<DiscoveryIssueRecord, 'issueType' | 'labels'>,
): boolean {
  const typeNorm = issue.issueType ? normalizeToken(issue.issueType) : '';
  if (typeNorm === 'corrective action' || typeNorm === 'corrective-action') {
    return true;
  }
  return issue.labels.some((label) => {
    const norm = normalizeToken(label);
    return norm === 'corrective-action';
  });
}

export function buildDiscoverySearchRequest(options: {
  jql: string;
  nextPageToken?: string;
  maxResults?: number;
}): JiraSearchRequestBody {
  const jql = options.jql.trim();
  if (!isBoundedJql(jql)) {
    throw new Error(`Discovery JQL must be bounded: "${options.jql}"`);
  }
  const maxResults = options.maxResults ?? DISCOVERY_MAX_RESULTS;
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 100) {
    throw new Error('Discovery maxResults must be an integer between 1 and 100.');
  }
  const body: JiraSearchRequestBody = {
    jql,
    fields: [...DISCOVERY_SEARCH_FIELDS],
    maxResults,
  };
  const token = readOptionalString(options.nextPageToken);
  if (token) {
    body.nextPageToken = token;
  }
  return body;
}

export function parseIssueTypesResponse(raw: unknown): JiraIssueTypeInfo[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid /rest/api/3/issuetype response: expected an array.');
  }

  const seen = new Set<string>();
  const types: JiraIssueTypeInfo[] = [];

  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = readOptionalString(rec.id);
    const name = readOptionalString(rec.name);
    if (!id || !name) continue;
    const dedupeKey = `${id}:${name.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    types.push({
      id,
      name,
      subtask: rec.subtask === true,
    });
  }

  return types.sort((a, b) => a.name.localeCompare(b.name));
}

function parseIssueLinks(rawLinks: unknown): DiscoveryLinkSummary[] {
  if (!Array.isArray(rawLinks)) {
    return [];
  }

  const links: DiscoveryLinkSummary[] = [];
  for (const rawLink of rawLinks) {
    const link = asRecord(rawLink);
    if (!link) continue;
    const typeRec = asRecord(link.type);
    const typeName = typeRec ? readOptionalString(typeRec.name) : null;
    const inward = asRecord(link.inwardIssue);
    const outward = asRecord(link.outwardIssue);

    const inwardKey = inward ? readOptionalString(inward.key) : null;
    if (inwardKey) {
      links.push({
        typeName,
        relationLabel: typeRec ? readOptionalString(typeRec.inward) : null,
        direction: 'inward',
        targetKey: inwardKey,
      });
    }

    const outwardKey = outward ? readOptionalString(outward.key) : null;
    if (outwardKey) {
      links.push({
        typeName,
        relationLabel: typeRec ? readOptionalString(typeRec.outward) : null,
        direction: 'outward',
        targetKey: outwardKey,
      });
    }
  }

  return links;
}

function parseSubtaskKeys(rawSubtasks: unknown): string[] {
  if (!Array.isArray(rawSubtasks)) {
    return [];
  }
  const keys: string[] = [];
  for (const item of rawSubtasks) {
    const rec = asRecord(item);
    const key = rec ? readOptionalString(rec.key) : null;
    if (key) {
      keys.push(key);
    }
  }
  return keys;
}

export function extractDiscoveryIssueRecord(rawIssue: unknown): DiscoveryIssueRecord {
  const issue = asRecord(rawIssue);
  if (!issue) {
    throw new Error('Invalid Jira issue object in discovery response.');
  }
  const key = readOptionalString(issue.key);
  if (!key) {
    throw new Error('Jira issue missing key in discovery response.');
  }

  const fields = asRecord(issue.fields) ?? {};
  const issueTypeRec = asRecord(fields.issuetype);
  const statusRec = asRecord(fields.status);
  const statusCategoryRec = statusRec ? asRecord(statusRec.statusCategory) : null;
  const projectRec = asRecord(fields.project);

  const labels = Array.isArray(fields.labels)
    ? fields.labels
        .map((l) => readOptionalString(l))
        .filter((l): l is string => l !== null)
    : [];

  const components = Array.isArray(fields.components)
    ? fields.components
        .map((c) => {
          const rec = asRecord(c);
          return rec ? readOptionalString(rec.name) : null;
        })
        .filter((c): c is string => c !== null)
    : [];

  const hasDescription = Boolean(
    typeof fields.description === 'string'
      ? fields.description.trim().length > 0
      : asRecord(fields.description) !== null,
  );

  return {
    key,
    projectKey: projectRec ? readOptionalString(projectRec.key) : null,
    summary: readOptionalString(fields.summary) ?? '(No summary)',
    issueType: issueTypeRec ? readOptionalString(issueTypeRec.name) : null,
    status: statusRec ? readOptionalString(statusRec.name) : null,
    statusCategory: statusCategoryRec ? readOptionalString(statusCategoryRec.name) : null,
    labels,
    components,
    created: readOptionalString(fields.created),
    hasDescription,
    links: parseIssueLinks(fields.issuelinks),
    subtaskKeys: parseSubtaskKeys(fields.subtasks),
  };
}

export function parseDiscoverySearchPage(raw: unknown): {
  issues: DiscoveryIssueRecord[];
  nextPageToken?: string;
  isLast: boolean;
} {
  const payload = asRecord(raw);
  if (!payload || !Array.isArray(payload.issues)) {
    throw new Error('Invalid discovery search response: expected issues array.');
  }

  const issues = payload.issues.map(extractDiscoveryIssueRecord);
  const nextPageToken = readOptionalString(payload.nextPageToken) ?? undefined;
  const isLast = payload.isLast === true || nextPageToken === undefined;

  return { issues, nextPageToken, isLast };
}

export function extractSingleIssueDiagnosticCheck(rawIssue: unknown): DiscoverySingleIssueCheck {
  const base = extractDiscoveryIssueRecord(rawIssue);
  const issue = asRecord(rawIssue)!;
  const fields = asRecord(issue.fields) ?? {};

  return {
    key: base.key,
    issueType: base.issueType,
    status: base.status,
    hasDescription: base.hasDescription,
    hasAssignee: asRecord(fields.assignee) !== null,
    hasDueDate: readOptionalString(fields.duedate) !== null,
    linkCount: base.links.length,
    subtaskCount: base.subtaskKeys.length,
    labels: base.labels,
    components: base.components,
  };
}

export function summarizeJiraDiscovery(input: {
  availableIssueTypes: JiraIssueTypeInfo[];
  moblIssues: DiscoveryIssueRecord[];
  moblLimitReached: boolean;
  siteRecentIssues: DiscoveryIssueRecord[];
  siteRecentLimitReached: boolean;
  sampledSingleIssues: DiscoverySingleIssueCheck[];
}): JiraDiscoveryReport {
  const combinedMap = new Map<string, DiscoveryIssueRecord>();
  for (const issue of [...input.moblIssues, ...input.siteRecentIssues]) {
    if (!combinedMap.has(issue.key)) {
      combinedMap.set(issue.key, issue);
    }
  }
  const allUniqueIssues = Array.from(combinedMap.values());

  const projectSet = new Set<string>();
  const issueTypeCounts: Record<string, number> = {};
  const labelCounts = new Map<string, number>();
  const componentCounts = new Map<string, number>();

  for (const issue of allUniqueIssues) {
    if (issue.projectKey) projectSet.add(issue.projectKey);
    const typeName = issue.issueType ?? '(Unknown)';
    issueTypeCounts[typeName] = (issueTypeCounts[typeName] ?? 0) + 1;

    for (const label of issue.labels) {
      labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
    }
    for (const comp of issue.components) {
      componentCounts.set(comp, (componentCounts.get(comp) ?? 0) + 1);
    }
  }

  const byKey = combinedMap;
  const explicitIncidentKeys = allUniqueIssues
    .filter(isExplicitIncidentRecord)
    .map((i) => i.key)
    .sort();
  const explicitIncidentKeySet = new Set(explicitIncidentKeys);

  const explicitCorrectiveActionKeys = allUniqueIssues
    .filter(isExplicitCorrectiveActionRecord)
    .map((i) => i.key)
    .sort();
  const explicitActionKeySet = new Set(explicitCorrectiveActionKeys);

  const explicitIncidentLabelsFound = Array.from(labelCounts.keys())
    .filter((label) => {
      const norm = normalizeToken(label);
      return norm === 'incident' || norm === 'corrective-action' || norm.startsWith('svc-');
    })
    .sort();

  const issuesWithLinks = allUniqueIssues
    .filter((i) => i.links.length > 0)
    .map((i) => ({ key: i.key, links: i.links }));

  const issuesWithSubtasks = allUniqueIssues
    .filter((i) => i.subtaskKeys.length > 0)
    .map((i) => ({ key: i.key, subtaskKeys: i.subtaskKeys }));

  const explicitIncidentActionLinks: Array<{
    incidentKey: string;
    actionKey: string;
    relation: string | null;
  }> = [];

  for (const incKey of explicitIncidentKeys) {
    const inc = byKey.get(incKey);
    if (!inc) continue;
    for (const link of inc.links) {
      if (explicitActionKeySet.has(link.targetKey)) {
        explicitIncidentActionLinks.push({
          incidentKey: incKey,
          actionKey: link.targetKey,
          relation: link.relationLabel ?? link.typeName,
        });
      }
    }
    for (const subKey of inc.subtaskKeys) {
      if (explicitActionKeySet.has(subKey)) {
        explicitIncidentActionLinks.push({
          incidentKey: incKey,
          actionKey: subKey,
          relation: 'subtask',
        });
      }
    }
  }

  const missingInformation: string[] = [];
  if (input.moblLimitReached || input.siteRecentLimitReached) {
    missingInformation.push(
      `Bounded discovery scan capped at ${DISCOVERY_MAX_RESULTS * DISCOVERY_MAX_PAGES} issues per JQL query (` +
        `MOBL limitReached=${input.moblLimitReached}, site-wide limitReached=${input.siteRecentLimitReached}); older issues beyond the window were not fetched.`,
    );
  }
  if (!input.availableIssueTypes.some((t) => normalizeToken(t.name) === 'incident')) {
    missingInformation.push('No native Jira issue type named "Incident" was returned by GET /rest/api/3/issuetype.');
  }
  if (explicitIncidentKeys.length === 0) {
    missingInformation.push(
      'No inspected issues matched explicit incident classification (issueType "Incident" or label "incident").',
    );
  }
  if (explicitCorrectiveActionKeys.length === 0) {
    missingInformation.push(
      'No inspected issues matched explicit corrective-action classification (issueType "Corrective Action" or label "corrective-action").',
    );
  }
  if (explicitIncidentKeySet.size > 0 && explicitIncidentActionLinks.length === 0) {
    missingInformation.push(
      'No explicit issue links or subtasks connected an identified incident to an identified corrective-action issue.',
    );
  }

  return {
    availableIssueTypes: input.availableIssueTypes,
    projectsObserved: Array.from(projectSet).sort(),
    moblIssueCount: input.moblIssues.length,
    moblLimitReached: input.moblLimitReached,
    siteRecentCount: input.siteRecentIssues.length,
    siteRecentLimitReached: input.siteRecentLimitReached,
    issueTypeCounts,
    labelsFound: Array.from(labelCounts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    componentsFound: Array.from(componentCounts.entries())
      .map(([component, count]) => ({ component, count }))
      .sort((a, b) => b.count - a.count || a.component.localeCompare(b.component)),
    explicitIncidentKeys,
    explicitIncidentLabelsFound,
    explicitCorrectiveActionKeys,
    issuesWithLinks,
    issuesWithSubtasks,
    explicitIncidentActionLinks,
    sampledSingleIssues: input.sampledSingleIssues,
    moblPreviewKeys: input.moblIssues.slice(0, 10).map((issue) => ({
      key: issue.key,
      issueType: issue.issueType,
      status: issue.status,
      labels: issue.labels,
      components: issue.components,
      linkCount: issue.links.length,
      subtaskCount: issue.subtaskKeys.length,
    })),
    missingInformation,
  };
}

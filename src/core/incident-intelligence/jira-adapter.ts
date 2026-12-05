import { parseSampleChronologyFromDescription } from '../sample-chronology';
import type { Incident, IncidentMetadata, IncidentProject } from './types';

export const INCIDENT_JIRA_SEARCH_FIELDS = [
  'summary',
  'description',
  'status',
  'labels',
  'components',
  'issuetype',
  'created',
  'project',
] as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readNameField(value: unknown): string | null {
  const record = asRecord(value);
  return record ? readOptionalString(record.name) : null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => readOptionalString(item))
    .filter((item): item is string => item !== null);
}

function readComponentNames(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => readNameField(item))
    .filter((name): name is string => name !== null);
}

/**
 * Recursively extracts plain text from either a string or an Atlassian Document Format (ADF) node.
 */
export function extractAdfPlainText(node: unknown): string | null {
  if (typeof node === 'string') {
    const trimmed = node.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  const record = asRecord(node);
  if (!record) {
    return null;
  }

  const parts: string[] = [];

  if (typeof record.text === 'string' && record.text.length > 0) {
    parts.push(record.text);
  }

  const attrs = asRecord(record.attrs);
  if (attrs && typeof attrs.text === 'string' && attrs.text.length > 0) {
    parts.push(attrs.text);
  }

  if (Array.isArray(record.content)) {
    const childTexts = record.content
      .map((child) => extractAdfPlainText(child))
      .filter((text): text is string => text !== null && text.length > 0);
    if (childTexts.length > 0) {
      const separator =
        record.type === 'paragraph' || record.type === 'text' ? ' ' : '\n';
      parts.push(childTexts.join(separator));
    }
  }

  const joined = parts.join(' ').replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim();
  return joined.length > 0 ? joined : null;
}

function extractProject(value: unknown): IncidentProject | null {
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  const key = readOptionalString(record.key);
  const name = readOptionalString(record.name);
  const id = readOptionalString(record.id);
  if (!key && !name && !id) {
    return null;
  }
  return { id, key, name };
}

function extractLinkedIssueKeys(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const keys = new Set<string>();
  for (const rawLink of value) {
    const link = asRecord(rawLink);
    if (!link) continue;
    const inward = asRecord(link.inwardIssue);
    const outward = asRecord(link.outwardIssue);
    const inwardKey = inward ? readOptionalString(inward.key) : null;
    const outwardKey = outward ? readOptionalString(outward.key) : null;
    if (inwardKey) keys.add(inwardKey);
    if (outwardKey) keys.add(outwardKey);
  }
  return Array.from(keys).sort();
}

export function buildIncidentMetadata(
  incident: Pick<Incident, 'description' | 'components' | 'labels' | 'issueType' | 'created' | 'project'>,
  source: IncidentMetadata['source'],
  simulatedOccurredAt?: string | null,
): IncidentMetadata {
  const missingFields: IncidentMetadata['missingFields'] = [];
  const hasDescription = Boolean(incident.description && incident.description.trim().length > 0);
  const hasComponents = incident.components.length > 0;
  const hasLabels = incident.labels.length > 0;

  if (!hasDescription) missingFields.push('description');
  if (!hasComponents) missingFields.push('components');
  if (!hasLabels) missingFields.push('labels');
  if (!incident.issueType) missingFields.push('issueType');
  if (!incident.created) missingFields.push('created');
  if (!incident.project?.key) missingFields.push('project');

  return {
    source,
    isSyntheticFixture: source === 'evaluation-fixture',
    hasDescription,
    hasComponents,
    hasLabels,
    isComplete: missingFields.length === 0,
    missingFields,
    ...(simulatedOccurredAt ? { simulatedOccurredAt } : {}),
  };
}

/**
 * Maps a raw Jira REST API v3 issue payload into a normalized Incident without inventing missing data.
 */
export function mapJiraIssueToIncident(rawIssue: unknown): Incident {
  const issue = asRecord(rawIssue);
  if (!issue) {
    throw new Error('Cannot map Jira issue: expected an issue object.');
  }

  const key = readOptionalString(issue.key);
  if (!key) {
    throw new Error('Cannot map Jira issue: missing issue key.');
  }

  const id = readOptionalString(issue.id) ?? undefined;
  const fields = asRecord(issue.fields) ?? {};

  const summary = readOptionalString(fields.summary) ?? '';
  const rawDescription = extractAdfPlainText(fields.description);
  const issueType = readNameField(fields.issuetype);
  const status = readNameField(fields.status);
  const labels = readStringArray(fields.labels);
  const components = readComponentNames(fields.components);
  const created = readOptionalString(fields.created);
  const project = extractProject(fields.project);
  const linkedIssueKeys = extractLinkedIssueKeys(fields.issuelinks);
  const chronology = parseSampleChronologyFromDescription(rawDescription, labels);
  const description = chronology.cleanDescription;

  const partial = {
    key,
    id,
    summary,
    description,
    issueType,
    status,
    labels,
    components,
    created,
    project,
    ...(linkedIssueKeys.length > 0 ? { linkedIssueKeys } : {}),
  };

  return {
    ...partial,
    metadata: buildIncidentMetadata(partial, 'jira', chronology.occurredAtIso),
  };
}

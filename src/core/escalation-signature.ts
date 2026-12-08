import { classifyIncidentEligibility, type IncidentEligibilityConfig } from './incident-eligibility';
import { extractAdfPlainText } from './incident-intelligence/jira-adapter';
import { detectSampleIssueSignals } from './sample-chronology';

export const REMEDYTRACE_ESCALATION_LABEL = 'remedytrace-escalation';
export const REMEDYTRACE_SIMULATED_ESCALATION_LABEL = 'remedytrace-simulated-sample';
export const REMEDYTRACE_ESCALATION_PROPERTY_KEY = 'remedytrace.escalation';

export interface ParsedEscalationSignature {
  currentIncidentKey: string;
  earlierIncidentKey: string;
  signature: string;
}

export interface DiscoveredEscalationIssue {
  issueKey: string;
  issueUrl: string;
  summary: string;
  status: string | null;
  projectKey: string | null;
  issueType: string | null;
  earlierIncidentKey: string;
  signature: string;
  linkedIncidentKeys?: string[];
  linkedCorrectiveActionKeys?: string[];
  isSampleDemoIssue: boolean;
  discoveryBasis: 'issue-link' | 'issue-property' | 'jql-fallback';
}

export interface PersistedEscalationPropertyValue {
  escalationIssueKey: string;
  earlierIncidentKey: string;
  signature: string;
  createdAt?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function buildBrowseUrl(issueKey: string): string {
  return `/browse/${encodeURIComponent(issueKey)}`;
}

export function buildEscalationIssueSignature(
  currentIncidentKey: string,
  earlierIncidentKey: string,
): string {
  return `[RemedyTrace-Escalation: ${currentIncidentKey.trim().toUpperCase()} -> ${earlierIncidentKey.trim().toUpperCase()}]`;
}

const SIGNATURE_REGEX =
  /\[RemedyTrace-Escalation:\s*([A-Z][A-Z0-9_]*-\d+)\s*->\s*([A-Z][A-Z0-9_]*-\d+)\s*\]/gi;

export function parseAllEscalationSignatures(
  plainText: string | null | undefined,
): ParsedEscalationSignature[] {
  if (!plainText || typeof plainText !== 'string') return [];
  const results: ParsedEscalationSignature[] = [];
  const seen = new Set<string>();
  SIGNATURE_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = SIGNATURE_REGEX.exec(plainText)) !== null) {
    const currentIncidentKey = match[1].toUpperCase();
    const earlierIncidentKey = match[2].toUpperCase();
    const signature = buildEscalationIssueSignature(currentIncidentKey, earlierIncidentKey);
    if (!seen.has(signature)) {
      seen.add(signature);
      results.push({
        currentIncidentKey,
        earlierIncidentKey,
        signature,
      });
    }
  }

  return results;
}

export function parseEscalationIssueSignature(
  plainText: string | null | undefined,
): ParsedEscalationSignature | null {
  const all = parseAllEscalationSignatures(plainText);
  return all[0] ?? null;
}

function extractRawIssueDetails(rawIssue: unknown): {
  key: string | null;
  summary: string;
  descriptionText: string;
  labels: string[];
  issueType: string | null;
  status: string | null;
  projectKey: string | null;
  linkedIssueKeys: string[];
  isSampleDemoIssue: boolean;
} {
  const issue = asRecord(rawIssue);
  const key = issue ? readOptionalString(issue.key) : null;
  const fields = (issue ? asRecord(issue.fields) : null) ?? {};
  const summary = readOptionalString(fields.summary) ?? '';
  const descriptionText = extractAdfPlainText(fields.description) ?? '';
  const labels = Array.isArray(fields.labels)
    ? fields.labels.map(readOptionalString).filter((l): l is string => l !== null)
    : [];
  const issueType = readOptionalString(asRecord(fields.issuetype)?.name);
  const status = readOptionalString(asRecord(fields.status)?.name);
  const projectKey = readOptionalString(asRecord(fields.project)?.key);

  const linkedIssueKeys: string[] = [];
  if (Array.isArray(fields.issuelinks)) {
    for (const rawLink of fields.issuelinks) {
      const link = asRecord(rawLink);
      if (!link) continue;
      const inKey = readOptionalString(asRecord(link.inwardIssue)?.key);
      const outKey = readOptionalString(asRecord(link.outwardIssue)?.key);
      if (inKey) linkedIssueKeys.push(inKey.toUpperCase());
      if (outKey) linkedIssueKeys.push(outKey.toUpperCase());
    }
  }

  const isSampleDemoIssue =
    labels.some((l) => l.trim().toLowerCase() === REMEDYTRACE_SIMULATED_ESCALATION_LABEL) ||
    /^\s*\[SIMULATED SAMPLE\]/i.test(summary) ||
    descriptionText.includes('[SIMULATED SAMPLE DATA') ||
    detectSampleIssueSignals({
      labels,
      summary,
      description: descriptionText,
    }).isSampleDemo;

  return {
    key: key ? key.toUpperCase() : null,
    summary,
    descriptionText,
    labels,
    issueType,
    status,
    projectKey: projectKey ? projectKey.toUpperCase() : null,
    linkedIssueKeys,
    isSampleDemoIssue,
  };
}

/**
 * Strictly determines whether a raw Jira issue is a RemedyTrace-generated escalation
 * issue so it can NEVER be misclassified as an unfinished corrective action.
 */
export function isRemedyTraceEscalationIssue(rawIssue: unknown): boolean {
  const details = extractRawIssueDetails(rawIssue);
  if (!details.key) return false;

  const hasEscalationLabel = details.labels.some(
    (l) => l.trim().toLowerCase() === REMEDYTRACE_ESCALATION_LABEL,
  );
  if (hasEscalationLabel) {
    return true;
  }

  if (parseAllEscalationSignatures(details.descriptionText).length > 0) {
    return true;
  }

  const hasEscalationSummary =
    /^(?:\[SIMULATED SAMPLE\]\s*)?Escalation:\s+[A-Z][A-Z0-9_]*-\d+\s+resembles\s+[A-Z][A-Z0-9_]*-\d+/i.test(
      details.summary,
    );
  const hasEscalationMarkers =
    details.descriptionText.includes('Current Incident:') &&
    details.descriptionText.includes('Matched Earlier Incident:') &&
    (details.descriptionText.includes('Unfinished Corrective Action') ||
      details.descriptionText.includes('Evidence Summary:'));

  return hasEscalationSummary && hasEscalationMarkers;
}

/**
 * Validates that a candidate Jira issue is a genuine, same-project RemedyTrace escalation
 * for the specified incident and one of its matched historical incidents.
 * Never trusts summary text alone — requires verified signature and relationship/label/project checks.
 */
export function validateEscalationCandidateForIncident(options: {
  rawIssue: unknown;
  currentIncidentKey: string;
  currentProjectKey: string | null;
  matchedHistoricalKeys: ReadonlySet<string>;
  knownCorrectiveActionKeys?: ReadonlySet<string>;
  discoveryBasis: DiscoveredEscalationIssue['discoveryBasis'];
  requireRelationshipOrLabel?: boolean;
  eligibilityConfig?: IncidentEligibilityConfig;
}): DiscoveredEscalationIssue | null {
  const details = extractRawIssueDetails(options.rawIssue);
  if (!details.key) return null;

  const currentKey = options.currentIncidentKey.trim().toUpperCase();
  if (details.key === currentKey || options.matchedHistoricalKeys.has(details.key)) {
    return null;
  }

  const expectedProject = options.currentProjectKey?.trim().toUpperCase() || null;
  if (!expectedProject || !details.projectKey || details.projectKey !== expectedProject) {
    return null;
  }

  // Must not be an eligible incident issue
  const incidentCheck = classifyIncidentEligibility(
    {
      key: details.key,
      issueType: details.issueType,
      labels: details.labels,
      projectKey: details.projectKey,
    },
    options.eligibilityConfig,
  );
  if (incidentCheck.eligible) {
    return null;
  }

  // Strictly require verified signature matching (CURRENT -> MATCHED_HISTORICAL); never trust summary alone
  const signatures = parseAllEscalationSignatures(details.descriptionText);
  const matchedSig = signatures.find(
    (sig) =>
      sig.currentIncidentKey === currentKey &&
      options.matchedHistoricalKeys.has(sig.earlierIncidentKey),
  );
  if (!matchedSig) {
    return null;
  }

  const hasEscalationLabel = details.labels.some(
    (l) => l.trim().toLowerCase() === REMEDYTRACE_ESCALATION_LABEL,
  );
  const candidateLinksIncidentPair =
    details.linkedIssueKeys.includes(currentKey) ||
    details.linkedIssueKeys.includes(matchedSig.earlierIncidentKey);

  if (options.requireRelationshipOrLabel) {
    if (!hasEscalationLabel && !candidateLinksIncidentPair) {
      return null;
    }
  }

  const uniqueLinkedKeys = Array.from(new Set(details.linkedIssueKeys));
  const linkedIncidentKeys = uniqueLinkedKeys.filter(
    (k) => k === currentKey || options.matchedHistoricalKeys.has(k),
  );
  const linkedCorrectiveActionKeys = options.knownCorrectiveActionKeys
    ? uniqueLinkedKeys.filter((k) => options.knownCorrectiveActionKeys!.has(k))
    : [];

  return {
    issueKey: details.key,
    issueUrl: buildBrowseUrl(details.key),
    summary: details.summary || '(No summary)',
    status: details.status,
    projectKey: details.projectKey,
    issueType: details.issueType,
    earlierIncidentKey: matchedSig.earlierIncidentKey,
    signature: matchedSig.signature,
    linkedIncidentKeys,
    linkedCorrectiveActionKeys,
    isSampleDemoIssue: details.isSampleDemoIssue,
    discoveryBasis: options.discoveryBasis,
  };
}

import { isBoundedJql } from './jira-search';
import type { JiraIssueTypeInfo } from './jira-discovery';

export const DEFAULT_INCIDENT_ISSUE_TYPES = [
  'Incident',
  '[System] Incident',
  'Security Incident',
] as const;

export const DEFAULT_INCIDENT_LABELS = ['incident'] as const;

export const NON_INCIDENT_ACTION_LABELS = [
  'corrective-action',
  'remediation',
  'postmortem-action',
  'follow-up',
] as const;

export const DEFAULT_SEARCH_LOOKBACK_DAYS = 365;

export interface ProjectIncidentRule {
  projectKey: string;
  issueTypes?: readonly string[];
  requiredLabels?: readonly string[];
}

export interface IncidentEligibilityConfig {
  incidentIssueTypes: readonly string[];
  incidentLabels: readonly string[];
  projectRules: readonly ProjectIncidentRule[];
  lookbackDays: number;
}

export const DEFAULT_ELIGIBILITY_CONFIG: IncidentEligibilityConfig = {
  incidentIssueTypes: DEFAULT_INCIDENT_ISSUE_TYPES,
  incidentLabels: DEFAULT_INCIDENT_LABELS,
  projectRules: [],
  lookbackDays: DEFAULT_SEARCH_LOOKBACK_DAYS,
};

export interface EligibilityInput {
  key: string;
  issueType: string | null;
  labels: readonly string[];
  projectKey?: string | null;
}

export interface IncidentEligibilityResult {
  eligible: boolean;
  matchedBy: 'issue-type' | 'label' | 'project-rule' | 'none';
  reason: string;
  issueType: string | null;
  matchedLabels: string[];
  warnings: string[];
}

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function escapeJqlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Classifies whether a Jira issue is explicitly eligible as an incident.
 * Ordinary Tasks, Bugs, Stories, Epics, or Service Requests are never silently treated
 * as production incidents unless they match a configured incident type, explicit label,
 * or documented project rule.
 */
export function classifyIncidentEligibility(
  input: EligibilityInput,
  config: IncidentEligibilityConfig = DEFAULT_ELIGIBILITY_CONFIG,
): IncidentEligibilityResult {
  const normalizedType = normalize(input.issueType);
  const configuredTypes = new Set(config.incidentIssueTypes.map(normalize));
  const configuredLabels = new Set(config.incidentLabels.map(normalize));

  const matchedLabels = input.labels.filter((label) => configuredLabels.has(normalize(label)));

  if (normalizedType && configuredTypes.has(normalizedType)) {
    return {
      eligible: true,
      matchedBy: 'issue-type',
      reason: `Eligible via Jira issue type "${input.issueType}".`,
      issueType: input.issueType,
      matchedLabels,
      warnings: [],
    };
  }

  if (matchedLabels.length > 0) {
    const actionLabelMatch = input.labels.find((l) =>
      (NON_INCIDENT_ACTION_LABELS as readonly string[]).includes(normalize(l)),
    );
    if (actionLabelMatch) {
      return {
        eligible: false,
        matchedBy: 'none',
        reason: `Issue ${input.key} (${input.issueType ?? 'Unknown type'}) carries corrective-action label "${actionLabelMatch}" and is not typed as an incident; corrective actions are excluded from incident matching.`,
        issueType: input.issueType,
        matchedLabels: [],
        warnings: [
          'Corrective-action issues are never treated as incidents unless explicitly typed as an Incident.',
        ],
      };
    }

    return {
      eligible: true,
      matchedBy: 'label',
      reason: `Eligible via explicit incident label (${matchedLabels.join(', ')}) on Jira issue type "${input.issueType ?? 'Unknown'}".`,
      issueType: input.issueType,
      matchedLabels,
      warnings: [],
    };
  }

  const projectNorm = normalize(input.projectKey);
  if (projectNorm && config.projectRules.length > 0) {
    for (const rule of config.projectRules) {
      if (normalize(rule.projectKey) !== projectNorm) {
        continue;
      }
      const ruleTypes = (rule.issueTypes ?? []).map(normalize);
      const ruleLabels = (rule.requiredLabels ?? []).map(normalize);
      const typeOk = ruleTypes.length === 0 || (normalizedType.length > 0 && ruleTypes.includes(normalizedType));
      const labelOk =
        ruleLabels.length === 0 ||
        input.labels.some((label) => ruleLabels.includes(normalize(label)));

      if (typeOk && labelOk && (ruleTypes.length > 0 || ruleLabels.length > 0)) {
        return {
          eligible: true,
          matchedBy: 'project-rule',
          reason: `Eligible via documented project classification rule for ${rule.projectKey}.`,
          issueType: input.issueType,
          matchedLabels: input.labels.filter((l) => ruleLabels.includes(normalize(l))),
          warnings: [],
        };
      }
    }
  }

  const typeDisplay = input.issueType ?? 'unknown issue type';
  const labelDisplay = input.labels.length > 0 ? input.labels.join(', ') : 'none';
  return {
    eligible: false,
    matchedBy: 'none',
    reason:
      `Issue ${input.key} (${typeDisplay}; labels: ${labelDisplay}) does not match explicit incident ` +
      `classification (issue type in [${config.incidentIssueTypes.join(', ')}] or label "${config.incidentLabels.join('", "')}").`,
    issueType: input.issueType,
    matchedLabels: [],
    warnings: [
      'Ordinary Jira Tasks, Bugs, Epics, or Requests are not automatically classified as incidents without explicit metadata.',
    ],
  };
}

/**
 * Resolves which configured incident issue types actually exist on the current Jira site
 * so generated JQL never triggers HTTP 400 errors for absent issue types.
 */
export function resolveAvailableIncidentTypeNames(
  siteIssueTypes: readonly JiraIssueTypeInfo[],
  config: IncidentEligibilityConfig = DEFAULT_ELIGIBILITY_CONFIG,
): string[] {
  const configuredSet = new Set(config.incidentIssueTypes.map(normalize));
  const matchedNames = new Set<string>();

  for (const siteType of siteIssueTypes) {
    if (!siteType.subtask && configuredSet.has(normalize(siteType.name))) {
      matchedNames.add(siteType.name);
    }
  }

  return Array.from(matchedNames).sort();
}

/**
 * Builds a strictly bounded, Jira-site-safe JQL query for retrieving eligible historical incidents.
 */
export function buildBoundedIncidentSearchJql(options?: {
  availableIncidentTypeNames?: readonly string[];
  config?: IncidentEligibilityConfig;
}): string {
  const config = options?.config ?? DEFAULT_ELIGIBILITY_CONFIG;
  const days = Math.max(1, Math.min(3650, Math.floor(config.lookbackDays)));

  const clauses: string[] = [];

  const availableTypes = options?.availableIncidentTypeNames ?? [];
  if (availableTypes.length > 0) {
    const quotedTypes = availableTypes.map((name) => `"${escapeJqlString(name)}"`).join(', ');
    clauses.push(`issuetype in (${quotedTypes})`);
  }

  for (const label of config.incidentLabels) {
    clauses.push(`labels = "${escapeJqlString(label)}"`);
  }

  if (clauses.length === 0) {
    throw new Error('At least one incident eligibility JQL clause is required.');
  }

  const eligibilityClause = clauses.length === 1 ? clauses[0] : `(${clauses.join(' OR ')})`;
  const jql = `${eligibilityClause} AND created >= -${days}d ORDER BY created DESC`;

  if (!isBoundedJql(jql)) {
    throw new Error(`Constructed JQL failed bounded check: ${jql}`);
  }
  return jql;
}

import {
  classifyCorrectiveActionStatus,
  type CorrectiveActionStatus,
} from './corrective-actions';
import { classifyIncidentEligibility, DEFAULT_ELIGIBILITY_CONFIG } from './incident-eligibility';
import {
  DEFAULT_MATCHING_CONFIG,
  findSimilarIncidents,
  GOLDEN_DATASET_FIXTURES,
  runAdversarialHoldoutEvaluation,
  runIncidentIntelligenceEvaluation,
  toRuntimeIncident,
  type Incident,
} from './incident-intelligence';
import type {
  JiraCandidateSearchResult,
  JiraReadDataSource,
  LiveMatchedHistoricalIncident,
  RawJiraIssue,
} from './live-incident-service';
import {
  ROVO_AGENT_CAPABILITIES,
  type WorkspaceIncidentRecord,
  type WorkspaceRemediationRecord,
  type WorkspaceSnapshot,
} from './workspace-types';

export const DEMO_REFERENCE_NOW_ISO = '2026-12-04T00:00:00.000Z';

interface DemoCorrectiveActionSeed {
  issueKey: string;
  summary: string;
  linkedHistoricalIncidentKey: string;
  relationshipType: string;
  statusName: string;
  statusCategoryName: string;
  statusCategoryKey: string;
  assignee: string | null;
  created: string;
  dueDate: string | null;
}

/**
 * Exactly 4 unfinished + 3 completed synthetic corrective actions (7 total)
 * explicitly linked to historical incidents FIXTURE-01 .. FIXTURE-06.
 * Never written to Jira.
 */
export const DEMO_CORRECTIVE_ACTION_SEEDS: readonly DemoCorrectiveActionSeed[] = [
  // 4 Unfinished corrective actions (including 1 unassigned and 1 aged/overdue)
  {
    issueKey: 'DEMO-ACT-01',
    summary: '[DEMO] Enforce Postgres idle_in_transaction_session_timeout on checkout pool',
    linkedHistoricalIncidentKey: 'FIXTURE-01',
    relationshipType: 'is blocked by',
    statusName: 'Open',
    statusCategoryName: 'To Do',
    statusCategoryKey: 'new',
    assignee: null,
    created: '2026-09-14T09:00:00.000Z',
    dueDate: '2026-10-01',
  },
  {
    issueKey: 'DEMO-ACT-02',
    summary: '[DEMO] Honor Cache-Control max-age in TokenVerifier JWKS fetcher',
    linkedHistoricalIncidentKey: 'FIXTURE-02',
    relationshipType: 'causes follow-up',
    statusName: 'In Progress',
    statusCategoryName: 'In Progress',
    statusCategoryKey: 'indeterminate',
    assignee: 'Maya Patel',
    created: '2026-09-20T11:30:00.000Z',
    dueDate: '2026-11-10',
  },
  {
    issueKey: 'DEMO-ACT-03',
    summary: '[DEMO] Add dead-letter poison-pill skip guardrail to push-dispatch consumer',
    linkedHistoricalIncidentKey: 'FIXTURE-04',
    relationshipType: 'relates to',
    statusName: 'Blocked',
    statusCategoryName: 'In Progress',
    statusCategoryKey: 'indeterminate',
    assignee: 'Devon Brooks',
    created: '2026-10-05T15:20:00.000Z',
    dueDate: '2026-10-25',
  },
  {
    issueKey: 'DEMO-ACT-04',
    summary: '[DEMO] Fail Helm deploy when SETTLEMENT_SIGNING_SECRET is missing',
    linkedHistoricalIncidentKey: 'FIXTURE-05',
    relationshipType: 'relates to',
    statusName: 'To Do',
    statusCategoryName: 'To Do',
    statusCategoryKey: 'new',
    assignee: 'Elena Alvarez',
    created: '2026-10-12T10:00:00.000Z',
    dueDate: null,
  },

  // 3 Completed corrective actions
  {
    issueKey: 'DEMO-ACT-05',
    summary: '[DEMO] Cap checkout-api Hikari maxLifetime below Postgres firewall idle drop',
    linkedHistoricalIncidentKey: 'FIXTURE-01',
    relationshipType: 'relates to',
    statusName: 'Done',
    statusCategoryName: 'Done',
    statusCategoryKey: 'done',
    assignee: 'Priya Nair',
    created: '2026-09-13T16:45:00.000Z',
    dueDate: '2026-09-25',
  },
  {
    issueKey: 'DEMO-ACT-06',
    summary: '[DEMO] Isolate storefront search facet keys in dedicated Redis cluster',
    linkedHistoricalIncidentKey: 'FIXTURE-03',
    relationshipType: 'relates to',
    statusName: 'Done',
    statusCategoryName: 'Done',
    statusCategoryKey: 'done',
    assignee: 'Kenji Sato',
    created: '2026-09-27T08:15:00.000Z',
    dueDate: '2026-10-15',
  },
  {
    issueKey: 'DEMO-ACT-07',
    summary: '[DEMO] Pin ndots:2 and external FQDN trailing dots on edge-proxy egress',
    linkedHistoricalIncidentKey: 'FIXTURE-06',
    relationshipType: 'relates to',
    statusName: 'Resolved',
    statusCategoryName: 'Done',
    statusCategoryKey: 'done',
    assignee: 'Hannah Cho',
    created: '2026-10-21T13:10:00.000Z',
    dueDate: '2026-11-05',
  },
];

function computeAgeDays(createdIso: string | null, nowMs: number): number | null {
  if (!createdIso) return null;
  const createdMs = Date.parse(createdIso);
  if (Number.isNaN(createdMs)) return null;
  return Math.max(0, Math.floor((nowMs - createdMs) / 86_400_000));
}

function buildDemoActionRecord(
  seed: DemoCorrectiveActionSeed,
  historicalIncident: Incident | undefined,
  laterRecurrenceKeys: string[],
  nowMs: number,
): WorkspaceRemediationRecord {
  const classification: CorrectiveActionStatus = classifyCorrectiveActionStatus(
    seed.statusName,
    seed.statusCategoryName,
    seed.statusCategoryKey,
  );
  const isUnfinished =
    classification === 'Open' ||
    classification === 'In progress' ||
    classification === 'Blocked';
  const dueMs = seed.dueDate ? Date.parse(seed.dueDate) : Number.NaN;
  const isOverdue = Boolean(
    isUnfinished && seed.dueDate && !Number.isNaN(dueMs) && dueMs < nowMs,
  );

  return {
    issueKey: seed.issueKey,
    issueUrl: null,
    summary: seed.summary,
    status: seed.statusName,
    statusCategory: seed.statusCategoryName,
    classification,
    classificationBasis: 'explicit-label',
    isUnfinished,
    isOverdue,
    assignee: seed.assignee,
    dueDate: seed.dueDate,
    created: seed.created,
    relationshipType: seed.relationshipType,
    linkedHistoricalIncidentKey: seed.linkedHistoricalIncidentKey,
    linkedHistoricalIncidentSummary: historicalIncident?.summary ?? seed.linkedHistoricalIncidentKey,
    ageDays: computeAgeDays(seed.created, nowMs),
    service: historicalIncident?.components[0] ?? 'unassigned-service',
    laterRecurrenceKeys,
    laterRecurrenceCount: laterRecurrenceKeys.length,
    isSyntheticDemo: true,
  };
}

/**
 * Generates the isolated, deterministic, resettable Demo Mode workspace snapshot.
 * Runs the real Phase 2 matching engine over the 25 synthetic golden fixtures
 * plus 7 synthetic linked corrective actions (4 unfinished, 3 completed).
 * Never queries or mixes live Jira records.
 */
export function buildDemoWorkspaceSnapshot(
  nowIso: string = DEMO_REFERENCE_NOW_ISO,
): WorkspaceSnapshot {
  const nowMs = Date.parse(nowIso);
  const runtimeIncidents = GOLDEN_DATASET_FIXTURES.map(toRuntimeIncident);
  const incidentByKey = new Map<string, Incident>(runtimeIncidents.map((inc) => [inc.key, inc]));

  const laterMatchesByHistKey = new Map<string, string[]>();
  const incidentMatchesMap = new Map<
    string,
    {
      evaluatedCount: number;
      matches: LiveMatchedHistoricalIncident[];
      noMatchReason: string | null;
      limitations: string[];
    }
  >();

  // Run deterministic matcher cleanly for every synthetic incident against earlier incidents
  for (const current of runtimeIncidents) {
    const curMs = current.created ? Date.parse(current.created) : Number.NaN;
    const earlierPool = runtimeIncidents.filter((other) => {
      if (other.key === current.key) return false;
      if (Number.isNaN(curMs) || !other.created) return true;
      const otherMs = Date.parse(other.created);
      return Number.isNaN(otherMs) || otherMs <= curMs;
    });

    const matchResponse = findSimilarIncidents(current, earlierPool, DEFAULT_MATCHING_CONFIG);
    const qualifying = matchResponse.matches.filter(
      (m): m is typeof m & { tier: 'Strong' | 'Possible' } =>
        m.tier === 'Strong' || m.tier === 'Possible',
    );

    const mappedMatches: LiveMatchedHistoricalIncident[] = qualifying.map((m) => {
      const hist = incidentByKey.get(m.historicalIncidentKey);
      const list = laterMatchesByHistKey.get(m.historicalIncidentKey) ?? [];
      if (!list.includes(current.key)) {
        list.push(current.key);
        laterMatchesByHistKey.set(m.historicalIncidentKey, list);
      }

      const linkedSeeds = DEMO_CORRECTIVE_ACTION_SEEDS.filter(
        (s) => s.linkedHistoricalIncidentKey === m.historicalIncidentKey,
      );
      const actions = linkedSeeds.map((seed) => {
        const rec = buildDemoActionRecord(seed, hist, [], nowMs);
        return {
          ...rec,
          issueUrl: `#demo-action-${rec.issueKey}`,
        };
      });

      return {
        historicalIssueKey: m.historicalIncidentKey,
        historicalIssueUrl: `#demo-incident-${m.historicalIncidentKey}`,
        summary: hist?.summary ?? m.historicalIncidentKey,
        status: hist?.status ?? null,
        created: hist?.created ?? null,
        score: m.score,
        tier: m.tier,
        evidence: m.evidence,
        explanation: m.explanation,
        correctiveActions: actions,
        correctiveActionsMessage:
          actions.length === 0
            ? 'No linked corrective action found.'
            : `${actions.length} synthetic linked corrective action(s) found.`,
        inaccessibleLinkedKeys: [],
      };
    });

    incidentMatchesMap.set(current.key, {
      evaluatedCount: matchResponse.evaluatedCandidateCount,
      matches: mappedMatches,
      noMatchReason: matchResponse.noMatchReason,
      limitations:
        current.metadata && !current.metadata.isComplete
          ? [`Missing fields: ${current.metadata.missingFields.join(', ')}.`]
          : [],
    });
  }

  const workspaceIncidents: WorkspaceIncidentRecord[] = runtimeIncidents.map((inc) => {
    const matchData = incidentMatchesMap.get(inc.key)!;
    const eligibility = classifyIncidentEligibility(
      {
        key: inc.key,
        issueType: inc.issueType,
        labels: inc.labels,
        projectKey: inc.project?.key ?? null,
      },
      DEFAULT_ELIGIBILITY_CONFIG,
    );

    const analysisStatus =
      matchData.matches.length > 0
        ? 'matched'
        : matchData.evaluatedCount === 0
          ? 'no-historical-incidents'
          : 'no-match';

    return {
      key: inc.key,
      issueUrl: null,
      summary: inc.summary,
      description: inc.description,
      status: inc.status,
      issueType: inc.issueType,
      labels: inc.labels,
      components: inc.components,
      created: inc.created,
      projectKey: inc.project?.key ?? null,
      missingFields: inc.metadata?.missingFields ?? [],
      isSyntheticDemo: true,
      analysis: {
        assessment: {
          issueKey: inc.key,
          issueUrl: `#demo-incident-${inc.key}`,
          summary: inc.summary,
          issueType: inc.issueType,
          status: inc.status,
          eligibility,
          analysisStatus,
          algorithmVersion: DEFAULT_MATCHING_CONFIG.algorithmVersion,
          searchWindowLabel: 'Synthetic Golden Corpus (25 fixtures)',
          evaluatedCandidateCount: matchData.evaluatedCount,
          candidateLimitReached: false,
          nonCausationNote:
            'Deterministic similarity score reflects shared text and metadata evidence, not probability or proof of causation.',
        },
        matches: matchData.matches,
        noMatchExplanation:
          matchData.matches.length === 0
            ? matchData.noMatchReason ?? 'No historical match exceeded confidence thresholds.'
            : null,
        limitations: matchData.limitations,
      },
    };
  });

  // Sort newest incidents first so recent repeat pairs appear cleanly at top
  workspaceIncidents.sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''));

  const remediationActions: WorkspaceRemediationRecord[] = DEMO_CORRECTIVE_ACTION_SEEDS.map(
    (seed) => {
      const hist = incidentByKey.get(seed.linkedHistoricalIncidentKey);
      const laterKeys = (laterMatchesByHistKey.get(seed.linkedHistoricalIncidentKey) ?? []).sort();
      return buildDemoActionRecord(seed, hist, laterKeys, nowMs);
    },
  );

  // Sort remediation tracking: unfinished & highest recurrence evidence first
  remediationActions.sort(
    (a, b) =>
      Number(b.isUnfinished) - Number(a.isUnfinished) ||
      b.laterRecurrenceCount - a.laterRecurrenceCount ||
      (b.ageDays ?? -1) - (a.ageDays ?? -1) ||
      a.issueKey.localeCompare(b.issueKey),
  );

  const openCount = remediationActions.filter((a) => a.isUnfinished).length;
  const completedCount = remediationActions.filter((a) => !a.isUnfinished).length;
  const overdueCount = remediationActions.filter((a) => a.isOverdue).length;
  const matchedCount = workspaceIncidents.filter((i) => i.analysis.matches.length > 0).length;

  return {
    mode: 'demo',
    isDemoData: true,
    bannerNotice:
      'DEMO DATA — Isolated deterministic sandbox (25 synthetic incidents, 6 repeat pairs, 5 decoys, 4 unfinished & 3 completed corrective actions). Zero live Jira issues created or mixed.',
    generatedAtIso: nowIso,
    windowLabel: 'Synthetic Golden Corpus',
    retrievalLimit: 25,
    limitReached: false,
    dataScopeNote:
      'Viewing deterministic offline Demo Mode dataset (remedytrace-synthetic-golden-v1). Switch to Live Jira Mode to inspect real site data.',
    algorithmVersion: DEFAULT_MATCHING_CONFIG.algorithmVersion,
    sampleDataCount: 0,
    summary: {
      eligibleIncidentCount: workspaceIncidents.length,
      incidentsWithMatchesCount: matchedCount,
      openCorrectiveActionsCount: openCount,
      completedCorrectiveActionsCount: completedCount,
      overdueCorrectiveActionsCount: overdueCount,
    },
    incidents: workspaceIncidents,
    remediationActions,
    emptyStateReason: null,
    errorNotice: null,
    rovoCapabilities: ROVO_AGENT_CAPABILITIES,
    evaluation: runIncidentIntelligenceEvaluation(),
    holdoutEvaluation: runAdversarialHoldoutEvaluation(),
  };
}

/**
 * Isolated read-only JiraReadDataSource backed purely by synthetic Demo Mode records.
 * Used only when previewing Rovo actions in Demo Mode; never calls Jira.
 */
export function createDemoReadDataSource(): JiraReadDataSource {
  const runtimeIncidents = GOLDEN_DATASET_FIXTURES.map(toRuntimeIncident);

  const rawByKey = new Map<string, RawJiraIssue>();
  for (const inc of runtimeIncidents) {
    const linkedActions = DEMO_CORRECTIVE_ACTION_SEEDS.filter(
      (s) => s.linkedHistoricalIncidentKey === inc.key,
    );

    rawByKey.set(inc.key, {
      id: inc.key,
      key: inc.key,
      fields: {
        summary: inc.summary,
        description: inc.description,
        status: inc.status ? { name: inc.status } : null,
        issuetype: inc.issueType ? { name: inc.issueType } : null,
        labels: inc.labels,
        components: inc.components.map((name) => ({ name })),
        created: inc.created,
        project: inc.project ?? null,
        issuelinks: linkedActions.map((act) => ({
          type: { name: 'Remediation', inward: act.relationshipType, outward: 'remediates' },
          inwardIssue: { key: act.issueKey },
        })),
        subtasks: [],
      },
    });
  }

  for (const seed of DEMO_CORRECTIVE_ACTION_SEEDS) {
    rawByKey.set(seed.issueKey, {
      id: seed.issueKey,
      key: seed.issueKey,
      fields: {
        summary: seed.summary,
        status: {
          name: seed.statusName,
          statusCategory: { key: seed.statusCategoryKey, name: seed.statusCategoryName },
        },
        issuetype: { name: 'Task' },
        labels: ['corrective-action'],
        assignee: seed.assignee ? { displayName: seed.assignee } : null,
        duedate: seed.dueDate,
        created: seed.created,
        project: { key: 'DEMO', name: 'Synthetic Demo Actions' },
      },
    });
  }

  return {
    async getIssue(issueKey: string): Promise<RawJiraIssue> {
      const found = rawByKey.get(issueKey.trim().toUpperCase());
      if (!found) {
        throw new Error(`Synthetic demo issue "${issueKey}" not found.`);
      }
      return found;
    },
    async getIssueTypes() {
      return [
        { id: '1', name: 'Incident', subtask: false },
        { id: '2', name: 'Task', subtask: false },
      ];
    },
    async searchIssues(options): Promise<JiraCandidateSearchResult> {
      return {
        issues: runtimeIncidents.map((inc) => rawByKey.get(inc.key)!),
        pagesFetched: 1,
        limitReached: false,
        jql: options.jql,
      };
    },
    async fetchIssuesByKeys(keys) {
      const map = new Map<string, RawJiraIssue>();
      for (const k of keys) {
        const found = rawByKey.get(k);
        if (found) map.set(k, found);
      }
      return map;
    },
  };
}

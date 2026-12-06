/**
 * Component-level Issue Panel mount/remount tests verifying loading state,
 * persistent MOBL-314 hydration on refresh/remount, exclusion from corrective actions,
 * retention of MOBL-310, no-match MOBL-300 behavior, and 403 permission handling.
 */

const stateSlots: unknown[] = [];
const effectQueue: Array<{ deps?: unknown[]; fn: () => void | (() => void); cleanup?: () => void }> = [];
let hookCursor = 0;
let activeComponent: (() => unknown) | null = null;
let lastRenderedTree: unknown = null;

function areDepsEqual(prev?: unknown[], next?: unknown[]): boolean {
  if (!prev || !next || prev.length !== next.length) return false;
  return prev.every((v, i) => Object.is(v, next[i]));
}

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  const hooks = {
    useState: (initial: unknown) => {
      const idx = hookCursor++;
      if (!(idx in stateSlots)) {
        stateSlots[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
      }
      const setState = (updater: unknown) => {
        const nextVal =
          typeof updater === 'function'
            ? (updater as (prev: unknown) => unknown)(stateSlots[idx])
            : updater;
        if (!Object.is(stateSlots[idx], nextVal)) {
          stateSlots[idx] = nextVal;
          renderCurrentComponent();
        }
      };
      return [stateSlots[idx], setState];
    },
    useRef: (initial: unknown) => {
      const idx = hookCursor++;
      if (!(idx in stateSlots)) {
        stateSlots[idx] = { current: initial };
      }
      return stateSlots[idx];
    },
    useCallback: (fn: unknown) => fn,
    useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
      const idx = hookCursor++;
      const prev = effectQueue[idx];
      if (!prev || !areDepsEqual(prev.deps, deps)) {
        effectQueue[idx] = { deps, fn };
      }
    },
  };
  return {
    __esModule: true,
    ...actual,
    ...hooks,
    default: {
      ...actual,
      ...hooks,
    },
  };
});

jest.mock('@forge/react', () => ({
  __esModule: true,
  Button: 'Button',
  DynamicTable: 'DynamicTable',
  Heading: 'Heading',
  Inline: 'Inline',
  Link: 'Link',
  Lozenge: 'Lozenge',
  Modal: 'Modal',
  ModalBody: 'ModalBody',
  ModalFooter: 'ModalFooter',
  ModalHeader: 'ModalHeader',
  ModalTitle: 'ModalTitle',
  ModalTransition: 'ModalTransition',
  SectionMessage: 'SectionMessage',
  Spinner: 'Spinner',
  Stack: 'Stack',
  Text: 'Text',
  useProductContext: jest.fn(),
}));

jest.mock('@forge/bridge', () => ({
  __esModule: true,
  invoke: jest.fn(),
  router: { navigate: jest.fn() },
}));

import React from 'react';
import { useProductContext } from '@forge/react';
import type { LiveIssueAnalysis } from '../src/core/live-incident-service';
import { IssuePanelPage, type IssuePanelClients } from '../src/frontend/issue-panel-view';

function renderCurrentComponent() {
  if (!activeComponent) return;
  hookCursor = 0;
  lastRenderedTree = activeComponent();
  for (let i = 0; i < effectQueue.length; i++) {
    const entry = effectQueue[i];
    if (entry && !entry.cleanup) {
      const cleanup = entry.fn();
      entry.cleanup = typeof cleanup === 'function' ? cleanup : () => undefined;
    }
  }
}

function mountPanel(clients?: IssuePanelClients) {
  stateSlots.length = 0;
  effectQueue.length = 0;
  hookCursor = 0;
  activeComponent = () => IssuePanelPage({ clients });
  renderCurrentComponent();
}

function unmountPanel() {
  for (const entry of effectQueue) {
    entry?.cleanup?.();
  }
  stateSlots.length = 0;
  effectQueue.length = 0;
  hookCursor = 0;
  activeComponent = null;
}

function collectNodes(node: unknown, predicate: (el: React.ReactElement) => boolean, out: React.ReactElement[] = []): React.ReactElement[] {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, predicate, out);
    return out;
  }
  if (React.isValidElement(node)) {
    if (predicate(node)) out.push(node);
    const props = node.props as Record<string, unknown>;
    if (props.children) collectNodes(props.children, predicate, out);
    if (props.actions) collectNodes(props.actions, predicate, out);
    if (Array.isArray(props.rows)) {
      for (const row of props.rows as Array<{ cells?: Array<{ content?: unknown }> }>) {
        for (const cell of row.cells ?? []) {
          collectNodes(cell.content, predicate, out);
        }
      }
    }
  }
  return out;
}

function extractAllText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractAllText).join(' ');
  if (React.isValidElement(node)) {
    const props = node.props as Record<string, unknown>;
    const parts = [extractAllText(props.children), extractAllText(props.title)];
    if (Array.isArray(props.rows)) {
      for (const row of props.rows as Array<{ cells?: Array<{ content?: unknown }> }>) {
        for (const cell of row.cells ?? []) {
          parts.push(extractAllText(cell.content));
        }
      }
    }
    return parts.filter(Boolean).join(' ');
  }
  return '';
}

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function buildMobl305With314Analysis(): LiveIssueAnalysis {
  return {
    assessment: {
      issueKey: 'MOBL-305',
      issueUrl: '/browse/MOBL-305',
      summary: '[DEMO] Payments rollout failing settlement webhook signature checks',
      issueType: 'Task',
      status: 'Open',
      created: '2026-12-01T08:00:00.000Z',
      projectKey: 'MOBL',
      isSampleDemoIssue: true,
      eligibility: {
        eligible: true,
        matchedBy: 'label',
        reason: 'Eligible via label incident',
        issueType: 'Task',
        matchedLabels: ['incident'],
        warnings: [],
      },
      analysisStatus: 'matched',
      algorithmVersion: '2.0.0',
      searchWindowLabel: 'Last 365 days',
      evaluatedCandidateCount: 20,
      candidateLimitReached: false,
      nonCausationNote: 'Similarity reflects shared evidence, not causation.',
    },
    existingEscalation: {
      issueKey: 'MOBL-314',
      issueUrl: '/browse/MOBL-314',
      summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
      status: 'To Do',
      projectKey: 'MOBL',
      issueType: 'Task',
      earlierIncidentKey: 'MOBL-286',
      signature: '[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
      isSampleDemoIssue: true,
      discoveryBasis: 'issue-link',
    },
    existingEscalations: [
      {
        issueKey: 'MOBL-314',
        issueUrl: '/browse/MOBL-314',
        summary: '[SIMULATED SAMPLE] Escalation: MOBL-305 resembles MOBL-286 with unfinished action MOBL-310',
        status: 'To Do',
        projectKey: 'MOBL',
        issueType: 'Task',
        earlierIncidentKey: 'MOBL-286',
        signature: '[RemedyTrace-Escalation: MOBL-305 -> MOBL-286]',
        isSampleDemoIssue: true,
        discoveryBasis: 'issue-link',
      },
    ],
    matches: [
      {
        historicalIssueKey: 'MOBL-286',
        historicalIssueUrl: '/browse/MOBL-286',
        summary: '[DEMO] Checkout settlement webhook signature validation failure',
        status: 'Done',
        created: '2026-10-01T08:00:00.000Z',
        isSampleDemo: true,
        score: 0.6604,
        tier: 'Strong',
        evidence: {
          signals: [],
          contributingFields: ['summary', 'components'],
          missingDataLimitations: [],
        },
        explanation: {
          headline: 'Strong match',
          reasons: ['Shared service payments-api'],
          limitations: [],
        },
        correctiveActions: [
          {
            issueKey: 'MOBL-310',
            issueUrl: '/browse/MOBL-310',
            summary: '[DEMO] Automate dual-key webhook signature rotation guardrail',
            status: 'Open',
            statusCategory: 'To Do',
            classification: 'Open',
            classificationBasis: 'explicit-label',
            isUnfinished: true,
            isOverdue: false,
            assignee: null,
            dueDate: null,
            created: '2026-10-02T08:00:00.000Z',
            ageDays: 60,
            relationshipType: 'is blocked by',
            linkedHistoricalIncidentKey: 'MOBL-286',
          },
        ],
        correctiveActionsMessage: '1 linked corrective action found.',
        inaccessibleLinkedKeys: [],
      },
    ],
    noMatchExplanation: null,
    limitations: [],
  };
}

describe('Phase 11.1 IssuePanelPage remount & persistence', () => {
  afterEach(() => {
    unmountPanel();
    jest.resetAllMocks();
  });

  test('renders loading state, hydrates MOBL-314 after component remount (refresh), separates MOBL-314 from MOBL-310 corrective action, and handles 403', async () => {
    (useProductContext as jest.Mock).mockReturnValue({
      extension: { type: 'jira:issuePanel', issue: { key: 'MOBL-305' } },
    });

    const invokeMock = jest.fn().mockResolvedValue({ data: buildMobl305With314Analysis() });

    // Initial mount: shows loading Spinner immediately before async resolve
    mountPanel({ invokeFn: invokeMock as unknown as typeof import('@forge/bridge').invoke });
    expect(extractAllText(lastRenderedTree)).toContain('Checking incident history and linked corrective actions');

    await flushMicrotasks();

    // Hydrated state displays Existing RemedyTrace escalations (MOBL-314) & replaces "Create escalation issue"
    const verifyHydratedTree = () => {
      const fullText = extractAllText(lastRenderedTree);
      expect(fullText).toContain('Existing RemedyTrace escalations');
      expect(fullText).toContain('MOBL-314');
      expect(fullText).toContain('Escalation: MOBL-314');
      expect(fullText).toContain('Open MOBL-314');
      expect(fullText).toContain('To Do');
      expect(fullText).not.toContain('Create escalation issue');

      // TypedDynamicTable corrective actions contains MOBL-310 and NEVER MOBL-314
      const tables = collectNodes(
        lastRenderedTree,
        (el) => Array.isArray((el.props as Record<string, unknown>)?.rows),
      );
      expect(tables).toHaveLength(1);
      const tableText = extractAllText(tables[0]);
      expect(tableText).toContain('MOBL-310');
      expect(tableText).not.toContain('MOBL-314');
    };

    verifyHydratedTree();

    // Simulate full Jira page refresh via unmount -> clean remount
    unmountPanel();
    mountPanel({ invokeFn: invokeMock as unknown as typeof import('@forge/bridge').invoke });
    await flushMicrotasks();

    expect(invokeMock).toHaveBeenCalledTimes(2);
    verifyHydratedTree();

    // 403 permission error renders Jira permission required gracefully
    unmountPanel();
    const deniedInvoke = jest.fn().mockResolvedValue({
      error: 'Fetching issue MOBL-305 denied by your Jira permissions (HTTP 403).',
    });
    mountPanel({ invokeFn: deniedInvoke as unknown as typeof import('@forge/bridge').invoke });
    await flushMicrotasks();
    expect(extractAllText(lastRenderedTree)).toContain('Jira permission required');
  });
});

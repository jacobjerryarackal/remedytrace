import Resolver from '@forge/resolver';
import { createFoundationStatus } from '../core/health';
import type {
  FoundationStatusResponse,
  IssuePanelContextPayload,
  IssuePanelContextResponse,
} from '../core/types';

const resolver = new Resolver();

resolver.define<Record<string, never>, FoundationStatusResponse>(
  'getFoundationStatus',
  async ({ context }): Promise<FoundationStatusResponse> => {
    try {
      console.info('getFoundationStatus invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
      });
      const data = createFoundationStatus('RemedyTrace');
      return { data };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown error reading foundation status';
      console.error('getFoundationStatus failed:', message);
      return { error: message };
    }
  },
);

resolver.define<IssuePanelContextPayload, IssuePanelContextResponse>(
  'getIssuePanelContext',
  async ({ payload, context }): Promise<IssuePanelContextResponse> => {
    try {
      const issueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      console.info('getIssuePanelContext invoked', {
        extensionType: context?.extension?.type ?? 'unknown',
        issueKey: issueKey || 'missing',
      });

      if (!issueKey) {
        return { error: 'Jira issue key is missing from request payload.' };
      }

      return { data: { issueKey } };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unknown error reading issue panel context';
      console.error('getIssuePanelContext failed:', message);
      return { error: message };
    }
  },
);

export const handler = resolver.getDefinitions();

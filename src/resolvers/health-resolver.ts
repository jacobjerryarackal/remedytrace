import Resolver from '@forge/resolver';
import { createFoundationStatus } from '../core/health';
import type { FoundationStatusResponse } from '../core/types';

const resolver = new Resolver();

resolver.define<Record<string, never>, FoundationStatusResponse>(
  'getFoundationStatus',
  async (): Promise<FoundationStatusResponse> => {
    try {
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

export const handler = resolver.getDefinitions();

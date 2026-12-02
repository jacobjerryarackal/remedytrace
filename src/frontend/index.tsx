import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { FoundationStatus, FoundationStatusResponse } from '../core/types';

const App = (): React.ReactElement => {
  const context = useProductContext();
  const [status, setStatus] = useState<FoundationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;

    invoke<Record<string, never>, FoundationStatusResponse>('getFoundationStatus', {})
      .then((raw) => {
        if (!active) return;
        const response = raw && typeof raw === 'object' && 'body' in raw ? raw.body : raw;
        if (response.error) {
          setError(response.error);
          return;
        }
        setStatus(response.data ?? null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to reach resolver');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const moduleKey = context?.moduleKey ?? 'remedytrace-global-page';

  return (
    <Stack space="space.200">
      <Heading as="h2" size="large">
        RemedyTrace
      </Heading>
      <Text>Phase 1 foundation shell on Jira Global Page.</Text>

      {loading && (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" label="Loading foundation status" />
          <Text>Checking Forge resolver connectivity</Text>
        </Inline>
      )}

      {!loading && error && (
        <SectionMessage appearance="error" title="Foundation check failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {!loading && !error && status && (
        <SectionMessage appearance="information" title="Foundation active">
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Text>Status:</Text>
              <Lozenge appearance="success">{status.status}</Lozenge>
            </Inline>
            <Text>{`Module: ${moduleKey}`}</Text>
            <Text>{`Surface: ${status.dashboardSurface} (${status.uiTechnology})`}</Text>
            <Text>{`Runtime: ${status.runtime}`}</Text>
          </Stack>
        </SectionMessage>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

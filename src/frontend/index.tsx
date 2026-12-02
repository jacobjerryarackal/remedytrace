import React from 'react';
import ForgeReconciler from '@forge/react';
import { FoundationErrorBoundary, FoundationPage } from './foundation-page';

ForgeReconciler.render(
  <React.StrictMode>
    <FoundationErrorBoundary>
      <FoundationPage />
    </FoundationErrorBoundary>
  </React.StrictMode>,
);

export interface BridgeEnvironment {
  inForgeIframe: boolean;
  siteUrl: string | null;
  moduleKey: string | null;
}

export interface ForgeHistoryAdapter {
  action: 'POP' | 'PUSH' | 'REPLACE';
  location: { pathname: string; search: string; hash: string };
  listen: (
    cb: (location: { pathname: string; search: string; hash: string }, action: string) => void,
  ) => Promise<() => void> | (() => void);
  createHref: (to: unknown) => string;
  push: (to: unknown, state?: unknown) => void;
  replace: (to: unknown, state?: unknown) => void;
  go: (delta: number) => void;
}

export function isRunningInsideForgeIframe(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function enableForgeThemeSafe(): Promise<() => void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  const params = new URLSearchParams(window.location.search);
  const queryTheme = params.get('theme');
  if (queryTheme === 'dark' || queryTheme === 'light') {
    document.documentElement.dataset.colorMode = queryTheme;
    return () => undefined;
  }

  if (isRunningInsideForgeIframe()) {
    try {
      const { view } = await import('@forge/bridge');
      if (view?.theme?.enable) {
        await view.theme.enable();
      }
      return () => undefined;
    } catch {
      // Fall through to system preference detection
    }
  }

  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const applyMedia = () => {
    document.documentElement.dataset.colorMode = media?.matches ? 'dark' : 'light';
  };
  applyMedia();
  media?.addEventListener?.('change', applyMedia);
  return () => {
    media?.removeEventListener?.('change', applyMedia);
  };
}

export async function createForgeHistorySafe(): Promise<ForgeHistoryAdapter | null> {
  if (!isRunningInsideForgeIframe()) {
    return null;
  }
  try {
    const { view } = await import('@forge/bridge');
    const history = await view.createHistory();
    return history as unknown as ForgeHistoryAdapter;
  } catch {
    return null;
  }
}

export async function openJiraUrlSafe(url: string): Promise<void> {
  if (isRunningInsideForgeIframe()) {
    try {
      const { router } = await import('@forge/bridge');
      await router.open(url);
      return;
    } catch {
      // Fallback to window.open below
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function readForgeContextSafe(timeoutMs = 1500): Promise<BridgeEnvironment> {
  if (!isRunningInsideForgeIframe()) {
    return { inForgeIframe: false, siteUrl: null, moduleKey: null };
  }

  try {
    const { view } = await import('@forge/bridge');
    const context = await Promise.race([
      view.getContext(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);

    if (!context || typeof context !== 'object') {
      return { inForgeIframe: true, siteUrl: null, moduleKey: null };
    }

    const record = context as { siteUrl?: unknown; moduleKey?: unknown };
    return {
      inForgeIframe: true,
      siteUrl: typeof record.siteUrl === 'string' ? record.siteUrl : null,
      moduleKey: typeof record.moduleKey === 'string' ? record.moduleKey : null,
    };
  } catch {
    return { inForgeIframe: false, siteUrl: null, moduleKey: null };
  }
}

export async function invokeResolverSafe<TPayload extends Record<string, unknown>, TResponse>(
  functionKey: string,
  payload: TPayload,
): Promise<TResponse> {
  const { invoke } = await import('@forge/bridge');
  const raw = await invoke<TPayload, TResponse>(functionKey, payload);
  if (raw && typeof raw === 'object' && 'body' in raw) {
    const body = (raw as { body?: unknown }).body;
    if (body && typeof body === 'object') {
      return body as TResponse;
    }
  }
  return raw as TResponse;
}

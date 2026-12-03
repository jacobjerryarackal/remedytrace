export function unwrapInvokeResponse<T>(raw: unknown): T | { error: string } {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Resolver returned an empty or non-object response.' };
  }
  if ('body' in raw) {
    const body = (raw as { body?: unknown }).body;
    if (body && typeof body === 'object') {
      return body as T;
    }
  }
  return raw as T;
}

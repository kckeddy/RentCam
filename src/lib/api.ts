let fetchInterceptorInstalled = false;

export function getConfiguredApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function resolveApiUrl(pathOrUrl: string): string {
  const baseUrl = getConfiguredApiBaseUrl();
  if (!baseUrl) return pathOrUrl;
  if (pathOrUrl.startsWith('/api/')) {
    return `${baseUrl}${pathOrUrl}`;
  }
  return pathOrUrl;
}

export function installConfiguredApiFetch(): void {
  if (fetchInterceptorInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }

  const baseUrl = getConfiguredApiBaseUrl();
  if (!baseUrl) {
    fetchInterceptorInstalled = true;
    return;
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input === 'string') {
      if (input.startsWith('/api/')) {
        return originalFetch(`${baseUrl}${input}`, init);
      }
      return originalFetch(input, init);
    }

    if (input instanceof URL) {
      if (input.origin === window.location.origin && input.pathname.startsWith('/api/')) {
        return originalFetch(`${baseUrl}${input.pathname}${input.search}`, init);
      }
      return originalFetch(input, init);
    }

    if (typeof Request !== 'undefined' && input instanceof Request) {
      try {
        const parsed = new URL(input.url);
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')) {
          const rewritten = new Request(`${baseUrl}${parsed.pathname}${parsed.search}`, input);
          return originalFetch(rewritten, init);
        }
      } catch {
        // Fallback to default fetch
      }
    }

    return originalFetch(input, init);
  };

  fetchInterceptorInstalled = true;
}

export type PortalTarget = 'dual' | 'public' | 'admin' | 'api';
export type ServeSurface = 'public' | 'admin' | 'api' | 'not_found';

export const DEFAULT_ADMIN_HOSTNAMES = [
  'admin.rentcam.com',
  'admin.localhost',
] as const;

const ADMIN_PATH_PREFIXES = ['/admin', '/src/admin'] as const;
const PUBLIC_ONLY_SPA_PREFIXES = [
  '/explore',
  '/guesthouses',
  '/reservations',
  '/buyer',
  '/owner',
  '/saved',
  '/verification',
  '/messages',
  '/notifications',
  '/support',
  '/info',
  '/index.html',
  '/src/app.tsx',
  '/src/main.tsx',
] as const;

export function parseCsvList(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function resolvePortalTargetFromEnv(raw?: string | null): PortalTarget {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'public') return 'public';
  if (normalized === 'admin') return 'admin';
  if (normalized === 'api') return 'api';
  return 'dual';
}

function stripPort(hostHeader?: string | null): string {
  if (!hostHeader) return '';
  const first = hostHeader.split(',')[0].trim().toLowerCase();
  if (first.startsWith('[')) {
    const end = first.indexOf(']');
    return end >= 0 ? first.slice(0, end + 1) : first;
  }
  return first.split(':')[0];
}

export function isAdminHostname(hostHeader?: string | null, adminHostnames: readonly string[] = []): boolean {
  const hostname = stripPort(hostHeader);
  if (!hostname) return false;
  const allowSet = new Set(
    (adminHostnames.length > 0 ? adminHostnames : DEFAULT_ADMIN_HOSTNAMES).map((h) => h.trim().toLowerCase()),
  );
  return allowSet.has(hostname);
}

export function isAdminSurfacePath(pathname: string): boolean {
  const cleanPath = (pathname.split('?')[0] || '/').toLowerCase();
  if (cleanPath === '/admin.html') return true;
  return ADMIN_PATH_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  );
}

export function isPublicOnlyRoutePath(pathname: string): boolean {
  const cleanPath = (pathname.split('?')[0] || '/').toLowerCase();
  return PUBLIC_ONLY_SPA_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
  );
}

export function resolveServeSurface(input: {
  appTarget: PortalTarget;
  hostHeader?: string | null;
  pathname: string;
  adminHostnames?: readonly string[];
}): ServeSurface {
  const { appTarget, hostHeader, pathname, adminHostnames = [] } = input;
  const cleanPath = (pathname.split('?')[0] || '/').toLowerCase();

  if (appTarget === 'api') {
    if (cleanPath === '/api' || cleanPath.startsWith('/api/')) {
      return 'api';
    }
    return 'not_found';
  }

  if (appTarget === 'public') {
    if (isAdminSurfacePath(cleanPath)) {
      return 'not_found';
    }
    return 'public';
  }

  if (appTarget === 'admin') {
    if (isPublicOnlyRoutePath(cleanPath)) {
      return 'not_found';
    }
    return 'admin';
  }

  if (isAdminSurfacePath(cleanPath) || isAdminHostname(hostHeader, adminHostnames)) {
    return 'admin';
  }

  return 'public';
}

function normalizeHttpOrigin(candidate: string): string | null {
  try {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === 'null' || trimmed === '*') return null;
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export function isAllowedCorsOrigin(
  originHeader: string,
  configuredOrigins: readonly string[],
  reqHost?: string | null,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  const normalizedOrigin = normalizeHttpOrigin(originHeader);
  if (!normalizedOrigin) return false;

  const parsedOrigin = new URL(normalizedOrigin);

  // Explicit allowlist check (exact scheme + host match, never wildcard)
  for (const entry of configuredOrigins) {
    const normalizedConfigured = normalizeHttpOrigin(entry);
    if (normalizedConfigured && normalizedConfigured === normalizedOrigin) {
      return true;
    }
  }

  // Allow same-host origin (e.g., behind single reverse proxy or dev host)
  if (reqHost) {
    const firstHost = reqHost.split(',')[0].trim().toLowerCase();
    if (firstHost && parsedOrigin.host.toLowerCase() === firstHost) {
      return true;
    }
  }

  // Allow local loopback origins strictly outside production
  if (nodeEnv !== 'production') {
    const hostname = parsedOrigin.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === 'admin.localhost') {
      return true;
    }
  }

  return false;
}

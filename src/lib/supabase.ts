import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { resolveApiUrl } from './api';

const buildTimeUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const buildTimeAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

function createBrowserSupabaseClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

export let isWebSupabaseConfigured = Boolean(buildTimeUrl && buildTimeAnonKey);
export let webSupabase: SupabaseClient | null = isWebSupabaseConfigured
  ? createBrowserSupabaseClient(buildTimeUrl, buildTimeAnonKey)
  : null;

let hydrationAttempted = isWebSupabaseConfigured;
let inflightHydration: Promise<SupabaseClient | null> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function getWebSupabaseClient(): SupabaseClient | null {
  return webSupabase;
}

export function getIsWebSupabaseConfigured(): boolean {
  return isWebSupabaseConfigured;
}

export function hasCheckedWebSupabaseConfig(): boolean {
  return hydrationAttempted;
}

export function subscribeWebSupabaseChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Resolves the browser Supabase client synchronously if build-time VITE_SUPABASE_*
 * variables were embedded, or hydrates safely from GET /api/auth/public-config
 * when configured only on the shared backend at runtime.
 */
export async function ensureWebSupabaseClient(): Promise<SupabaseClient | null> {
  if (webSupabase) {
    hydrationAttempted = true;
    return webSupabase;
  }

  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    hydrationAttempted = true;
    return null;
  }

  if (inflightHydration) {
    return inflightHydration;
  }

  inflightHydration = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/auth/public-config'), {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = (await res.json()) as {
          configured?: boolean;
          supabaseUrl?: string;
          supabaseAnonKey?: string;
        };
        const url = typeof json.supabaseUrl === 'string' ? json.supabaseUrl.trim() : '';
        const anonKey =
          typeof json.supabaseAnonKey === 'string' ? json.supabaseAnonKey.trim() : '';
        if (json.configured && /^https?:\/\//i.test(url) && anonKey) {
          webSupabase = createBrowserSupabaseClient(url, anonKey);
          isWebSupabaseConfigured = true;
        }
      }
    } catch {
      // Non-fatal: caller handles null client cleanly with a user-visible message
    } finally {
      hydrationAttempted = true;
      inflightHydration = null;
      notifyListeners();
    }
    return webSupabase;
  })();

  return inflightHydration;
}

export function useWebSupabaseState(): {
  client: SupabaseClient | null;
  configured: boolean;
  checking: boolean;
} {
  const [state, setState] = useState(() => ({
    client: webSupabase,
    configured: isWebSupabaseConfigured,
    checking: !hydrationAttempted,
  }));

  useEffect(() => {
    const sync = () => {
      setState({
        client: webSupabase,
        configured: isWebSupabaseConfigured,
        checking: !hydrationAttempted,
      });
    };

    const unsubscribe = subscribeWebSupabaseChange(sync);
    if (!hydrationAttempted) {
      void ensureWebSupabaseClient();
    } else {
      sync();
    }

    return unsubscribe;
  }, []);

  return state;
}

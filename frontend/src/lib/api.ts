import type {
  AuthUser,
  DashboardSummary,
  DeviceSensorsResponse,
  LiveDeviceSnapshot,
  TechTreeResponse,
  TopologyTreeResponse,
  WispSite,
} from './types';

const TOKEN_KEY = 'wisp_auth_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`/api/wisp${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (res.status === 401) {
    setStoredToken(null);
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || `Request failed (${res.status})`);
  }

  return res.json() as Promise<T>;
}

export const wispApi = {
  login: async (username: string, password: string) => {
    const data = await apiFetch<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, device_name: 'wisp-web-pwa' }),
    });
    setStoredToken(data.token);
    return data;
  },
  me: () => apiFetch<{ user: AuthUser }>('/auth/me'),
  logout: async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      setStoredToken(null);
    }
  },
  dashboardSummary: () => apiFetch<DashboardSummary>('/dashboard/summary'),
  techTree: (params?: { search?: string; status?: 'online' | 'offline' | '' }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<TechTreeResponse>(`/tech/tree${suffix}`);
  },
  topologyTree: (search?: string) => {
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return apiFetch<TopologyTreeResponse>(`/topology/tree${qs}`);
  },
  deviceSensors: (deviceId: number) =>
    apiFetch<DeviceSensorsResponse>(`/topology/devices/${deviceId}/sensors`),
  updateDeviceMeta: (
    deviceId: number,
    payload: {
      site_id?: number | null;
      parent_device_id?: number | null;
      device_role?: string;
      critical_tier?: boolean;
    },
  ) =>
    apiFetch(`/topology/devices/${deviceId}/meta`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  sites: () => apiFetch<{ sites: WispSite[] }>('/topology/sites'),
  liveSnapshot: () =>
    apiFetch<{ devices: Record<string, LiveDeviceSnapshot>; generated_at: string }>(
      '/live/snapshot',
    ),
};

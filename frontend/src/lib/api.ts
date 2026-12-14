import type {
  AlertIncident,
  AlertRule,
  AnalyticsOverviewResponse,
  AuditLogEntry,
  AuthUser,
  AutoDiagnoseResponse,
  DashboardSummary,
  DeviceSensorsResponse,
  LiveDeviceSnapshot,
  ManagedDevice,
  ManagedUser,
  MapTopologyResponse,
  SupportInstallation,
  SupportTicket,
  TechTreeResponse,
  TopologyTreeResponse,
  VendorTelemetryResponse,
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
      vendor_api_type?: string;
      vendor_api_config?: Record<string, unknown>;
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
  vendorTelemetry: (deviceId: number, refresh = false) =>
    apiFetch<VendorTelemetryResponse>(
      `/devices/${deviceId}/vendor/telemetry${refresh ? '?refresh=1' : ''}`,
    ),
  runDiagnostic: (
    deviceId: number,
    payload: {
      tool: 'ping' | 'traceroute' | 'pppoe_lookup';
      target?: string;
      count?: number;
      username?: string;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`/devices/${deviceId}/diagnose`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  executeAction: (
    deviceId: number,
    payload: {
      action: 'reboot' | 'bounce_poe' | 'toggle_interface';
      confirm: boolean;
      interface?: string;
      disabled?: boolean;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`/devices/${deviceId}/action`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  mapTopology: () => apiFetch<MapTopologyResponse>('/map/topology'),
  createMapLink: (payload: {
    source_device_id: number;
    target_device_id: number;
    link_type: 'backhaul' | 'fiber' | 'sector_cpe' | 'switch_uplink';
    capacity_mbps?: number | null;
    distance_km?: number | null;
  }) =>
    apiFetch('/map/links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteMapLink: (id: number) =>
    apiFetch(`/map/links/${id}`, {
      method: 'DELETE',
    }),

  // Phase 4: Support, RADIUS Auto-Diagnose, Analytics & Alerting
  tickets: (params?: { stage?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.stage) qs.set('stage', params.stage);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ tickets: SupportTicket[]; stages: string[] }>(`/support/tickets${suffix}`);
  },
  createTicket: (payload: Record<string, unknown>) =>
    apiFetch<{ ticket: SupportTicket }>('/support/tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTicket: (id: number, payload: Record<string, unknown>) =>
    apiFetch<{ ticket: SupportTicket }>(`/support/tickets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  ackWork: (itemCode: string, eventType: 'received' | 'started' | 'completed') =>
    apiFetch(`/support/work/${encodeURIComponent(itemCode)}/ack`, {
      method: 'POST',
      body: JSON.stringify({ event_type: eventType }),
    }),
  installations: () =>
    apiFetch<{ installations: SupportInstallation[] }>('/support/installations'),
  createInstallation: (payload: Record<string, unknown>) =>
    apiFetch<{ installation: SupportInstallation }>('/support/installations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  autoDiagnose: (payload: { device_id?: number; subscriber_username?: string }) =>
    apiFetch<AutoDiagnoseResponse>('/diagnose/auto', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  analyticsOverview: () => apiFetch<AnalyticsOverviewResponse>('/analytics/overview'),
  alertRules: () => apiFetch<{ rules: AlertRule[] }>('/alerts/rules'),
  createAlertRule: (payload: Record<string, unknown>) =>
    apiFetch<{ rule: AlertRule }>('/alerts/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAlertRule: (id: number, payload: Record<string, unknown>) =>
    apiFetch<{ rule: AlertRule }>(`/alerts/rules/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteAlertRule: (id: number) =>
    apiFetch(`/alerts/rules/${id}`, { method: 'DELETE' }),
  alertIncidents: () => apiFetch<{ incidents: AlertIncident[] }>('/alerts/incidents'),
  ackAlertIncident: (id: number, state: 'resolved' | 'suppressed' | 'confirmed' = 'resolved') =>
    apiFetch<{ incident: AlertIncident }>(`/alerts/incidents/${id}/ack`, {
      method: 'POST',
      body: JSON.stringify({ state }),
    }),
  evaluateAlerts: () => apiFetch('/alerts/evaluate', { method: 'POST' }),

  // Full Device, Site, User & Audit Control Center
  managedDevices: () => apiFetch<{ devices: ManagedDevice[] }>('/devices'),
  createDevice: (payload: Record<string, unknown>) =>
    apiFetch<{ device: unknown; probe: { reachable: boolean; rtt_ms: number | null; loss_pct: number } }>('/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDevice: (deviceId: number, payload: Record<string, unknown>) =>
    apiFetch(`/devices/${deviceId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteDevice: (deviceId: number) =>
    apiFetch(`/devices/${deviceId}`, { method: 'DELETE' }),
  pollDeviceNow: (deviceId: number) =>
    apiFetch<{ probe: { reachable: boolean; rtt_ms: number | null; loss_pct: number } }>(
      `/devices/${deviceId}/poll-now`,
      { method: 'POST' },
    ),
  testDeviceProbe: (host: string) =>
    apiFetch<{ host: string; reachable: boolean; rtt_ms: number | null; loss_pct: number; open_ports: number[] }>(
      '/devices/test-probe',
      { method: 'POST', body: JSON.stringify({ host }) },
    ),
  createSite: (payload: Record<string, unknown>) =>
    apiFetch<{ site: WispSite }>('/topology/sites', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSite: (id: number, payload: Record<string, unknown>) =>
    apiFetch<{ site: WispSite }>(`/topology/sites/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteSite: (id: number) =>
    apiFetch(`/topology/sites/${id}`, { method: 'DELETE' }),
  users: () => apiFetch<{ users: ManagedUser[]; available_roles: string[] }>('/users'),
  createUser: (payload: Record<string, unknown>) =>
    apiFetch<{ user: ManagedUser }>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (userId: number, payload: Record<string, unknown>) =>
    apiFetch<{ user: ManagedUser }>(`/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteUser: (userId: number) =>
    apiFetch(`/users/${userId}`, { method: 'DELETE' }),
  auditLogs: () => apiFetch<{ logs: AuditLogEntry[] }>('/audit-logs'),
};

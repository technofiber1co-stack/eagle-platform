export type WispRole = 'wisp-admin' | 'wisp-noc' | 'wisp-support' | 'wisp-field-tech';

export interface AuthUser {
  id: number;
  username: string;
  realname: string;
  email: string;
  roles: string[];
  primary_role: WispRole;
  permissions: string[];
}

export interface OutageItem {
  device_id: number;
  name: string;
  hostname: string;
  os: string | null;
  site_name: string;
  device_role: string;
  critical_tier: boolean;
  status: 'offline';
  last_seen_at: string | null;
}

export interface DashboardSummary {
  stats: {
    total_devices: number;
    up_devices: number;
    down_devices: number;
    disabled_devices: number;
    critical_down: number;
    health_percent: number;
  };
  active_outages: OutageItem[];
  generated_at: string;
}

export interface TechDevice {
  device_id: number;
  parent_device_id: number | null;
  name: string;
  status: 'online' | 'offline';
  last_seen_before_offline: string | null;
}

export interface TechSite {
  site_name: string;
  online_count: number;
  offline_count: number;
  devices: TechDevice[];
}

export interface TechTreeResponse {
  sites: TechSite[];
  generated_at: string;
}

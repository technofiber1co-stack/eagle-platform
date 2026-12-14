export type WispRole = 'wisp-admin' | 'wisp-noc' | 'wisp-support' | 'wisp-field-tech';

export type EffectiveStatus =
  | 'up'
  | 'warning'
  | 'down_root_cause'
  | 'unreachable_via_parent'
  | 'disabled';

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
  status: 'offline' | 'suppressed';
  effective_status?: EffectiveStatus;
  root_cause_device_name?: string | null;
  blast_radius_count?: number;
  last_seen_at: string | null;
}

export interface DashboardSummary {
  stats: {
    total_devices: number;
    up_devices: number;
    warning_devices?: number;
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

export interface TopologyCounters {
  total: number;
  up: number;
  warning: number;
  down_root_cause: number;
  unreachable_via_parent: number;
  disabled: number;
}

export interface TopologyNode {
  device_id: number;
  name: string;
  hostname: string;
  os: string | null;
  hardware: string | null;
  site_id: number | null;
  site_name: string;
  site_type: string;
  parent_device_id: number | null;
  device_role: string;
  critical_tier: boolean;
  vendor_api_type: string;
  disabled: boolean;
  raw_up: boolean;
  effective_status: EffectiveStatus;
  root_cause_device_id: number | null;
  root_cause_device_name: string | null;
  blast_radius_count: number;
  uptime_seconds: number | null;
  rtt_ms: number | null;
  loss_pct: number | null;
  live_source: 'fast_5s' | 'standard_60s';
  last_reachable_at: string | null;
  sensors_summary: {
    ports_up: number;
    ports_down: number;
    wireless_count: number;
    alerts_warn: number;
  };
  children: TopologyNode[];
}

export interface TopologySite {
  site_name: string;
  counts: TopologyCounters;
  devices: TopologyNode[];
}

export interface TopologyTreeResponse {
  totals: TopologyCounters;
  root_outages: TopologyNode[];
  sites: TopologySite[];
  generated_at: string;
}

export interface WispSite {
  id: number;
  name: string;
  code: string | null;
  site_type: 'core' | 'tower' | 'pop' | 'relay';
  parent_site_id: number | null;
  lat?: number | null;
  lng?: number | null;
  device_meta_count?: number;
}

export interface DeviceSensorsResponse {
  device: TopologyNode;
  sensors: Array<{
    sensor_id: number;
    class: string;
    label: string;
    value: number | null;
    status: 'ok' | 'warning' | 'critical';
  }>;
  wireless_sensors: Array<{
    sensor_id: number;
    class: string;
    label: string;
    value: number | null;
    updated_at: string | null;
  }>;
  ports: Array<{
    port_id: number;
    name: string;
    alias: string;
    admin_status: string;
    oper_status: string;
    speed_mbps: number | null;
    rx_mbps: number;
    tx_mbps: number;
  }>;
}

export interface LiveDeviceSnapshot {
  device_id: number;
  status: 'online' | 'offline';
  rtt_ms: number | null;
  loss_pct: number;
  checked_at: string;
}

export interface VendorTelemetryResponse {
  vendor_type: string;
  source: string;
  radio: Record<string, number | string | boolean | null>;
  stations: Array<{
    mac: string | null;
    name: string;
    ip: string | null;
    signal_dbm: number | null;
    ccq_pct: number | null;
    tx_rate_mbps: string | number | null;
    rx_rate_mbps: string | number | null;
    uptime: string | number | null;
  }>;
  pppoe_active_count: number | null;
  system: Record<string, string | number | null>;
  collected_at: string;
}

export interface MapSite {
  site_id: number | null;
  name: string;
  site_type: string;
  lat: number | null;
  lng: number | null;
  up: number;
  warning: number;
  down: number;
}

export interface MapNode {
  device_id: number;
  name: string;
  hostname: string;
  site_id: number | null;
  site_name: string;
  device_role: string;
  critical_tier: boolean;
  effective_status: EffectiveStatus;
  rtt_ms: number | null;
  lat: number | null;
  lng: number | null;
}

export interface MapLink {
  id: string;
  db_id: number | null;
  source_device_id: number;
  target_device_id: number;
  source_name: string;
  target_name: string;
  link_type: 'backhaul' | 'fiber' | 'sector_cpe' | 'switch_uplink';
  status: 'up' | 'degraded' | 'down';
  capacity_mbps: number | null;
  distance_km: number | null;
  discovered_via: string;
}

export interface MapTopologyResponse {
  sites: MapSite[];
  nodes: MapNode[];
  links: MapLink[];
  generated_at: string;
}

export interface SupportTicket {
  id: number;
  ticket_number: string;
  subject: string;
  description: string | null;
  status: 'open' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed';
  stage: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  result: string;
  diagnosis: string | null;
  notes: string | null;
  subscriber_username: string | null;
  customer_name: string | null;
  phone: string | null;
  tower: string | null;
  technician: string | null;
  device_id: number | null;
  branch_id: number | null;
  created_at: string;
  work_item?: {
    item_code: string;
    state: 'pending' | 'received' | 'working' | 'completed';
    assigned_name: string | null;
  } | null;
}

export interface SupportInstallation {
  id: number;
  install_number: string;
  customer_name: string;
  phone: string;
  package_name: string | null;
  location: string | null;
  technician: string | null;
  status: string;
  stage: string;
  installation_date: string;
  subscriber_username: string | null;
}

export interface AutoDiagnoseResponse {
  verdict_code: string;
  verdict_summary: string;
  findings: string[];
  path: Array<{
    device_id: number;
    name: string;
    role: string;
    site_name: string;
    effective_status: EffectiveStatus;
    rtt_ms: number | null;
  }>;
  vendor_radio: Record<string, unknown> | null;
  radius: {
    configured: boolean;
    username?: string;
    online?: boolean | null;
    current_ip?: string | null;
    nas_ip?: string | null;
    sessions: Array<Record<string, unknown>>;
    disconnect_gaps_sec: number[];
    message?: string;
  } | null;
  checked_at: string;
}

export interface AnalyticsOverviewResponse {
  flaps: Array<{
    device_id: number;
    name: string;
    outage_count: number;
    last_outage_at: string;
  }>;
  capacity_warnings: Array<{
    device_id: number;
    device_name: string;
    interface: string;
    capacity_mbps: number;
    peak_mbps: number;
    utilization_pct: number;
  }>;
  heatmap_24h: Array<{
    site_name: string;
    counts: { up: number; warn: number; down: number };
    hours: Array<'ok' | 'warn' | 'down'>;
  }>;
  generated_at: string;
}

export interface AlertRule {
  id: number;
  name: string;
  severity: 'warning' | 'critical';
  trigger_type: string;
  threshold_value: number | null;
  confirm_delay_sec: number;
  escalate_after_sec: number;
  suppress_on_parent_down: boolean;
  channels: string[];
  enabled: boolean;
}

export interface AlertIncident {
  id: number;
  device_id: number;
  state: 'pending_confirm' | 'active' | 'escalated' | 'suppressed' | 'resolved' | 'confirmed';
  blast_radius_count: number;
  summary: string | null;
  first_detected_at: string;
  confirmed_at: string | null;
}

export interface ManagedDevice {
  device_id: number;
  hostname: string;
  display: string;
  ip: string;
  os: string | null;
  hardware: string | null;
  snmpver: 'v1' | 'v2c' | 'v3';
  port: number;
  transport: string;
  snmp_disable: boolean;
  has_community: boolean;
  disabled: boolean;
  site_id: number | null;
  site_name: string;
  parent_device_id: number | null;
  device_role: string;
  critical_tier: boolean;
  vendor_api_type: string;
  has_vendor_credentials: boolean;
  effective_status: EffectiveStatus;
  rtt_ms: number | null;
  loss_pct: number | null;
  live_source: 'fast_5s' | 'standard_60s';
  last_reachable_at: string | null;
}

export interface ManagedUser {
  user_id: number;
  username: string;
  realname: string;
  email: string;
  enabled: boolean;
  roles: string[];
  primary_role: WispRole | string;
  created_at?: string;
}

export interface AuditLogEntry {
  id: number;
  user_id: number | null;
  device_id: number | null;
  action: string;
  payload: unknown;
  result: string;
  ip_address?: string;
  created_at: string;
}

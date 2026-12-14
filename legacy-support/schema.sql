--
-- PostgreSQL database dump
--

\restrict sb2uSy0KbKl34Zv5ySYUyRAOtU2RZ7ETN8byj1t2n5z1WkIdIxtWmyy7wSA8AnU

-- Dumped from database version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)
-- Dumped by pg_dump version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: amira_tg_audit_trigger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.amira_tg_audit_trigger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE info jsonb := '{}'::jsonb;
BEGIN
 IF NEW.ticket_id IS NULL OR NEW.ticket_id !~ '^(TF|IN)-[0-9]+$' THEN RETURN NEW; END IF;
 IF NEW.ticket_id LIKE 'TF-%' THEN
  SELECT jsonb_build_object('kind','صيانة','name',t.name,'phone',t.phone,'location',t.location,'speed',t.speed,'package',t.package_name,
    'subject',t.subject,'tower',t.tower,'stage',t.stage,'status',t.status,
    'diagnosis',t.diagnosis,'result',t.result,'notes',t.notes,'technician',t.technician,
    'received_from',t.received_from,'national_id',t.national_id)
    INTO info FROM public.tickets t WHERE t.id=NEW.ticket_id;
 ELSE
  SELECT jsonb_build_object('kind','تركيب','name',i.name,'phone',i.phone,'package',i.package_name,
    'stage',i.stage,'status',i.status,'notes',i.notes,'technician',i.technician,
    'installation_date',i.installation_date,'location',i.location)
    INTO info FROM public.daily_installations i WHERE i.id=NEW.ticket_id;
 END IF;
 INSERT INTO public.amira_tg_outbox(source,source_id,item_id,actor_name,action,payload)
 VALUES('audit',NEW.id,NEW.ticket_id,NULLIF(NEW.user_name,''),NEW.action,COALESCE(info,'{}'::jsonb))
 ON CONFLICT (source,source_id) DO NOTHING;
 RETURN NEW;
END $_$;


--
-- Name: amira_tg_work_trigger(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.amira_tg_work_trigger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE data jsonb;
BEGIN
 data := jsonb_build_object('stage',NEW.stage,'event_type',NEW.event_type,
  'assignee_name',NEW.assignee_name,'detail',NEW.detail,'cycle',NEW.cycle);
 INSERT INTO public.amira_tg_outbox(source,source_id,item_id,actor_name,action,payload)
 VALUES('work',NEW.id,NEW.item_id,NULLIF(NEW.actor_name,''),NEW.event_type,data)
 ON CONFLICT (source,source_id) DO NOTHING;
 RETURN NEW;
END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: amira_align_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_align_audit (
    id bigint NOT NULL,
    user_id integer,
    action text NOT NULL,
    tower_id bigint,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: amira_align_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_align_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_align_audit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_align_audit_id_seq OWNED BY public.amira_align_audit.id;


--
-- Name: amira_align_permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_align_permissions (
    user_id integer NOT NULL,
    can_view boolean DEFAULT false NOT NULL,
    can_add boolean DEFAULT false NOT NULL,
    can_edit boolean DEFAULT false NOT NULL,
    can_archive boolean DEFAULT false NOT NULL,
    granted_by integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_align_permissions_check CHECK (((NOT (can_add OR can_edit OR can_archive)) OR can_view))
);


--
-- Name: amira_align_sectors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_align_sectors (
    id bigint NOT NULL,
    tower_id bigint NOT NULL,
    sector_number integer NOT NULL,
    name text NOT NULL,
    azimuth_deg numeric(6,2),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_align_sectors_azimuth_deg_check CHECK (((azimuth_deg >= (0)::numeric) AND (azimuth_deg < (360)::numeric))),
    CONSTRAINT amira_align_sectors_sector_number_check CHECK (((sector_number >= 1) AND (sector_number <= 64)))
);


--
-- Name: amira_align_sectors_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_align_sectors_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_align_sectors_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_align_sectors_id_seq OWNED BY public.amira_align_sectors.id;


--
-- Name: amira_align_towers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_align_towers (
    id bigint NOT NULL,
    name text NOT NULL,
    latitude double precision NOT NULL,
    longitude double precision NOT NULL,
    sector_count integer DEFAULT 1 NOT NULL,
    antenna_height_m numeric(8,2),
    notes text DEFAULT ''::text NOT NULL,
    location_accuracy text DEFAULT 'approximate'::text NOT NULL,
    created_by integer,
    updated_by integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone,
    CONSTRAINT amira_align_towers_antenna_height_m_check CHECK (((antenna_height_m >= (0)::numeric) AND (antenna_height_m <= (500)::numeric))),
    CONSTRAINT amira_align_towers_latitude_check CHECK (((latitude >= ('-90'::integer)::double precision) AND (latitude <= (90)::double precision))),
    CONSTRAINT amira_align_towers_location_accuracy_check CHECK ((location_accuracy = ANY (ARRAY['approximate'::text, 'verified'::text]))),
    CONSTRAINT amira_align_towers_longitude_check CHECK (((longitude >= ('-180'::integer)::double precision) AND (longitude <= (180)::double precision))),
    CONSTRAINT amira_align_towers_sector_count_check CHECK (((sector_count >= 1) AND (sector_count <= 64)))
);


--
-- Name: amira_align_towers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_align_towers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_align_towers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_align_towers_id_seq OWNED BY public.amira_align_towers.id;


--
-- Name: amira_fault_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_fault_access (
    id bigint NOT NULL,
    role text NOT NULL,
    user_id integer,
    can_view boolean DEFAULT false NOT NULL,
    can_push boolean DEFAULT false NOT NULL
);


--
-- Name: amira_fault_access_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_fault_access_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_fault_access_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_fault_access_id_seq OWNED BY public.amira_fault_access.id;


--
-- Name: amira_fault_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_fault_alerts (
    id bigint NOT NULL,
    alert_key text NOT NULL,
    branch_id integer,
    tower text NOT NULL,
    category text NOT NULL,
    category_label text NOT NULL,
    complaints integer NOT NULL,
    active boolean DEFAULT true NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_notified_at timestamp with time zone,
    notice_count integer DEFAULT 1 NOT NULL,
    archived_at timestamp with time zone
);


--
-- Name: amira_fault_alerts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_fault_alerts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_fault_alerts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_fault_alerts_id_seq OWNED BY public.amira_fault_alerts.id;


--
-- Name: amira_offline_photo_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_offline_photo_receipts (
    upload_id uuid NOT NULL,
    user_id integer NOT NULL,
    ticket_id text NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: amira_push_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_push_deliveries (
    subscription_id bigint NOT NULL,
    alert_id bigint NOT NULL,
    notice_count integer NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'sent'::text NOT NULL,
    attempt_count integer DEFAULT 1 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_push_deliveries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text])))
);


--
-- Name: amira_push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_push_subscriptions (
    id bigint NOT NULL,
    user_id integer NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: amira_push_subscriptions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_push_subscriptions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_push_subscriptions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_push_subscriptions_id_seq OWNED BY public.amira_push_subscriptions.id;


--
-- Name: amira_tg_fault_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_tg_fault_config (
    id integer DEFAULT 1 NOT NULL,
    enabled_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_tg_fault_config_id_check CHECK ((id = 1))
);


--
-- Name: amira_tg_fault_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_tg_fault_deliveries (
    alert_id text NOT NULL,
    notice_count integer NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    retry_at timestamp with time zone DEFAULT now() NOT NULL,
    delivered_at timestamp with time zone,
    telegram_message_id bigint,
    last_error text,
    CONSTRAINT amira_tg_fault_deliveries_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text])))
);


--
-- Name: amira_tg_historical_creations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_tg_historical_creations (
    ticket_id text NOT NULL,
    original_created_at timestamp with time zone NOT NULL,
    created_by integer,
    creator_name text NOT NULL,
    reason text NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: amira_tg_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_tg_outbox (
    id bigint NOT NULL,
    source text NOT NULL,
    source_id bigint NOT NULL,
    item_id text,
    actor_name text,
    action text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    state text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    retry_at timestamp with time zone DEFAULT now() NOT NULL,
    delivered_at timestamp with time zone,
    telegram_message_id bigint,
    last_error text,
    CONSTRAINT amira_tg_outbox_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text])))
);


--
-- Name: amira_tg_outbox_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_tg_outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_tg_outbox_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_tg_outbox_id_seq OWNED BY public.amira_tg_outbox.id;


--
-- Name: amira_ticket_number_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_ticket_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_ticket_push_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_ticket_push_deliveries (
    subscription_id bigint NOT NULL,
    notification_id integer NOT NULL,
    status text DEFAULT 'sending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone,
    last_error_code integer,
    sent_at timestamp with time zone,
    CONSTRAINT amira_ticket_push_deliveries_status_check CHECK ((status = ANY (ARRAY['sending'::text, 'sent'::text, 'retry'::text, 'failed'::text])))
);


--
-- Name: amira_ticket_push_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_ticket_push_state (
    id smallint NOT NULL,
    start_notification_id bigint NOT NULL,
    installed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_ticket_push_state_id_check CHECK ((id = 1))
);


--
-- Name: amira_wa_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_wa_outbox (
    id bigint NOT NULL,
    event_key text NOT NULL,
    ticket_id text NOT NULL,
    event_type text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    payload jsonb,
    claimed_at timestamp with time zone,
    delivery_mode text DEFAULT 'legacy'::text NOT NULL,
    target_group text,
    CONSTRAINT amira_wa_delivery_mode_check CHECK ((delivery_mode = ANY (ARRAY['legacy'::text, 'test'::text, 'live'::text]))),
    CONSTRAINT amira_wa_outbox_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT amira_wa_outbox_event_key_check CHECK (((length(event_key) >= 1) AND (length(event_key) <= 200))),
    CONSTRAINT amira_wa_outbox_event_type_check CHECK ((event_type = ANY (ARRAY['created'::text, 'programming_to_customer'::text, 'customer_to_programming'::text, 'archived'::text, 'to_installation_manager'::text, 'to_field'::text, 'to_review'::text, 'reopened'::text]))),
    CONSTRAINT amira_wa_outbox_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'sent'::text, 'failed'::text, 'unknown'::text]))),
    CONSTRAINT amira_wa_target_group_check CHECK (((target_group IS NULL) OR (target_group = ANY (ARRAY['primary'::text, 'field'::text]))))
);


--
-- Name: amira_wa_outbox_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_wa_outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_wa_outbox_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_wa_outbox_id_seq OWNED BY public.amira_wa_outbox.id;


--
-- Name: amira_work_escalations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_work_escalations (
    item_id text NOT NULL,
    cycle integer NOT NULL,
    alert_kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_work_escalations_alert_kind_check CHECK ((alert_kind = ANY (ARRAY['unreceived'::text, 'unstarted'::text, 'long_work'::text])))
);


--
-- Name: amira_work_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_work_events (
    id bigint NOT NULL,
    item_id text NOT NULL,
    cycle integer NOT NULL,
    event_type text NOT NULL,
    stage text NOT NULL,
    actor_user_id integer,
    actor_name text DEFAULT 'النظام'::text NOT NULL,
    assignee_user_id integer,
    assignee_name text,
    detail text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_work_events_event_type_check CHECK ((event_type = ANY (ARRAY['created'::text, 'routed'::text, 'assigned'::text, 'received'::text, 'started'::text, 'completed'::text, 'escalated'::text])))
);


--
-- Name: amira_work_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amira_work_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: amira_work_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.amira_work_events_id_seq OWNED BY public.amira_work_events.id;


--
-- Name: amira_work_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amira_work_items (
    item_id text NOT NULL,
    branch_id integer,
    stage text NOT NULL,
    recipient_role text NOT NULL,
    cycle integer DEFAULT 1 NOT NULL,
    assigned_user_id integer,
    assigned_name text,
    state text DEFAULT 'pending'::text NOT NULL,
    assigned_at timestamp with time zone DEFAULT now() NOT NULL,
    received_at timestamp with time zone,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    initial_snapshot boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT amira_work_items_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'received'::text, 'working'::text, 'completed'::text])))
);


--
-- Name: app_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_settings (
    setting_key text NOT NULL,
    setting_value text NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id integer NOT NULL,
    user_id integer,
    user_name text NOT NULL,
    action text NOT NULL,
    ticket_id text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: branches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.branches (
    id integer NOT NULL,
    name text NOT NULL,
    active integer DEFAULT 1 NOT NULL,
    logo_url text,
    primary_color text DEFAULT '#e5292f'::text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: branches_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.branches_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: branches_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.branches_id_seq OWNED BY public.branches.id;


--
-- Name: custom_field_values; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.custom_field_values (
    id integer NOT NULL,
    field_id integer NOT NULL,
    record_type text NOT NULL,
    record_id text NOT NULL,
    value text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT custom_field_values_record_type_check CHECK ((record_type = ANY (ARRAY['ticket'::text, 'installation'::text])))
);


--
-- Name: custom_field_values_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.custom_field_values_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: custom_field_values_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.custom_field_values_id_seq OWNED BY public.custom_field_values.id;


--
-- Name: custom_fields; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.custom_fields (
    id integer NOT NULL,
    label text NOT NULL,
    field_type text NOT NULL,
    scope text NOT NULL,
    required integer DEFAULT 0 NOT NULL,
    options_json text DEFAULT '[]'::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    active integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT custom_fields_field_type_check CHECK ((field_type = ANY (ARRAY['text'::text, 'select'::text]))),
    CONSTRAINT custom_fields_scope_check CHECK ((scope = ANY (ARRAY['tickets'::text, 'installations'::text, 'both'::text])))
);


--
-- Name: custom_fields_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.custom_fields_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: custom_fields_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.custom_fields_id_seq OWNED BY public.custom_fields.id;


--
-- Name: daily_installations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.daily_installations (
    id text NOT NULL,
    name text NOT NULL,
    phone text NOT NULL,
    package_name text DEFAULT ''::text NOT NULL,
    location text DEFAULT ''::text NOT NULL,
    technician text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'قيد التنفيذ'::text NOT NULL,
    stage text DEFAULT 'installation_manager'::text NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    installation_date text NOT NULL,
    created_by integer,
    branch_id integer,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: deletion_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deletion_requests (
    id integer NOT NULL,
    item_type text NOT NULL,
    item_id text NOT NULL,
    requested_by integer NOT NULL,
    requested_by_name text NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    reviewed_by integer,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT deletion_requests_item_type_check CHECK ((item_type = ANY (ARRAY['ticket'::text, 'installation'::text]))),
    CONSTRAINT deletion_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: deletion_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.deletion_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: deletion_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.deletion_requests_id_seq OWNED BY public.deletion_requests.id;


--
-- Name: login_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_attempts (
    id integer NOT NULL,
    username text NOT NULL,
    ip_address text NOT NULL,
    success integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: login_attempts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.login_attempts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: login_attempts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.login_attempts_id_seq OWNED BY public.login_attempts.id;


--
-- Name: navigation_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.navigation_items (
    id integer NOT NULL,
    label text NOT NULL,
    target text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    allowed_roles text DEFAULT '[]'::text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: navigation_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.navigation_items_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: navigation_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.navigation_items_id_seq OWNED BY public.navigation_items.id;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id integer NOT NULL,
    recipient_role text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    ticket_id text,
    is_read integer DEFAULT 0 NOT NULL,
    branch_id integer,
    recipient_user_id integer,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    read_at timestamp with time zone
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: option_lists; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.option_lists (
    id integer NOT NULL,
    list_key text NOT NULL,
    label text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    active integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: option_lists_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.option_lists_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: option_lists_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.option_lists_id_seq OWNED BY public.option_lists.id;


--
-- Name: password_change_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_change_requests (
    id integer NOT NULL,
    user_id integer NOT NULL,
    password_hash text NOT NULL,
    password_salt text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    reviewed_by integer,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    reviewed_at timestamp with time zone
);


--
-- Name: password_change_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.password_change_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: password_change_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.password_change_requests_id_seq OWNED BY public.password_change_requests.id;


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id text NOT NULL,
    user_id integer NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ticket_edit_locks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ticket_edit_locks (
    ticket_id text NOT NULL,
    user_id integer NOT NULL,
    user_name text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tickets (
    id text NOT NULL,
    name text NOT NULL,
    phone text NOT NULL,
    national_id text NOT NULL,
    package_name text NOT NULL,
    speed text NOT NULL,
    subject text NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    result text DEFAULT 'قيد الفحص'::text NOT NULL,
    diagnosis text DEFAULT '—'::text NOT NULL,
    tower text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'مفتوح'::text NOT NULL,
    stage text DEFAULT 'programming'::text NOT NULL,
    technician text,
    location text,
    dish_photo text,
    speed_photo text,
    self_handled integer DEFAULT 0 NOT NULL,
    created_by integer,
    branch_id integer,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    received_from text
);


--
-- Name: user_branch_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_branch_access (
    user_id integer NOT NULL,
    branch_id integer NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username text NOT NULL,
    name text NOT NULL,
    role text NOT NULL,
    permissions text DEFAULT '[]'::text NOT NULL,
    password_hash text NOT NULL,
    password_salt text NOT NULL,
    active integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    branch_id integer,
    phone text,
    avatar_url text
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: amira_align_audit id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_audit ALTER COLUMN id SET DEFAULT nextval('public.amira_align_audit_id_seq'::regclass);


--
-- Name: amira_align_sectors id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_sectors ALTER COLUMN id SET DEFAULT nextval('public.amira_align_sectors_id_seq'::regclass);


--
-- Name: amira_align_towers id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_towers ALTER COLUMN id SET DEFAULT nextval('public.amira_align_towers_id_seq'::regclass);


--
-- Name: amira_fault_access id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_fault_access ALTER COLUMN id SET DEFAULT nextval('public.amira_fault_access_id_seq'::regclass);


--
-- Name: amira_fault_alerts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_fault_alerts ALTER COLUMN id SET DEFAULT nextval('public.amira_fault_alerts_id_seq'::regclass);


--
-- Name: amira_push_subscriptions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_push_subscriptions ALTER COLUMN id SET DEFAULT nextval('public.amira_push_subscriptions_id_seq'::regclass);


--
-- Name: amira_tg_outbox id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_tg_outbox ALTER COLUMN id SET DEFAULT nextval('public.amira_tg_outbox_id_seq'::regclass);


--
-- Name: amira_wa_outbox id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_wa_outbox ALTER COLUMN id SET DEFAULT nextval('public.amira_wa_outbox_id_seq'::regclass);


--
-- Name: amira_work_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_events ALTER COLUMN id SET DEFAULT nextval('public.amira_work_events_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: branches id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.branches ALTER COLUMN id SET DEFAULT nextval('public.branches_id_seq'::regclass);


--
-- Name: custom_field_values id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custom_field_values ALTER COLUMN id SET DEFAULT nextval('public.custom_field_values_id_seq'::regclass);


--
-- Name: custom_fields id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custom_fields ALTER COLUMN id SET DEFAULT nextval('public.custom_fields_id_seq'::regclass);


--
-- Name: deletion_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deletion_requests ALTER COLUMN id SET DEFAULT nextval('public.deletion_requests_id_seq'::regclass);


--
-- Name: login_attempts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_attempts ALTER COLUMN id SET DEFAULT nextval('public.login_attempts_id_seq'::regclass);


--
-- Name: navigation_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.navigation_items ALTER COLUMN id SET DEFAULT nextval('public.navigation_items_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: option_lists id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_lists ALTER COLUMN id SET DEFAULT nextval('public.option_lists_id_seq'::regclass);


--
-- Name: password_change_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_change_requests ALTER COLUMN id SET DEFAULT nextval('public.password_change_requests_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: amira_align_audit amira_align_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_audit
    ADD CONSTRAINT amira_align_audit_pkey PRIMARY KEY (id);


--
-- Name: amira_align_permissions amira_align_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_permissions
    ADD CONSTRAINT amira_align_permissions_pkey PRIMARY KEY (user_id);


--
-- Name: amira_align_sectors amira_align_sectors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_sectors
    ADD CONSTRAINT amira_align_sectors_pkey PRIMARY KEY (id);


--
-- Name: amira_align_sectors amira_align_sectors_tower_id_sector_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_sectors
    ADD CONSTRAINT amira_align_sectors_tower_id_sector_number_key UNIQUE (tower_id, sector_number);


--
-- Name: amira_align_towers amira_align_towers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_towers
    ADD CONSTRAINT amira_align_towers_pkey PRIMARY KEY (id);


--
-- Name: amira_fault_access amira_fault_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_fault_access
    ADD CONSTRAINT amira_fault_access_pkey PRIMARY KEY (id);


--
-- Name: amira_fault_alerts amira_fault_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_fault_alerts
    ADD CONSTRAINT amira_fault_alerts_pkey PRIMARY KEY (id);


--
-- Name: amira_offline_photo_receipts amira_offline_photo_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_offline_photo_receipts
    ADD CONSTRAINT amira_offline_photo_receipts_pkey PRIMARY KEY (upload_id);


--
-- Name: amira_push_deliveries amira_push_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_push_deliveries
    ADD CONSTRAINT amira_push_deliveries_pkey PRIMARY KEY (subscription_id, alert_id, notice_count);


--
-- Name: amira_push_subscriptions amira_push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_push_subscriptions
    ADD CONSTRAINT amira_push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: amira_push_subscriptions amira_push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_push_subscriptions
    ADD CONSTRAINT amira_push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: amira_tg_fault_config amira_tg_fault_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_tg_fault_config
    ADD CONSTRAINT amira_tg_fault_config_pkey PRIMARY KEY (id);


--
-- Name: amira_tg_fault_deliveries amira_tg_fault_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_tg_fault_deliveries
    ADD CONSTRAINT amira_tg_fault_deliveries_pkey PRIMARY KEY (alert_id, notice_count);


--
-- Name: amira_tg_historical_creations amira_tg_historical_creations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_tg_historical_creations
    ADD CONSTRAINT amira_tg_historical_creations_pkey PRIMARY KEY (ticket_id);


--
-- Name: amira_tg_outbox amira_tg_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_tg_outbox
    ADD CONSTRAINT amira_tg_outbox_pkey PRIMARY KEY (id);


--
-- Name: amira_tg_outbox amira_tg_outbox_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_tg_outbox
    ADD CONSTRAINT amira_tg_outbox_unique UNIQUE (source, source_id);


--
-- Name: amira_ticket_push_deliveries amira_ticket_push_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_ticket_push_deliveries
    ADD CONSTRAINT amira_ticket_push_deliveries_pkey PRIMARY KEY (subscription_id, notification_id);


--
-- Name: amira_ticket_push_state amira_ticket_push_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_ticket_push_state
    ADD CONSTRAINT amira_ticket_push_state_pkey PRIMARY KEY (id);


--
-- Name: amira_wa_outbox amira_wa_outbox_event_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_wa_outbox
    ADD CONSTRAINT amira_wa_outbox_event_key_key UNIQUE (event_key);


--
-- Name: amira_wa_outbox amira_wa_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_wa_outbox
    ADD CONSTRAINT amira_wa_outbox_pkey PRIMARY KEY (id);


--
-- Name: amira_work_escalations amira_work_escalations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_escalations
    ADD CONSTRAINT amira_work_escalations_pkey PRIMARY KEY (item_id, cycle, alert_kind);


--
-- Name: amira_work_events amira_work_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_events
    ADD CONSTRAINT amira_work_events_pkey PRIMARY KEY (id);


--
-- Name: amira_work_items amira_work_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_items
    ADD CONSTRAINT amira_work_items_pkey PRIMARY KEY (item_id);


--
-- Name: app_settings app_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_settings
    ADD CONSTRAINT app_settings_pkey PRIMARY KEY (setting_key);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: branches branches_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.branches
    ADD CONSTRAINT branches_name_key UNIQUE (name);


--
-- Name: branches branches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.branches
    ADD CONSTRAINT branches_pkey PRIMARY KEY (id);


--
-- Name: custom_field_values custom_field_values_field_id_record_type_record_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custom_field_values
    ADD CONSTRAINT custom_field_values_field_id_record_type_record_id_key UNIQUE (field_id, record_type, record_id);


--
-- Name: custom_field_values custom_field_values_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custom_field_values
    ADD CONSTRAINT custom_field_values_pkey PRIMARY KEY (id);


--
-- Name: custom_fields custom_fields_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custom_fields
    ADD CONSTRAINT custom_fields_pkey PRIMARY KEY (id);


--
-- Name: daily_installations daily_installations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_installations
    ADD CONSTRAINT daily_installations_pkey PRIMARY KEY (id);


--
-- Name: deletion_requests deletion_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deletion_requests
    ADD CONSTRAINT deletion_requests_pkey PRIMARY KEY (id);


--
-- Name: login_attempts login_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_attempts
    ADD CONSTRAINT login_attempts_pkey PRIMARY KEY (id);


--
-- Name: navigation_items navigation_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.navigation_items
    ADD CONSTRAINT navigation_items_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: option_lists option_lists_list_key_label_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_lists
    ADD CONSTRAINT option_lists_list_key_label_key UNIQUE (list_key, label);


--
-- Name: option_lists option_lists_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.option_lists
    ADD CONSTRAINT option_lists_pkey PRIMARY KEY (id);


--
-- Name: password_change_requests password_change_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_change_requests
    ADD CONSTRAINT password_change_requests_pkey PRIMARY KEY (id);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: ticket_edit_locks ticket_edit_locks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_edit_locks
    ADD CONSTRAINT ticket_edit_locks_pkey PRIMARY KEY (ticket_id);


--
-- Name: tickets tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_pkey PRIMARY KEY (id);


--
-- Name: user_branch_access user_branch_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_branch_access
    ADD CONSTRAINT user_branch_access_pkey PRIMARY KEY (user_id, branch_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: amira_align_tower_name_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX amira_align_tower_name_active_idx ON public.amira_align_towers USING btree (lower(btrim(name))) WHERE (archived_at IS NULL);


--
-- Name: amira_offline_photos_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX amira_offline_photos_user_idx ON public.amira_offline_photo_receipts USING btree (user_id, received_at DESC);


--
-- Name: amira_wa_outbox_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX amira_wa_outbox_pending_idx ON public.amira_wa_outbox USING btree (created_at, id) WHERE (status = 'pending'::text);


--
-- Name: idx_amira_fault_history; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amira_fault_history ON public.amira_fault_alerts USING btree (last_seen_at DESC);


--
-- Name: idx_amira_push_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amira_push_user ON public.amira_push_subscriptions USING btree (user_id);


--
-- Name: idx_amira_staff_notification_scan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amira_staff_notification_scan ON public.notifications USING btree (id, created_at) WHERE (ticket_id IS NOT NULL);


--
-- Name: idx_amira_tg_outbox_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amira_tg_outbox_pending ON public.amira_tg_outbox USING btree (state, retry_at, id);


--
-- Name: idx_amira_ticket_push_retries; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amira_ticket_push_retries ON public.amira_ticket_push_deliveries USING btree (next_attempt_at) WHERE (status = ANY (ARRAY['retry'::text, 'sending'::text]));


--
-- Name: idx_amira_work_events_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amira_work_events_item ON public.amira_work_events USING btree (item_id, id DESC);


--
-- Name: idx_amira_work_items_branch_state; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_amira_work_items_branch_state ON public.amira_work_items USING btree (branch_id, state, assigned_at);


--
-- Name: idx_custom_field_values_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_custom_field_values_record ON public.custom_field_values USING btree (record_type, record_id);


--
-- Name: idx_daily_installations_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_daily_installations_date ON public.daily_installations USING btree (installation_date DESC);


--
-- Name: idx_deletion_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deletion_requests_status ON public.deletion_requests USING btree (status, created_at DESC);


--
-- Name: idx_login_attempts_ip_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_login_attempts_ip_time ON public.login_attempts USING btree (ip_address, created_at DESC);


--
-- Name: idx_notifications_recipient_user_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_recipient_user_unread ON public.notifications USING btree (recipient_user_id, is_read, created_at DESC);


--
-- Name: idx_notifications_role_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_role_unread ON public.notifications USING btree (recipient_role, is_read, created_at DESC);


--
-- Name: idx_sessions_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sessions_expires ON public.sessions USING btree (expires_at);


--
-- Name: idx_tickets_stage; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tickets_stage ON public.tickets USING btree (stage);


--
-- Name: idx_tickets_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tickets_updated ON public.tickets USING btree (updated_at DESC);


--
-- Name: uq_amira_fault_access_role; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_amira_fault_access_role ON public.amira_fault_access USING btree (role) WHERE (user_id IS NULL);


--
-- Name: uq_amira_fault_access_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_amira_fault_access_user ON public.amira_fault_access USING btree (user_id) WHERE (user_id IS NOT NULL);


--
-- Name: uq_amira_fault_active_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_amira_fault_active_key ON public.amira_fault_alerts USING btree (alert_key) WHERE active;


--
-- Name: audit_log amira_tg_audit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER amira_tg_audit AFTER INSERT ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.amira_tg_audit_trigger();


--
-- Name: amira_work_events amira_tg_work; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER amira_tg_work AFTER INSERT ON public.amira_work_events FOR EACH ROW EXECUTE FUNCTION public.amira_tg_work_trigger();


--
-- Name: amira_align_audit amira_align_audit_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_audit
    ADD CONSTRAINT amira_align_audit_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: amira_align_permissions amira_align_permissions_granted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_permissions
    ADD CONSTRAINT amira_align_permissions_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: amira_align_permissions amira_align_permissions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_permissions
    ADD CONSTRAINT amira_align_permissions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: amira_align_sectors amira_align_sectors_tower_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_sectors
    ADD CONSTRAINT amira_align_sectors_tower_id_fkey FOREIGN KEY (tower_id) REFERENCES public.amira_align_towers(id) ON DELETE RESTRICT;


--
-- Name: amira_align_towers amira_align_towers_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_towers
    ADD CONSTRAINT amira_align_towers_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: amira_align_towers amira_align_towers_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_align_towers
    ADD CONSTRAINT amira_align_towers_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: amira_fault_access amira_fault_access_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_fault_access
    ADD CONSTRAINT amira_fault_access_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: amira_offline_photo_receipts amira_offline_photo_receipts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_offline_photo_receipts
    ADD CONSTRAINT amira_offline_photo_receipts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: amira_push_deliveries amira_push_deliveries_alert_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_push_deliveries
    ADD CONSTRAINT amira_push_deliveries_alert_id_fkey FOREIGN KEY (alert_id) REFERENCES public.amira_fault_alerts(id) ON DELETE CASCADE;


--
-- Name: amira_push_deliveries amira_push_deliveries_subscription_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_push_deliveries
    ADD CONSTRAINT amira_push_deliveries_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.amira_push_subscriptions(id) ON DELETE CASCADE;


--
-- Name: amira_push_subscriptions amira_push_subscriptions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_push_subscriptions
    ADD CONSTRAINT amira_push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: amira_ticket_push_deliveries amira_ticket_push_deliveries_notification_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_ticket_push_deliveries
    ADD CONSTRAINT amira_ticket_push_deliveries_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES public.notifications(id) ON DELETE CASCADE;


--
-- Name: amira_ticket_push_deliveries amira_ticket_push_deliveries_subscription_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_ticket_push_deliveries
    ADD CONSTRAINT amira_ticket_push_deliveries_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.amira_push_subscriptions(id) ON DELETE CASCADE;


--
-- Name: amira_work_events amira_work_events_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_events
    ADD CONSTRAINT amira_work_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: amira_work_events amira_work_events_assignee_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_events
    ADD CONSTRAINT amira_work_events_assignee_user_id_fkey FOREIGN KEY (assignee_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: amira_work_items amira_work_items_assigned_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_items
    ADD CONSTRAINT amira_work_items_assigned_user_id_fkey FOREIGN KEY (assigned_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: amira_work_items amira_work_items_branch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amira_work_items
    ADD CONSTRAINT amira_work_items_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id);


--
-- Name: audit_log audit_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: custom_field_values custom_field_values_field_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.custom_field_values
    ADD CONSTRAINT custom_field_values_field_id_fkey FOREIGN KEY (field_id) REFERENCES public.custom_fields(id);


--
-- Name: daily_installations daily_installations_branch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_installations
    ADD CONSTRAINT daily_installations_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id);


--
-- Name: daily_installations daily_installations_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_installations
    ADD CONSTRAINT daily_installations_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: deletion_requests deletion_requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deletion_requests
    ADD CONSTRAINT deletion_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: deletion_requests deletion_requests_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deletion_requests
    ADD CONSTRAINT deletion_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id);


--
-- Name: notifications notifications_branch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id);


--
-- Name: notifications notifications_recipient_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_recipient_user_id_fkey FOREIGN KEY (recipient_user_id) REFERENCES public.users(id);


--
-- Name: password_change_requests password_change_requests_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_change_requests
    ADD CONSTRAINT password_change_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id);


--
-- Name: password_change_requests password_change_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_change_requests
    ADD CONSTRAINT password_change_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: ticket_edit_locks ticket_edit_locks_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_edit_locks
    ADD CONSTRAINT ticket_edit_locks_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.tickets(id) ON DELETE CASCADE;


--
-- Name: ticket_edit_locks ticket_edit_locks_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ticket_edit_locks
    ADD CONSTRAINT ticket_edit_locks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: tickets tickets_branch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id);


--
-- Name: tickets tickets_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: user_branch_access user_branch_access_branch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_branch_access
    ADD CONSTRAINT user_branch_access_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id) ON DELETE CASCADE;


--
-- Name: user_branch_access user_branch_access_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_branch_access
    ADD CONSTRAINT user_branch_access_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_branch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_branch_id_fkey FOREIGN KEY (branch_id) REFERENCES public.branches(id);


--
-- PostgreSQL database dump complete
--

\unrestrict sb2uSy0KbKl34Zv5ySYUyRAOtU2RZ7ETN8byj1t2n5z1WkIdIxtWmyy7wSA8AnU


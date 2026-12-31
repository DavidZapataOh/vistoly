export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ApplicationStatus =
  | "escaner"
  | "expediente"
  | "ds160_listo"
  | "pagado"
  | "firmado"
  | "entrevista"
  | "aprobada"
  | "negada_214b"
  | "segundo_intento";

export type GroupMemberRole = "titular" | "acompanante";
export type DekProvider = "env" | "kms";
export type VaultDocumentKind = "passport_image" | "mrz" | "passport_fields" | "ais_credential";
export type FlagSource = "regla" | "ia";
export type FlagSeverity = "roja" | "ambar";
export type Axis = "arraigo" | "finanzas" | "coherencia" | "plan_viaje";
export type OrderKind = "ds160" | "radar";
export type OrderStatus = "pendiente" | "pagado" | "fallido" | "reembolsado" | "revision";
export type PaymentProvider = "wompi" | "bold";
export type RadarStatus =
  | "active"
  | "paused"
  | "cooldown"
  | "awaiting_confirmation"
  | "rescheduled"
  | "revoked"
  | "error";
export type RadarMode = "alert_only" | "auto_confirm";
export type RadarEventType =
  | "mandate_granted"
  | "check_ok"
  | "check_empty"
  | "slot_found"
  | "confirmation_sent"
  | "confirmation_accepted"
  | "confirmation_declined"
  | "reschedule_verified"
  | "reschedule_failed"
  | "soft_ban_cooldown"
  | "circuit_breaker_engaged"
  | "parser_error"
  | "paused"
  | "revoked"
  | "charge_created"
  | "charge_skipped_already_paid";
export type ConsentPurpose =
  | "datos_personales"
  | "datos_sensibles"
  | "marketing"
  | "radar_mandato"
  | "menor_representado";
export type ConsentChannel = "web" | "whatsapp" | "correo";

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string | null;
          phone_enc: string | null;
          phone_hash: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          phone_enc?: string | null;
          phone_hash?: string | null;
          created_at?: string;
        };
        Update: {
          email?: string | null;
          phone_enc?: string | null;
          phone_hash?: string | null;
        };
        Relationships: [];
      };
      travel_groups: {
        Row: {
          id: string;
          owner_id: string;
          agency_id: string | null;
          radar_paid_at: string | null;
          attributed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          agency_id?: string | null;
          radar_paid_at?: string | null;
          attributed_at?: string | null;
          created_at?: string;
        };
        Update: {
          agency_id?: string | null;
          radar_paid_at?: string | null;
          attributed_at?: string | null;
        };
        Relationships: [];
      };
      travelers: {
        Row: {
          id: string;
          owner_id: string;
          country_origin: string;
          dek_wrapped: string | null;
          dek_provider: DekProvider;
          dek_version: number;
          keep_vault: boolean;
          deleted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          country_origin?: string;
          dek_wrapped?: string | null;
          dek_provider?: DekProvider;
          dek_version?: number;
          keep_vault?: boolean;
          deleted_at?: string | null;
          created_at?: string;
        };
        Update: {
          country_origin?: string;
          dek_wrapped?: string | null;
          dek_provider?: DekProvider;
          dek_version?: number;
          keep_vault?: boolean;
          deleted_at?: string | null;
        };
        Relationships: [];
      };
      group_members: {
        Row: {
          group_id: string;
          traveler_id: string;
          role: GroupMemberRole;
          is_minor: boolean;
          guardian_traveler_id: string | null;
          created_at: string;
        };
        Insert: {
          group_id: string;
          traveler_id: string;
          role: GroupMemberRole;
          is_minor?: boolean;
          guardian_traveler_id?: string | null;
          created_at?: string;
        };
        Update: {
          role?: GroupMemberRole;
          is_minor?: boolean;
          guardian_traveler_id?: string | null;
        };
        Relationships: [];
      };
      visa_schemas: {
        Row: {
          id: string;
          version: string;
          destination: string;
          origin_packs: string[];
          cards_json: Json;
          rules_json: Json;
          created_at: string;
        };
        Insert: {
          id: string;
          version: string;
          destination: string;
          origin_packs?: string[];
          cards_json: Json;
          rules_json: Json;
          created_at?: string;
        };
        Update: {
          destination?: string;
          origin_packs?: string[];
          cards_json?: Json;
          rules_json?: Json;
        };
        Relationships: [];
      };
      applications: {
        Row: {
          id: string;
          traveler_id: string;
          group_id: string;
          schema_id: string;
          schema_version: string;
          answers_enc: string | null;
          axis_words: Json | null;
          status: ApplicationStatus;
          ceac_app_id_enc: string | null;
          previous_application_id: string | null;
          is_second_attempt: boolean;
          ds160_enc: string | null;
          ds160_progress: Json;
          status_changed_at: string | null;
          interview_reported_at: string | null;
          last_activity_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          traveler_id: string;
          group_id: string;
          schema_id: string;
          schema_version: string;
          answers_enc?: string | null;
          axis_words?: Json | null;
          status?: ApplicationStatus;
          ceac_app_id_enc?: string | null;
          previous_application_id?: string | null;
          is_second_attempt?: boolean;
          ds160_enc?: string | null;
          ds160_progress?: Json;
          status_changed_at?: string | null;
          interview_reported_at?: string | null;
          last_activity_at?: string;
          created_at?: string;
        };
        Update: {
          answers_enc?: string | null;
          axis_words?: Json | null;
          status?: ApplicationStatus;
          ceac_app_id_enc?: string | null;
          previous_application_id?: string | null;
          is_second_attempt?: boolean;
          ds160_enc?: string | null;
          ds160_progress?: Json;
          status_changed_at?: string | null;
          interview_reported_at?: string | null;
          last_activity_at?: string;
        };
        Relationships: [];
      };
      coherence_flags: {
        Row: {
          id: string;
          application_id: string;
          rule_id: string | null;
          source: FlagSource;
          severity: FlagSeverity;
          axis: Axis;
          citation: string | null;
          resolved_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          application_id: string;
          rule_id?: string | null;
          source: FlagSource;
          severity: FlagSeverity;
          axis: Axis;
          citation?: string | null;
          resolved_at?: string | null;
          created_at?: string;
        };
        Update: {
          citation?: string | null;
          resolved_at?: string | null;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          group_id: string;
          kind: OrderKind;
          amount_cop: number;
          people_count: number;
          reference: string;
          status: OrderStatus;
          provider: PaymentProvider;
          payment_link: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          kind: OrderKind;
          amount_cop: number;
          people_count: number;
          reference: string;
          status?: OrderStatus;
          provider?: PaymentProvider;
          payment_link?: string | null;
          created_at?: string;
        };
        Update: {
          status?: OrderStatus;
          provider?: PaymentProvider;
          payment_link?: string | null;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          order_id: string;
          provider_tx_id: string;
          status: string;
          amount_in_cents: number;
          raw_event_id: string | null;
          provider: PaymentProvider;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          provider_tx_id: string;
          status: string;
          amount_in_cents: number;
          raw_event_id?: string | null;
          provider?: PaymentProvider;
          created_at?: string;
        };
        Update: {
          status?: string;
          raw_event_id?: string | null;
        };
        Relationships: [];
      };
      payment_events: {
        Row: {
          id: string;
          provider_tx_id: string;
          status: string;
          checksum: string;
          received_at: string;
        };
        Insert: {
          id?: string;
          provider_tx_id: string;
          status: string;
          checksum: string;
          received_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      consent_logs: {
        Row: {
          id: string;
          subject_id: string;
          purpose: ConsentPurpose;
          channel: ConsentChannel;
          text_version: string;
          granted: boolean;
          ip_hash: string | null;
          created_at: string;
          prev_hash: string | null;
          hash: string;
          traveler_id: string | null;
        };
        Insert: {
          id?: string;
          subject_id: string;
          purpose: ConsentPurpose;
          channel: ConsentChannel;
          text_version: string;
          granted: boolean;
          ip_hash?: string | null;
          created_at?: string;
          prev_hash?: string | null;
          hash: string;
          traveler_id?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      event_logs: {
        Row: {
          id: string;
          application_id: string | null;
          type: string;
          payload_min: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          application_id?: string | null;
          type: string;
          payload_min?: Json;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      message_log: {
        Row: {
          id: string;
          user_id: string;
          channel: "email" | "whatsapp" | "sms";
          category: "transactional" | "marketing";
          template_key: string;
          status: "queued" | "sent" | "skipped" | "failed" | "unsubscribed";
          scheduled_for: string | null;
          sent_at: string | null;
          claimed_until: string | null;
          claimed_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          channel: "email" | "whatsapp" | "sms";
          category: "transactional" | "marketing";
          template_key: string;
          status: "queued" | "sent" | "skipped" | "failed" | "unsubscribed";
          scheduled_for?: string | null;
          sent_at?: string | null;
          claimed_until?: string | null;
          claimed_by?: string | null;
          created_at?: string;
        };
        Update: {
          status?: "queued" | "sent" | "skipped" | "failed" | "unsubscribed";
          scheduled_for?: string | null;
          sent_at?: string | null;
          claimed_until?: string | null;
          claimed_by?: string | null;
        };
        Relationships: [];
      };
      revenue_ledger: {
        Row: {
          id: string;
          order_id: string;
          amount_cop: number;
          recorded_at: string;
          fiscal_year: number;
        };
        Insert: {
          id?: string;
          order_id: string;
          amount_cop: number;
          recorded_at?: string;
          fiscal_year: number;
        };
        Update: never;
        Relationships: [];
      };
      vault_documents: {
        Row: {
          id: string;
          traveler_id: string;
          kind: VaultDocumentKind;
          ciphertext: string | null;
          storage_path: string | null;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          traveler_id: string;
          kind: VaultDocumentKind;
          ciphertext?: string | null;
          storage_path?: string | null;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          ciphertext?: string | null;
          storage_path?: string | null;
          expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      radar_subscriptions: {
        Row: {
          id: string;
          group_id: string;
          owner_id: string;
          status: RadarStatus;
          mode: RadarMode;
          country_code: string;
          consulate_facility_id: number;
          asc_facility_id: number;
          needs_asc: boolean;
          schedule_id: string;
          current_appointment_date: string;
          target_min_date: string;
          target_max_date: string;
          ais_email_enc: string | null;
          ais_password_enc: string | null;
          ais_session_enc: string | null;
          proxy_session_id: string | null;
          checks_last_24h: number;
          logins_last_24h: number;
          consecutive_empty_count: number;
          last_checked_at: string | null;
          next_check_at: string | null;
          cooldown_until: string | null;
          last_verified_date: string | null;
          pending_slot_date: string | null;
          pending_slot_time: string | null;
          pending_asc_date: string | null;
          pending_asc_time: string | null;
          pending_expires_at: string | null;
          mandate_consent_id: string | null;
          claimed_until: string | null;
          claimed_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          owner_id: string;
          status?: RadarStatus;
          mode?: RadarMode;
          country_code?: string;
          consulate_facility_id?: number;
          asc_facility_id?: number;
          needs_asc?: boolean;
          schedule_id: string;
          current_appointment_date: string;
          target_min_date: string;
          target_max_date: string;
          ais_email_enc?: string | null;
          ais_password_enc?: string | null;
          ais_session_enc?: string | null;
          proxy_session_id?: string | null;
          checks_last_24h?: number;
          logins_last_24h?: number;
          consecutive_empty_count?: number;
          last_checked_at?: string | null;
          next_check_at?: string | null;
          cooldown_until?: string | null;
          last_verified_date?: string | null;
          pending_slot_date?: string | null;
          pending_slot_time?: string | null;
          pending_asc_date?: string | null;
          pending_asc_time?: string | null;
          pending_expires_at?: string | null;
          mandate_consent_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: RadarStatus;
          mode?: RadarMode;
          country_code?: string;
          consulate_facility_id?: number;
          asc_facility_id?: number;
          needs_asc?: boolean;
          schedule_id?: string;
          current_appointment_date?: string;
          target_min_date?: string;
          target_max_date?: string;
          ais_email_enc?: string | null;
          ais_password_enc?: string | null;
          ais_session_enc?: string | null;
          proxy_session_id?: string | null;
          checks_last_24h?: number;
          logins_last_24h?: number;
          consecutive_empty_count?: number;
          last_checked_at?: string | null;
          next_check_at?: string | null;
          cooldown_until?: string | null;
          last_verified_date?: string | null;
          pending_slot_date?: string | null;
          pending_slot_time?: string | null;
          pending_asc_date?: string | null;
          pending_asc_time?: string | null;
          pending_expires_at?: string | null;
          mandate_consent_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      radar_events: {
        Row: {
          id: string;
          subscription_id: string;
          event_type: RadarEventType | string;
          payload: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          subscription_id: string;
          event_type: RadarEventType | string;
          payload?: Json;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      group_invites: {
        Row: {
          id: string;
          group_id: string;
          invited_by: string;
          token_hash: string;
          role: "acompanante";
          invited_label: string | null;
          accepted_by: string | null;
          accepted_traveler_id: string | null;
          expires_at: string;
          revoked_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          group_id: string;
          invited_by: string;
          token_hash: string;
          role?: "acompanante";
          invited_label?: string | null;
          accepted_by?: string | null;
          accepted_traveler_id?: string | null;
          expires_at?: string;
          revoked_at?: string | null;
          created_at?: string;
        };
        Update: {
          invited_label?: string | null;
          accepted_by?: string | null;
          accepted_traveler_id?: string | null;
          revoked_at?: string | null;
        };
        Relationships: [];
      };
      agencies: {
        Row: {
          id: string;
          name: string;
          rnt_number: string;
          referral_code: string;
          commission_rate_bps: number;
          brand_accent_hex: string | null;
          status: "active" | "suspended";
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          rnt_number: string;
          referral_code: string;
          commission_rate_bps?: number;
          brand_accent_hex?: string | null;
          status?: "active" | "suspended";
          created_at?: string;
        };
        Update: {
          name?: string;
          brand_accent_hex?: string | null;
          status?: "active" | "suspended";
          commission_rate_bps?: number;
        };
        Relationships: [];
      };
      agency_members: {
        Row: {
          agency_id: string;
          user_id: string;
          role: "owner" | "agent";
          created_at: string;
        };
        Insert: {
          agency_id: string;
          user_id: string;
          role: "owner" | "agent";
          created_at?: string;
        };
        Update: {
          role?: "owner" | "agent";
        };
        Relationships: [];
      };
      agency_commissions: {
        Row: {
          id: string;
          agency_id: string;
          order_id: string;
          group_id: string;
          order_amount_cop: number;
          commission_rate_bps: number;
          commission_cop: number;
          status: "pending" | "approved" | "paid" | "void";
          created_at: string;
        };
        Insert: {
          id?: string;
          agency_id: string;
          order_id: string;
          group_id: string;
          order_amount_cop: number;
          commission_rate_bps: number;
          commission_cop: number;
          status?: "pending" | "approved" | "paid" | "void";
          created_at?: string;
        };
        Update: {
          status?: "pending" | "approved" | "paid" | "void";
        };
        Relationships: [];
      };
      whatsapp_inbound_events: {
        Row: {
          provider_message_id: string;
          from_phone_hash: string;
          payload_type: string;
          action_key: string | null;
          processed_at: string;
        };
        Insert: {
          provider_message_id: string;
          from_phone_hash: string;
          payload_type: string;
          action_key?: string | null;
          processed_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      background_jobs: {
        Row: {
          id: string;
          kind: string;
          payload: Json;
          status: "queued" | "running" | "succeeded" | "failed" | "dead";
          attempts: number;
          max_attempts: number;
          run_after: string;
          locked_until: string | null;
          locked_by: string | null;
          last_error: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          kind: string;
          payload?: Json;
          status?: "queued" | "running" | "succeeded" | "failed" | "dead";
          attempts?: number;
          max_attempts?: number;
          run_after?: string;
          locked_until?: string | null;
          locked_by?: string | null;
          last_error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: "queued" | "running" | "succeeded" | "failed" | "dead";
          attempts?: number;
          run_after?: string;
          locked_until?: string | null;
          locked_by?: string | null;
          last_error?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      rate_limit_buckets: {
        Row: {
          bucket_key: string;
          window_start: string;
          hit_count: number;
        };
        Insert: {
          bucket_key: string;
          window_start: string;
          hit_count?: number;
        };
        Update: {
          window_start?: string;
          hit_count?: number;
        };
        Relationships: [];
      };
      ais_proxy_probes: {
        Row: {
          deployment_id: string;
          claimed_at: string;
          completed_at: string | null;
          ok: boolean | null;
          proxy_configured: boolean | null;
          http_status: number | null;
          csrf_present: boolean | null;
          sign_in_form_present: boolean | null;
          cloudflare_interstitial: boolean | null;
          latency_ms: number | null;
          error_code: string | null;
        };
        Insert: {
          deployment_id: string;
          claimed_at?: string;
          completed_at?: string | null;
          ok?: boolean | null;
          proxy_configured?: boolean | null;
          http_status?: number | null;
          csrf_present?: boolean | null;
          sign_in_form_present?: boolean | null;
          cloudflare_interstitial?: boolean | null;
          latency_ms?: number | null;
          error_code?: string | null;
        };
        Update: {
          completed_at?: string | null;
          ok?: boolean | null;
          proxy_configured?: boolean | null;
          http_status?: number | null;
          csrf_present?: boolean | null;
          sign_in_form_present?: boolean | null;
          cloudflare_interstitial?: boolean | null;
          latency_ms?: number | null;
          error_code?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      group_progress: {
        Row: {
          group_id: string;
          traveler_id: string;
          role: string;
          is_minor: boolean;
          status: ApplicationStatus | null;
          chapters_done: number;
          chapters_total: number;
        };
        Relationships: [];
      };
      revenue_yearly_summary: {
        Row: {
          fiscal_year: number;
          total_cop: number;
          order_count: number;
          uvt_threshold_cop: number;
          pct_of_threshold: number;
          alert_80_reached: boolean;
        };
        Relationships: [];
      };
      group_member_progress: {
        Row: {
          group_id: string;
          traveler_id: string;
          role: string;
          is_minor: boolean;
          display_name: string;
          application_status: string | null;
          completion_percent: number;
          updated_at: string;
        };
        Relationships: [];
      };
      agency_client_progress: {
        Row: {
          agency_id: string;
          group_id: string;
          client_code: string;
          people_count: number;
          stage: string;
          completion_percent: number;
          ds160_paid: boolean;
          radar_status: string;
          attributed_at: string | null;
          last_activity_at: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      is_group_owner: { Args: { p_group_id: string }; Returns: boolean };
      is_group_participant: { Args: { p_group_id: string }; Returns: boolean };
      is_agency_member: { Args: { p_agency_id: string }; Returns: boolean };
      owns_traveler: { Args: { p_traveler_id: string }; Returns: boolean };
      owns_application: { Args: { p_application_id: string }; Returns: boolean };
      mark_order_paid: {
        Args: {
          p_order_id: string;
          p_provider_tx_id: string;
          p_amount_in_cents: number;
          p_raw_event_id: string;
        };
        Returns: string;
      };
      mark_order_review: { Args: { p_order_id: string }; Returns: undefined };
      mark_order_failed: { Args: { p_order_id: string }; Returns: undefined };
      mark_order_refunded: { Args: { p_order_id: string }; Returns: undefined };
      create_or_get_radar_order: {
        Args: { p_group_id: string; p_people_count: number; p_reference: string };
        Returns: Json;
      };
      create_or_get_ds160_order: {
        Args: { p_group_id: string; p_people_count: number; p_amount_cop: number; p_reference: string };
        Returns: Json;
      };
      claim_due_radar_subscriptions: {
        Args: { p_limit: number; p_worker: string; p_lease_seconds: number; p_now?: string };
        Returns: Database["public"]["Tables"]["radar_subscriptions"]["Row"][];
      };
      release_radar_claim: {
        Args: { p_subscription_id: string; p_worker: string };
        Returns: undefined;
      };
      expire_pending_radar_slots: {
        Args: { p_now?: string };
        Returns: number;
      };
      radar_fleet_counts: {
        Args: Record<string, never>;
        Returns: Json;
      };
      count_due_radar_subscriptions: {
        Args: { p_now?: string };
        Returns: number;
      };
      claim_due_messages: {
        Args: {
          p_limit: number;
          p_worker: string;
          p_lease_seconds: number;
          p_now?: string;
          p_priority_only?: boolean;
        };
        Returns: Database["public"]["Tables"]["message_log"]["Row"][];
      };
      claim_background_jobs: {
        Args: { p_limit: number; p_worker: string; p_lease_seconds: number; p_now?: string };
        Returns: Database["public"]["Tables"]["background_jobs"]["Row"][];
      };
      consume_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number; p_now?: string };
        Returns: boolean;
      };
      try_acquire_drain_lease: {
        Args: { p_worker: string; p_lease_seconds: number; p_now?: string };
        Returns: boolean;
      };
      release_drain_lease: {
        Args: { p_worker: string };
        Returns: undefined;
      };
      reopen_unpaid_ds160: {
        Args: { p_application_id: string };
        Returns: {
          id: string;
          traveler_id: string;
          group_id: string;
          schema_id: string;
          schema_version: string;
          answers_enc: string | null;
          axis_words: Json | null;
          status: ApplicationStatus;
          ceac_app_id_enc: string | null;
          previous_application_id: string | null;
          is_second_attempt: boolean;
          ds160_enc: string | null;
          ds160_progress: Json;
          last_activity_at: string;
          interview_reported_at: string | null;
        };
      };
      anonymous_user_has_protected_data: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      list_stale_anonymous_user_ids: {
        Args: { p_before: string; p_limit?: number };
        Returns: { id: string }[];
      };
      transition_application_status: {
        Args: { p_application_id: string; p_from: string; p_to: string };
        Returns: {
          id: string;
          traveler_id: string;
          group_id: string;
          schema_id: string;
          schema_version: string;
          answers_enc: string | null;
          axis_words: Json | null;
          status: ApplicationStatus;
          ceac_app_id_enc: string | null;
          previous_application_id: string | null;
          is_second_attempt: boolean;
          ds160_enc: string | null;
          ds160_progress: Json;
          status_changed_at: string | null;
          interview_reported_at: string | null;
          last_activity_at: string;
          created_at: string;
        };
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

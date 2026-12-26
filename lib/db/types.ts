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
          created_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          phone_enc?: string | null;
          created_at?: string;
        };
        Update: {
          email?: string | null;
          phone_enc?: string | null;
        };
        Relationships: [];
      };
      travel_groups: {
        Row: {
          id: string;
          owner_id: string;
          agency_id: string | null;
          radar_paid_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          agency_id?: string | null;
          radar_paid_at?: string | null;
          created_at?: string;
        };
        Update: {
          agency_id?: string | null;
          radar_paid_at?: string | null;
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
          created_at?: string;
        };
        Update: {
          status?: "queued" | "sent" | "skipped" | "failed" | "unsubscribed";
          scheduled_for?: string | null;
          sent_at?: string | null;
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
    };
    Functions: {
      is_group_owner: { Args: { p_group_id: string }; Returns: boolean };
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

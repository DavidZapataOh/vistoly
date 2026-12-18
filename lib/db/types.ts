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
export type FlagSource = "regla" | "ia";
export type FlagSeverity = "roja" | "ambar";
export type Axis = "arraigo" | "finanzas" | "coherencia" | "plan_viaje";
export type OrderKind = "ds160" | "radar";
export type OrderStatus = "pendiente" | "pagado" | "fallido" | "reembolsado" | "revision";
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
          keep_vault: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          country_origin?: string;
          dek_wrapped?: string | null;
          dek_provider?: DekProvider;
          keep_vault?: boolean;
          created_at?: string;
        };
        Update: {
          country_origin?: string;
          dek_wrapped?: string | null;
          dek_provider?: DekProvider;
          keep_vault?: boolean;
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
          created_at?: string;
        };
        Update: {
          answers_enc?: string | null;
          axis_words?: Json | null;
          status?: ApplicationStatus;
          ceac_app_id_enc?: string | null;
          previous_application_id?: string | null;
          is_second_attempt?: boolean;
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
          created_at?: string;
        };
        Update: {
          status?: OrderStatus;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          order_id: string;
          wompi_tx_id: string;
          status: string;
          amount_in_cents: number;
          raw_event_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          order_id: string;
          wompi_tx_id: string;
          status: string;
          amount_in_cents: number;
          raw_event_id?: string | null;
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
          wompi_tx_id: string;
          status: string;
          checksum: string;
          received_at: string;
        };
        Insert: {
          id?: string;
          wompi_tx_id: string;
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
    };
    Views: Record<string, never>;
    Functions: {
      is_group_owner: { Args: { p_group_id: string }; Returns: boolean };
      owns_traveler: { Args: { p_traveler_id: string }; Returns: boolean };
      owns_application: { Args: { p_application_id: string }; Returns: boolean };
      mark_order_paid: {
        Args: {
          p_order_id: string;
          p_wompi_tx_id: string;
          p_amount_in_cents: number;
          p_raw_event_id: string;
        };
        Returns: string;
      };
      mark_order_review: { Args: { p_order_id: string }; Returns: undefined };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

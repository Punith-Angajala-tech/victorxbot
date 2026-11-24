export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      account_configurations: {
        Row: {
          account_type: string
          created_at: string
          daily_loss_limit_pct: number | null
          daily_loss_limit_usd: number | null
          daily_profit_limit_pct: number | null
          daily_profit_limit_usd: number | null
          daily_trade_limit: number | null
          reference_balance: number | null
          risk_ratio: number
          target_balance: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          account_type: string
          created_at?: string
          daily_loss_limit_pct?: number | null
          daily_loss_limit_usd?: number | null
          daily_profit_limit_pct?: number | null
          daily_profit_limit_usd?: number | null
          daily_trade_limit?: number | null
          reference_balance?: number | null
          risk_ratio: number
          target_balance?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          account_type?: string
          created_at?: string
          daily_loss_limit_pct?: number | null
          daily_loss_limit_usd?: number | null
          daily_profit_limit_pct?: number | null
          daily_profit_limit_usd?: number | null
          daily_trade_limit?: number | null
          reference_balance?: number | null
          risk_ratio?: number
          target_balance?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_configurations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      account_wallets: {
        Row: {
          account_type: string
          created_at: string
          current_balance: number
          starting_balance: number
          updated_at: string
          user_id: string
        }
        Insert: {
          account_type: string
          created_at?: string
          current_balance: number
          starting_balance: number
          updated_at?: string
          user_id: string
        }
        Update: {
          account_type?: string
          created_at?: string
          current_balance?: number
          starting_balance?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_wallets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      analysis_schedule_runs: {
        Row: {
          created_at: string
          execution_id: string | null
          finished_at: string | null
          id: string
          missed_intervals: number
          reason: string | null
          scheduled_for: string | null
          started_at: string
          status: string
          trigger_kind: string
          user_id: string
        }
        Insert: {
          created_at?: string
          execution_id?: string | null
          finished_at?: string | null
          id?: string
          missed_intervals?: number
          reason?: string | null
          scheduled_for?: string | null
          started_at?: string
          status: string
          trigger_kind: string
          user_id: string
        }
        Update: {
          created_at?: string
          execution_id?: string | null
          finished_at?: string | null
          id?: string
          missed_intervals?: number
          reason?: string | null
          scheduled_for?: string | null
          started_at?: string
          status?: string
          trigger_kind?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "analysis_schedule_runs_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "pipeline_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      email_notification_preferences: {
        Row: {
          export_notifications: boolean
          outcome_confirmations: boolean
          settings_updates: boolean
          updated_at: string
          user_id: string
          wallet_activity: boolean
          wallet_updates: boolean
        }
        Insert: {
          export_notifications?: boolean
          outcome_confirmations?: boolean
          settings_updates?: boolean
          updated_at?: string
          user_id: string
          wallet_activity?: boolean
          wallet_updates?: boolean
        }
        Update: {
          export_notifications?: boolean
          outcome_confirmations?: boolean
          settings_updates?: boolean
          updated_at?: string
          user_id?: string
          wallet_activity?: boolean
          wallet_updates?: boolean
        }
        Relationships: []
      }
      email_otp_challenges: {
        Row: {
          attempts: number
          code_hash: string | null
          consumed_at: string | null
          created_at: string
          deliverable: boolean
          email: string
          expires_at: string
          id: string
          invalidated_at: string | null
          max_attempts: number
          purpose: string
          requester_hash: string | null
        }
        Insert: {
          attempts?: number
          code_hash?: string | null
          consumed_at?: string | null
          created_at?: string
          deliverable?: boolean
          email: string
          expires_at: string
          id?: string
          invalidated_at?: string | null
          max_attempts: number
          purpose: string
          requester_hash?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string | null
          consumed_at?: string | null
          created_at?: string
          deliverable?: boolean
          email?: string
          expires_at?: string
          id?: string
          invalidated_at?: string | null
          max_attempts?: number
          purpose?: string
          requester_hash?: string | null
        }
        Relationships: []
      }
      email_outbox: {
        Row: {
          attempts: number
          event_id: string
          event_type: string
          failed_at: string | null
          gmail_message_id: string | null
          id: string
          idempotency_key: string
          last_error: string | null
          next_attempt_at: string | null
          payload: Json
          queued_at: string
          recipient_email: string
          retryable: boolean
          sending_at: string | null
          sent_at: string | null
          status: string
          subject: string
          template_key: string
          template_version: number
          updated_at: string
          user_id: string | null
        }
        Insert: {
          attempts?: number
          event_id?: string
          event_type: string
          failed_at?: string | null
          gmail_message_id?: string | null
          id?: string
          idempotency_key: string
          last_error?: string | null
          next_attempt_at?: string | null
          payload?: Json
          queued_at?: string
          recipient_email: string
          retryable?: boolean
          sending_at?: string | null
          sent_at?: string | null
          status?: string
          subject: string
          template_key: string
          template_version: number
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          attempts?: number
          event_id?: string
          event_type?: string
          failed_at?: string | null
          gmail_message_id?: string | null
          id?: string
          idempotency_key?: string
          last_error?: string | null
          next_attempt_at?: string | null
          payload?: Json
          queued_at?: string
          recipient_email?: string
          retryable?: boolean
          sending_at?: string | null
          sent_at?: string | null
          status?: string
          subject?: string
          template_key?: string
          template_version?: number
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      email_verification_tokens: {
        Row: {
          created_at: string
          email: string
          expires_at: string
          id: string
          purpose: string
          token_hash: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          email: string
          expires_at: string
          id?: string
          purpose: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          purpose?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: []
      }
      natasha_conversations: {
        Row: {
          created_at: string
          last_request_at: string | null
          messages: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          last_request_at?: string | null
          messages?: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          last_request_at?: string | null
          messages?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pipeline_executions: {
        Row: {
          config_version: string
          created_at: string
          data_provenance: string
          dependency_status: Json
          duration_ms: number | null
          execution_key: string
          failure_reasons: string[]
          finished_at: string | null
          id: string
          result_signal_id: string | null
          retry_eligible: boolean
          stage_results: Json
          started_at: string
          status: string
          user_id: string
        }
        Insert: {
          config_version: string
          created_at?: string
          data_provenance: string
          dependency_status?: Json
          duration_ms?: number | null
          execution_key: string
          failure_reasons?: string[]
          finished_at?: string | null
          id?: string
          result_signal_id?: string | null
          retry_eligible?: boolean
          stage_results?: Json
          started_at?: string
          status: string
          user_id: string
        }
        Update: {
          config_version?: string
          created_at?: string
          data_provenance?: string
          dependency_status?: Json
          duration_ms?: number | null
          execution_key?: string
          failure_reasons?: string[]
          finished_at?: string | null
          id?: string
          result_signal_id?: string | null
          retry_eligible?: boolean
          stage_results?: Json
          started_at?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pipeline_executions_result_signal_id_fkey"
            columns: ["result_signal_id"]
            isOneToOne: false
            referencedRelation: "signal_records"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_id: string
          created_at: string
          user_id: string
        }
        Insert: {
          account_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          account_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      scheduler_state: {
        Row: {
          cooldown_seconds: number
          enabled: boolean
          interval_seconds: number
          last_analysis_at: string | null
          next_analysis_at: string | null
          notifications_enabled: boolean
          outside_session_policy: string
          paused_reason: string | null
          scheduler_status: string
          session_end_minute: number
          session_start_minute: number
          timezone: string
          updated_at: string
          user_id: string
        }
        Insert: {
          cooldown_seconds?: number
          enabled?: boolean
          interval_seconds?: number
          last_analysis_at?: string | null
          next_analysis_at?: string | null
          notifications_enabled?: boolean
          outside_session_policy?: string
          paused_reason?: string | null
          scheduler_status?: string
          session_end_minute?: number
          session_start_minute?: number
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cooldown_seconds?: number
          enabled?: boolean
          interval_seconds?: number
          last_analysis_at?: string | null
          next_analysis_at?: string | null
          notifications_enabled?: boolean
          outside_session_policy?: string
          paused_reason?: string | null
          scheduler_status?: string
          session_end_minute?: number
          session_start_minute?: number
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      signal_idempotency_records: {
        Row: {
          created_at: string
          entity_id: string | null
          entity_kind: string
          expires_at: string | null
          id: string
          idempotency_key: string
          user_id: string
        }
        Insert: {
          created_at?: string
          entity_id?: string | null
          entity_kind: string
          expires_at?: string | null
          id?: string
          idempotency_key: string
          user_id: string
        }
        Update: {
          created_at?: string
          entity_id?: string | null
          entity_kind?: string
          expires_at?: string | null
          id?: string
          idempotency_key?: string
          user_id?: string
        }
        Relationships: []
      }
      signal_lifecycle_events: {
        Row: {
          created_at: string
          id: string
          market_data_ref: Json
          monitoring_key: string | null
          new_status: string
          occurred_at: string
          previous_status: string | null
          reason: string
          signal_id: string
          triggering_event: string
          user_id: string
          validation_ref: Json
        }
        Insert: {
          created_at?: string
          id?: string
          market_data_ref?: Json
          monitoring_key?: string | null
          new_status: string
          occurred_at?: string
          previous_status?: string | null
          reason: string
          signal_id: string
          triggering_event: string
          user_id: string
          validation_ref?: Json
        }
        Update: {
          created_at?: string
          id?: string
          market_data_ref?: Json
          monitoring_key?: string | null
          new_status?: string
          occurred_at?: string
          previous_status?: string | null
          reason?: string
          signal_id?: string
          triggering_event?: string
          user_id?: string
          validation_ref?: Json
        }
        Relationships: [
          {
            foreignKeyName: "signal_lifecycle_events_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signal_records"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_monitoring_snapshots: {
        Row: {
          captured_at: string
          created_at: string
          data_fresh: boolean
          detected_condition: string | null
          id: string
          market_data_ref: Json
          monitor_state: string
          reference_price: number | null
          signal_id: string
          user_id: string
        }
        Insert: {
          captured_at?: string
          created_at?: string
          data_fresh: boolean
          detected_condition?: string | null
          id?: string
          market_data_ref?: Json
          monitor_state: string
          reference_price?: number | null
          signal_id: string
          user_id: string
        }
        Update: {
          captured_at?: string
          created_at?: string
          data_fresh?: boolean
          detected_condition?: string | null
          id?: string
          market_data_ref?: Json
          monitor_state?: string
          reference_price?: number | null
          signal_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_monitoring_snapshots_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signal_records"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_notifications: {
        Row: {
          body: string
          created_at: string
          event_id: string
          id: string
          notification_type: string
          priority: string
          read_at: string | null
          signal_id: string | null
          title: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          event_id: string
          id?: string
          notification_type: string
          priority: string
          read_at?: string | null
          signal_id?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          event_id?: string
          id?: string
          notification_type?: string
          priority?: string
          read_at?: string | null
          signal_id?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_notifications_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signal_records"
            referencedColumns: ["id"]
          },
        ]
      }
      signal_outcome_events: {
        Row: {
          amendment_reason: string | null
          event_type: string
          id: string
          new_outcome: Json
          occurred_at: string
          previous_outcome: Json | null
          revision: number
          signal_id: string
          user_id: string
        }
        Insert: {
          amendment_reason?: string | null
          event_type: string
          id?: string
          new_outcome: Json
          occurred_at?: string
          previous_outcome?: Json | null
          revision: number
          signal_id: string
          user_id: string
        }
        Update: {
          amendment_reason?: string | null
          event_type?: string
          id?: string
          new_outcome?: Json
          occurred_at?: string
          previous_outcome?: Json | null
          revision?: number
          signal_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_outcome_events_user_id_signal_id_fkey"
            columns: ["user_id", "signal_id"]
            isOneToOne: false
            referencedRelation: "signal_outcomes"
            referencedColumns: ["user_id", "signal_id"]
          },
        ]
      }
      signal_outcomes: {
        Row: {
          notes: string | null
          outcome: string
          outcome_at: string
          revision: number
          signal_id: string
          simulated_pnl: number
          sl_hit: boolean | null
          tp1_hit: boolean | null
          tp2_hit: boolean | null
          updated_at: string
          user_id: string
        }
        Insert: {
          notes?: string | null
          outcome: string
          outcome_at?: string
          revision?: number
          signal_id: string
          simulated_pnl?: number
          sl_hit?: boolean | null
          tp1_hit?: boolean | null
          tp2_hit?: boolean | null
          updated_at?: string
          user_id: string
        }
        Update: {
          notes?: string | null
          outcome?: string
          outcome_at?: string
          revision?: number
          signal_id?: string
          simulated_pnl?: number
          sl_hit?: boolean | null
          tp1_hit?: boolean | null
          tp2_hit?: boolean | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "signal_outcomes_user_id_signal_id_fkey"
            columns: ["user_id", "signal_id"]
            isOneToOne: true
            referencedRelation: "user_signal_actions"
            referencedColumns: ["user_id", "signal_id"]
          },
        ]
      }
      signal_records: {
        Row: {
          analysis_at: string
          analytical_score: number
          created_at: string
          current_status: string
          data_instrument: string
          dedupe_key: string
          direction: string
          entry_zone: Json | null
          expires_at: string | null
          id: string
          instrument: string
          invalidation_level: number | null
          market_regime: string
          payload: Json
          provenance: string
          reference_price: number | null
          source: string
          strategy_version: string
          targets: Json
          timeframe: string
          updated_at: string
          user_id: string
          validation_report_id: string | null
          validation_status: string
        }
        Insert: {
          analysis_at: string
          analytical_score: number
          created_at?: string
          current_status?: string
          data_instrument: string
          dedupe_key: string
          direction: string
          entry_zone?: Json | null
          expires_at?: string | null
          id?: string
          instrument: string
          invalidation_level?: number | null
          market_regime: string
          payload?: Json
          provenance: string
          reference_price?: number | null
          source: string
          strategy_version: string
          targets?: Json
          timeframe?: string
          updated_at?: string
          user_id: string
          validation_report_id?: string | null
          validation_status: string
        }
        Update: {
          analysis_at?: string
          analytical_score?: number
          created_at?: string
          current_status?: string
          data_instrument?: string
          dedupe_key?: string
          direction?: string
          entry_zone?: Json | null
          expires_at?: string | null
          id?: string
          instrument?: string
          invalidation_level?: number | null
          market_regime?: string
          payload?: Json
          provenance?: string
          reference_price?: number | null
          source?: string
          strategy_version?: string
          targets?: Json
          timeframe?: string
          updated_at?: string
          user_id?: string
          validation_report_id?: string | null
          validation_status?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_signal_actions: {
        Row: {
          action: string
          selected_at: string
          signal_id: string
          user_id: string
        }
        Insert: {
          action: string
          selected_at?: string
          signal_id: string
          user_id: string
        }
        Update: {
          action?: string
          selected_at?: string
          signal_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_signal_actions_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signal_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_signal_actions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      wallet_ledger: {
        Row: {
          calculation_details: Json
          created_at: string
          entry_kind: string
          id: string
          idempotency_key: string
          new_balance: number
          outcome_status: string
          previous_balance: number
          recorded_pnl: number
          signal_id: string | null
          user_id: string
        }
        Insert: {
          calculation_details?: Json
          created_at?: string
          entry_kind: string
          id?: string
          idempotency_key: string
          new_balance: number
          outcome_status: string
          previous_balance: number
          recorded_pnl: number
          signal_id?: string | null
          user_id: string
        }
        Update: {
          calculation_details?: Json
          created_at?: string
          entry_kind?: string
          id?: string
          idempotency_key?: string
          new_balance?: number
          outcome_status?: string
          previous_balance?: number
          recorded_pnl?: number
          signal_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_ledger_signal_id_fkey"
            columns: ["signal_id"]
            isOneToOne: false
            referencedRelation: "signal_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wallet_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      begin_pipeline_execution: {
        Args: {
          p_config_version: string
          p_data_provenance: string
          p_execution_key: string
        }
        Returns: Json
      }
      begin_pipeline_execution_secure: {
        Args: {
          p_config_version: string
          p_data_provenance: string
          p_execution_key: string
          p_user_id: string
        }
        Returns: Json
      }
      claim_email_outbox: {
        Args: { p_id: string }
        Returns: {
          attempts: number
          event_id: string
          event_type: string
          failed_at: string | null
          gmail_message_id: string | null
          id: string
          idempotency_key: string
          last_error: string | null
          next_attempt_at: string | null
          payload: Json
          queued_at: string
          recipient_email: string
          retryable: boolean
          sending_at: string | null
          sent_at: string | null
          status: string
          subject: string
          template_key: string
          template_version: number
          updated_at: string
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "email_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_natasha_request_slot: { Args: never; Returns: boolean }
      consume_email_verification_token: {
        Args: { p_purpose: string; p_token_hash: string }
        Returns: string
      }
      create_signal_record: { Args: { p_record: Json }; Returns: Json }
      create_signal_record_secure: {
        Args: { p_record: Json; p_user_id: string }
        Returns: Json
      }
      find_auth_user_id_by_email: { Args: { p_email: string }; Returns: string }
      finish_pipeline_execution: {
        Args: {
          p_dependency_status: Json
          p_execution_id: string
          p_failure_reasons: string[]
          p_result_signal_id?: string
          p_retry_eligible: boolean
          p_stage_results: Json
          p_status: string
        }
        Returns: Json
      }
      finish_pipeline_execution_secure: {
        Args: {
          p_dependency_status: Json
          p_execution_id: string
          p_failure_reasons: string[]
          p_result_signal_id?: string
          p_retry_eligible: boolean
          p_stage_results: Json
          p_status: string
          p_user_id: string
        }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      record_signal_monitoring_update: {
        Args: {
          p_market_data_ref?: Json
          p_reason: string
          p_signal_id: string
          p_triggering_event: string
          p_validation_ref?: Json
        }
        Returns: Json
      }
      record_signal_monitoring_update_secure: {
        Args: {
          p_market_data_ref?: Json
          p_monitoring_key: string
          p_reason: string
          p_signal_id: string
          p_triggering_event: string
          p_user_id: string
          p_validation_ref?: Json
        }
        Returns: Json
      }
      record_signal_outcome: {
        Args: {
          p_amendment_reason?: string
          p_notes: string
          p_outcome: string
          p_outcome_at: string
          p_signal_id: string
          p_simulated_pnl: number
          p_sl_hit: boolean
          p_tp1_hit: boolean
          p_tp2_hit: boolean
        }
        Returns: Json
      }
      record_signal_outcome_json: { Args: { p_input: Json }; Returns: Json }
      record_user_signal_action: {
        Args: { p_action: string; p_signal_id: string }
        Returns: Json
      }
      save_account_configuration: {
        Args: {
          p_account_type: string
          p_daily_loss_limit_pct: number
          p_daily_loss_limit_usd: number
          p_daily_profit_limit_pct: number
          p_daily_profit_limit_usd: number
          p_daily_trade_limit: number
          p_reference_balance: number
          p_risk_ratio: number
          p_target_balance: number
        }
        Returns: Json
      }
      save_account_configuration_json: {
        Args: { p_config: Json }
        Returns: Json
      }
      transition_signal: {
        Args: {
          p_market_data_ref?: Json
          p_new_status: string
          p_reason: string
          p_signal_id: string
          p_triggering_event: string
          p_validation_ref?: Json
        }
        Returns: Json
      }
      transition_signal_secure: {
        Args: {
          p_market_data_ref?: Json
          p_new_status: string
          p_reason: string
          p_signal_id: string
          p_triggering_event: string
          p_user_id: string
          p_validation_ref?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const

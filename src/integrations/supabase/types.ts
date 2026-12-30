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
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      builder_applications: {
        Row: {
          contact_email: string | null
          created_at: string
          crew_members: string | null
          crew_needs: string | null
          crew_status: string
          decision_message: string | null
          first_offer: string | null
          focus_skills: string[]
          hours_per_week: number | null
          id: string
          links: string | null
          listening_so_far: string | null
          membership_fee_ack: boolean
          path: string
          problem: string
          revenue_share_ack: boolean
          review_note: string | null
          reviewed_at: string | null
          reviewer_id: string | null
          status: Database["public"]["Enums"]["builder_application_status"]
          strengths: string
          submitted_at: string
          teach_topic: string | null
          terms_id: number | null
          updated_at: string
          user_id: string
          venture_stage: string
          who_you_serve: string
          will_teach: boolean
        }
        Insert: {
          contact_email?: string | null
          created_at?: string
          crew_members?: string | null
          crew_needs?: string | null
          crew_status?: string
          decision_message?: string | null
          first_offer?: string | null
          focus_skills?: string[]
          hours_per_week?: number | null
          id?: string
          links?: string | null
          listening_so_far?: string | null
          membership_fee_ack?: boolean
          path?: string
          problem: string
          revenue_share_ack?: boolean
          review_note?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          status?: Database["public"]["Enums"]["builder_application_status"]
          strengths: string
          submitted_at?: string
          teach_topic?: string | null
          terms_id?: number | null
          updated_at?: string
          user_id: string
          venture_stage?: string
          who_you_serve: string
          will_teach?: boolean
        }
        Update: {
          contact_email?: string | null
          created_at?: string
          crew_members?: string | null
          crew_needs?: string | null
          crew_status?: string
          decision_message?: string | null
          first_offer?: string | null
          focus_skills?: string[]
          hours_per_week?: number | null
          id?: string
          links?: string | null
          listening_so_far?: string | null
          membership_fee_ack?: boolean
          path?: string
          problem?: string
          revenue_share_ack?: boolean
          review_note?: string | null
          reviewed_at?: string | null
          reviewer_id?: string | null
          status?: Database["public"]["Enums"]["builder_application_status"]
          strengths?: string
          submitted_at?: string
          teach_topic?: string | null
          terms_id?: number | null
          updated_at?: string
          user_id?: string
          venture_stage?: string
          who_you_serve?: string
          will_teach?: boolean
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          invite_id: string | null
          is_question: boolean
          kind: string
          last_reply_at: string | null
          mentions: string[]
          parent_id: string | null
          reply_count: number
          room_id: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          invite_id?: string | null
          is_question?: boolean
          kind?: string
          last_reply_at?: string | null
          mentions?: string[]
          parent_id?: string | null
          reply_count?: number
          room_id: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          invite_id?: string | null
          is_question?: boolean
          kind?: string
          last_reply_at?: string | null
          mentions?: string[]
          parent_id?: string | null
          reply_count?: number
          room_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "chat_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_rooms: {
        Row: {
          archived_at: string | null
          created_at: string
          description: string | null
          direct_key: string | null
          event_id: string | null
          icon: string | null
          id: string
          kind: string
          name: string
          slug: string
          sort_order: number
          team_id: string | null
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          description?: string | null
          direct_key?: string | null
          event_id?: string | null
          icon?: string | null
          id?: string
          kind?: string
          name: string
          slug: string
          sort_order?: number
          team_id?: string | null
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          description?: string | null
          direct_key?: string | null
          event_id?: string | null
          icon?: string | null
          id?: string
          kind?: string
          name?: string
          slug?: string
          sort_order?: number
          team_id?: string | null
        }
        Relationships: []
      }
      chat_reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_reads: {
        Row: {
          last_read_at: string
          room_id: string
          user_id: string
        }
        Insert: {
          last_read_at?: string
          room_id: string
          user_id: string
        }
        Update: {
          last_read_at?: string
          room_id?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_room_members: {
        Row: {
          created_at: string
          room_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          room_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          room_id?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        Insert: {
          blocked_id: string
          blocker_id?: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: []
      }
      chat_invites: {
        Row: {
          created_at: string
          from_user: string
          id: string
          kind: string
          note: string | null
          reasons: string[]
          responded_at: string | null
          room_id: string | null
          status: string
          team_id: string | null
          to_user: string
        }
        Insert: {
          created_at?: string
          from_user: string
          id?: string
          kind: string
          note?: string | null
          reasons?: string[]
          responded_at?: string | null
          room_id?: string | null
          status?: string
          team_id?: string | null
          to_user: string
        }
        Update: {
          created_at?: string
          from_user?: string
          id?: string
          kind?: string
          note?: string | null
          reasons?: string[]
          responded_at?: string | null
          room_id?: string | null
          status?: string
          team_id?: string | null
          to_user?: string
        }
        Relationships: []
      }
      chat_message_reports: {
        Row: {
          author_id: string | null
          body_snapshot: string
          created_at: string
          handled_at: string | null
          handled_by: string | null
          id: string
          message_id: string | null
          note: string | null
          reason: string
          reporter_id: string
          room_name: string | null
          status: string
        }
        Insert: {
          author_id?: string | null
          body_snapshot: string
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message_id?: string | null
          note?: string | null
          reason: string
          reporter_id: string
          room_name?: string | null
          status?: string
        }
        Update: {
          author_id?: string | null
          body_snapshot?: string
          created_at?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message_id?: string | null
          note?: string | null
          reason?: string
          reporter_id?: string
          room_name?: string | null
          status?: string
        }
        Relationships: []
      }
      contribution_events: {
        Row: {
          created_at: string
          from_user: string | null
          id: string
          kind: string
          note: string | null
          ref_message_id: string | null
          user_id: string
          value: string
        }
        Insert: {
          created_at?: string
          from_user?: string | null
          id?: string
          kind: string
          note?: string | null
          ref_message_id?: string | null
          user_id: string
          value: string
        }
        Update: {
          created_at?: string
          from_user?: string | null
          id?: string
          kind?: string
          note?: string | null
          ref_message_id?: string | null
          user_id?: string
          value?: string
        }
        Relationships: []
      }
      community_event_attendees: {
        Row: {
          created_at: string
          event_id: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          event_id: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          event_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_event_attendees_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "community_events"
            referencedColumns: ["id"]
          },
        ]
      }
      community_events: {
        Row: {
          created_at: string
          address: string | null
          capacity: number | null
          guests_per_member: number
          location_kind: string
          remind_1d: boolean
          remind_2h: boolean
          seed_activity_id: string | null
          series_id: string | null
          updated_at: string
          created_by: string | null
          description: string | null
          ends_at: string | null
          id: string
          kind: string
          location_url: string | null
          starts_at: string
          team_id: string | null
          title: string
        }
        Insert: {
          created_at?: string
          address?: string | null
          capacity?: number | null
          guests_per_member?: number
          location_kind?: string
          remind_1d?: boolean
          remind_2h?: boolean
          seed_activity_id?: string | null
          series_id?: string | null
          updated_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          kind?: string
          location_url?: string | null
          starts_at: string
          team_id?: string | null
          title: string
        }
        Update: {
          created_at?: string
          address?: string | null
          capacity?: number | null
          guests_per_member?: number
          location_kind?: string
          remind_1d?: boolean
          remind_2h?: boolean
          seed_activity_id?: string | null
          series_id?: string | null
          updated_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          id?: string
          kind?: string
          location_url?: string | null
          starts_at?: string
          team_id?: string | null
          title?: string
        }
        Relationships: []
      }
      event_comments: {
        Row: {
          body: string
          created_at: string
          event_id: string
          id: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          event_id: string
          id?: string
          user_id?: string
        }
        Update: {
          body?: string
          created_at?: string
          event_id?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_comments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "community_events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_guests: {
        Row: {
          created_at: string
          email: string
          event_id: string
          id: string
          invited_by: string
          name: string
          note: string | null
          responded_at: string | null
          status: string
          token_hash: string
        }
        Insert: {
          created_at?: string
          email: string
          event_id: string
          id?: string
          invited_by: string
          name: string
          note?: string | null
          responded_at?: string | null
          status?: string
          token_hash: string
        }
        Update: {
          created_at?: string
          email?: string
          event_id?: string
          id?: string
          invited_by?: string
          name?: string
          note?: string | null
          responded_at?: string | null
          status?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_guests_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "community_events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_hosts: {
        Row: {
          granted_at: string
          granted_by: string | null
          user_id: string
        }
        Insert: {
          granted_at?: string
          granted_by?: string | null
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          kind: string
          link: string | null
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          kind: string
          link?: string | null
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          kind?: string
          link?: string | null
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      work_group_invitations: {
        Row: {
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          name: string
          note: string | null
          responded_at: string | null
          status: string
          team_id: string
          token_hash: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          name: string
          note?: string | null
          responded_at?: string | null
          status?: string
          team_id: string
          token_hash?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          name?: string
          note?: string | null
          responded_at?: string | null
          status?: string
          team_id?: string
          token_hash?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      hub_announcements: {
        Row: {
          body: string
          created_at: string
          created_by: string
          id: string
          image_alt: string | null
          image_url: string | null
          link_label: string | null
          link_url: string | null
          pinned: boolean
          title: string
          updated_at: string
        }
        Insert: {
          body: string
          created_at?: string
          created_by?: string
          id?: string
          image_alt?: string | null
          image_url?: string | null
          link_label?: string | null
          link_url?: string | null
          pinned?: boolean
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string
          id?: string
          image_alt?: string | null
          image_url?: string | null
          link_label?: string | null
          link_url?: string | null
          pinned?: boolean
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      community_recordings: {
        Row: {
          created_at: string
          created_by: string | null
          duration_label: string | null
          id: string
          recorded_on: string
          title: string
          video_url: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          duration_label?: string | null
          id?: string
          recorded_on?: string
          title: string
          video_url: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          duration_label?: string | null
          id?: string
          recorded_on?: string
          title?: string
          video_url?: string
        }
        Relationships: []
      }
      community_team_members: {
        Row: {
          created_at: string
          role: string
          team_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          role?: string
          team_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: string
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "community_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      community_teams: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          join_mode: string
          kind: string
          name: string
          skills: string[]
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          join_mode?: string
          kind?: string
          name: string
          skills?: string[]
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          join_mode?: string
          kind?: string
          name?: string
          skills?: string[]
        }
        Relationships: []
      }
      connection_requests: {
        Row: {
          created_at: string
          from_user_id: string
          id: string
          message: string | null
          status: Database["public"]["Enums"]["connection_request_status"]
          to_legacy_id: string | null
          to_user_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          from_user_id: string
          id?: string
          message?: string | null
          status?: Database["public"]["Enums"]["connection_request_status"]
          to_legacy_id?: string | null
          to_user_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          from_user_id?: string
          id?: string
          message?: string | null
          status?: Database["public"]["Enums"]["connection_request_status"]
          to_legacy_id?: string | null
          to_user_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "connection_requests_to_legacy_id_fkey"
            columns: ["to_legacy_id"]
            isOneToOne: false
            referencedRelation: "legacy_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "connection_requests_to_legacy_id_fkey"
            columns: ["to_legacy_id"]
            isOneToOne: false
            referencedRelation: "public_legacy_members"
            referencedColumns: ["id"]
          },
        ]
      }
      hub_visits: {
        Row: {
          last_visit_at: string
          user_id: string
        }
        Insert: {
          last_visit_at?: string
          user_id: string
        }
        Update: {
          last_visit_at?: string
          user_id?: string
        }
        Relationships: []
      }
      legacy_members: {
        Row: {
          avatar_url: string | null
          bio: string | null
          created_at: string
          display_name: string | null
          email: string | null
          first_name: string | null
          headline: string | null
          id: string
          join_date: string | null
          last_name: string | null
          location_city: string | null
          location_country: string | null
          member_type: Database["public"]["Enums"]["member_type"][] | null
          referral_count: number
          referrer_email: string | null
          referrer_name: string | null
        }
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          first_name?: string | null
          headline?: string | null
          id?: string
          join_date?: string | null
          last_name?: string | null
          location_city?: string | null
          location_country?: string | null
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          referral_count?: number
          referrer_email?: string | null
          referrer_name?: string | null
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          first_name?: string | null
          headline?: string | null
          id?: string
          join_date?: string | null
          last_name?: string | null
          location_city?: string | null
          location_country?: string | null
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          referral_count?: number
          referrer_email?: string | null
          referrer_name?: string | null
        }
        Relationships: []
      }
      library_attachments: {
        Row: {
          created_at: string
          height: number | null
          id: string
          mime_type: string | null
          original_url: string | null
          post_id: string
          size_bytes: number | null
          storage_path: string
          width: number | null
        }
        Insert: {
          created_at?: string
          height?: number | null
          id?: string
          mime_type?: string | null
          original_url?: string | null
          post_id: string
          size_bytes?: number | null
          storage_path: string
          width?: number | null
        }
        Update: {
          created_at?: string
          height?: number | null
          id?: string
          mime_type?: string | null
          original_url?: string | null
          post_id?: string
          size_bytes?: number | null
          storage_path?: string
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "library_attachments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "library_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      library_categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          slug: string
          sort_order: number
          source_id: string | null
          source_url: string | null
          topic_count: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          slug: string
          sort_order?: number
          source_id?: string | null
          source_url?: string | null
          topic_count?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          slug?: string
          sort_order?: number
          source_id?: string | null
          source_url?: string | null
          topic_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      library_posts: {
        Row: {
          author_avatar_url: string | null
          author_display_name: string | null
          body_html: string | null
          body_text: string | null
          created_at: string
          id: string
          parent_post_id: string | null
          source_created_at: string | null
          source_id: string | null
          source_url: string | null
          topic_id: string
          updated_at: string
        }
        Insert: {
          author_avatar_url?: string | null
          author_display_name?: string | null
          body_html?: string | null
          body_text?: string | null
          created_at?: string
          id?: string
          parent_post_id?: string | null
          source_created_at?: string | null
          source_id?: string | null
          source_url?: string | null
          topic_id: string
          updated_at?: string
        }
        Update: {
          author_avatar_url?: string | null
          author_display_name?: string | null
          body_html?: string | null
          body_text?: string | null
          created_at?: string
          id?: string
          parent_post_id?: string | null
          source_created_at?: string | null
          source_id?: string | null
          source_url?: string | null
          topic_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_posts_parent_post_id_fkey"
            columns: ["parent_post_id"]
            isOneToOne: false
            referencedRelation: "library_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_posts_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "library_topics"
            referencedColumns: ["id"]
          },
        ]
      }
      library_topics: {
        Row: {
          author_avatar_url: string | null
          author_display_name: string | null
          category_id: string
          created_at: string
          id: string
          last_activity_at: string | null
          post_count: number
          slug: string
          source_created_at: string | null
          source_id: string | null
          source_url: string | null
          title: string
          updated_at: string
        }
        Insert: {
          author_avatar_url?: string | null
          author_display_name?: string | null
          category_id: string
          created_at?: string
          id?: string
          last_activity_at?: string | null
          post_count?: number
          slug: string
          source_created_at?: string | null
          source_id?: string | null
          source_url?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          author_avatar_url?: string | null
          author_display_name?: string | null
          category_id?: string
          created_at?: string
          id?: string
          last_activity_at?: string | null
          post_count?: number
          slug?: string
          source_created_at?: string | null
          source_id?: string | null
          source_url?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_topics_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "library_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      member_activities: {
        Row: {
          activity_type: Database["public"]["Enums"]["activity_type"]
          completed_at: string
          created_at: string
          description: string | null
          id: string
          title: string
          user_id: string
        }
        Insert: {
          activity_type: Database["public"]["Enums"]["activity_type"]
          completed_at?: string
          created_at?: string
          description?: string | null
          id?: string
          title: string
          user_id: string
        }
        Update: {
          activity_type?: Database["public"]["Enums"]["activity_type"]
          completed_at?: string
          created_at?: string
          description?: string | null
          id?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      member_interests: {
        Row: {
          category: Database["public"]["Enums"]["interest_category"]
          created_at: string
          id: string
          interest: string
          user_id: string
        }
        Insert: {
          category?: Database["public"]["Enums"]["interest_category"]
          created_at?: string
          id?: string
          interest: string
          user_id: string
        }
        Update: {
          category?: Database["public"]["Enums"]["interest_category"]
          created_at?: string
          id?: string
          interest?: string
          user_id?: string
        }
        Relationships: []
      }
      member_work: {
        Row: {
          created_at: string
          description: string | null
          end_date: string | null
          id: string
          is_current: boolean
          organization_domain: string | null
          organization_name: string
          role_title: string | null
          start_date: string | null
          updated_at: string
          user_id: string
          work_type: Database["public"]["Enums"]["work_type"]
        }
        Insert: {
          created_at?: string
          description?: string | null
          end_date?: string | null
          id?: string
          is_current?: boolean
          organization_domain?: string | null
          organization_name: string
          role_title?: string | null
          start_date?: string | null
          updated_at?: string
          user_id: string
          work_type: Database["public"]["Enums"]["work_type"]
        }
        Update: {
          created_at?: string
          description?: string | null
          end_date?: string | null
          id?: string
          is_current?: boolean
          organization_domain?: string | null
          organization_name?: string
          role_title?: string | null
          start_date?: string | null
          updated_at?: string
          user_id?: string
          work_type?: Database["public"]["Enums"]["work_type"]
        }
        Relationships: []
      }
      profiles: {
        Row: {
          goals: string[]
          offers: string[]
          seeking: string[]
          here_for: string[]
          matching_opt_in: boolean
          matching_opt_in_at: string | null
          growing_skills: string[]
          contribute_activities: string[]
          contribute_note: string | null
          help_ways: string[]
          welcome_answered_at: string | null
          avatar_url: string | null
          bio: string | null
          builder_since: string | null
          created_at: string
          display_name: string | null
          first_name: string | null
          full_name: string | null
          headline: string | null
          id: string
          join_date: string | null
          languages: string[] | null
          last_name: string | null
          linkedin_url: string | null
          location_city: string | null
          location_country: string | null
          looking_for: string | null
          membership_tier: Database["public"]["Enums"]["membership_tier"]
          member_type: Database["public"]["Enums"]["member_type"][] | null
          mission_statement: string | null
          offering: string | null
          onboarding_completed: boolean
          phone: string | null
          referral_count: number
          referrer_email: string | null
          referrer_name: string | null
          skills: string[] | null
          timezone: string | null
          updated_at: string
          user_id: string
          website_url: string | null
        }
        Insert: {
          goals?: string[]
          offers?: string[]
          seeking?: string[]
          here_for?: string[]
          matching_opt_in?: boolean
          matching_opt_in_at?: string | null
          growing_skills?: string[]
          contribute_activities?: string[]
          contribute_note?: string | null
          help_ways?: string[]
          welcome_answered_at?: string | null
          avatar_url?: string | null
          bio?: string | null
          builder_since?: string | null
          created_at?: string
          display_name?: string | null
          first_name?: string | null
          full_name?: string | null
          headline?: string | null
          id?: string
          join_date?: string | null
          languages?: string[] | null
          last_name?: string | null
          linkedin_url?: string | null
          location_city?: string | null
          location_country?: string | null
          looking_for?: string | null
          membership_tier?: Database["public"]["Enums"]["membership_tier"]
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          mission_statement?: string | null
          offering?: string | null
          onboarding_completed?: boolean
          phone?: string | null
          referral_count?: number
          referrer_email?: string | null
          referrer_name?: string | null
          skills?: string[] | null
          timezone?: string | null
          updated_at?: string
          user_id: string
          website_url?: string | null
        }
        Update: {
          goals?: string[]
          offers?: string[]
          seeking?: string[]
          here_for?: string[]
          matching_opt_in?: boolean
          matching_opt_in_at?: string | null
          growing_skills?: string[]
          contribute_activities?: string[]
          contribute_note?: string | null
          help_ways?: string[]
          welcome_answered_at?: string | null
          avatar_url?: string | null
          bio?: string | null
          builder_since?: string | null
          created_at?: string
          display_name?: string | null
          first_name?: string | null
          full_name?: string | null
          headline?: string | null
          id?: string
          join_date?: string | null
          languages?: string[] | null
          last_name?: string | null
          linkedin_url?: string | null
          location_city?: string | null
          location_country?: string | null
          looking_for?: string | null
          membership_tier?: Database["public"]["Enums"]["membership_tier"]
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          mission_statement?: string | null
          offering?: string | null
          onboarding_completed?: boolean
          phone?: string | null
          referral_count?: number
          referrer_email?: string | null
          referrer_name?: string | null
          skills?: string[] | null
          timezone?: string | null
          updated_at?: string
          user_id?: string
          website_url?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      work_group_join_requests: {
        Row: {
          created_at: string
          team_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          team_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          team_id?: string
          user_id?: string
        }
        Relationships: []
      }
      video_room_hosts: {
        Row: {
          host_room_url: string
          room_id: string
        }
        Insert: {
          host_room_url: string
          room_id: string
        }
        Update: {
          host_room_url?: string
          room_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "video_room_hosts_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: true
            referencedRelation: "video_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      video_rooms: {
        Row: {
          created_at: string
          ends_at: string
          id: string
          kind: string
          room_url: string
          team_id: string | null
          whereby_meeting_id: string
        }
        Insert: {
          created_at?: string
          ends_at: string
          id?: string
          kind: string
          room_url: string
          team_id?: string | null
          whereby_meeting_id: string
        }
        Update: {
          created_at?: string
          ends_at?: string
          id?: string
          kind?: string
          room_url?: string
          team_id?: string | null
          whereby_meeting_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "video_rooms_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "community_teams"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      public_legacy_members: {
        Row: {
          avatar_url: string | null
          bio: string | null
          created_at: string | null
          display_name: string | null
          first_name: string | null
          headline: string | null
          id: string | null
          join_date: string | null
          last_name: string | null
          location_city: string | null
          location_country: string | null
          member_type: Database["public"]["Enums"]["member_type"][] | null
          referral_count: number | null
          referrer_name: string | null
        }
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string | null
          display_name?: never
          first_name?: never
          headline?: string | null
          id?: string | null
          join_date?: string | null
          last_name?: never
          location_city?: string | null
          location_country?: string | null
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          referral_count?: number | null
          referrer_name?: string | null
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          created_at?: string | null
          display_name?: never
          first_name?: never
          headline?: string | null
          id?: string | null
          join_date?: string | null
          last_name?: never
          location_city?: string | null
          location_country?: string | null
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          referral_count?: number | null
          referrer_name?: string | null
        }
        Relationships: []
      }
      public_profiles: {
        Row: {
          goals: string[] | null
          offers: string[] | null
          seeking: string[] | null
          here_for: string[] | null
          growing_skills: string[] | null
          help_ways: string[] | null
          avatar_url: string | null
          bio: string | null
          created_at: string | null
          display_name: string | null
          first_name: string | null
          full_name: string | null
          headline: string | null
          id: string | null
          join_date: string | null
          languages: string[] | null
          last_name: string | null
          linkedin_url: string | null
          location_city: string | null
          location_country: string | null
          looking_for: string | null
          member_type: Database["public"]["Enums"]["member_type"][] | null
          mission_statement: string | null
          offering: string | null
          onboarding_completed: boolean | null
          referral_count: number | null
          skills: string[] | null
          timezone: string | null
          updated_at: string | null
          user_id: string | null
          website_url: string | null
        }
        Insert: {
          goals?: string[] | null
          offers?: string[] | null
          seeking?: string[] | null
          here_for?: string[] | null
          growing_skills?: string[] | null
          help_ways?: string[] | null
          avatar_url?: string | null
          bio?: string | null
          created_at?: string | null
          display_name?: never
          first_name?: never
          full_name?: never
          headline?: string | null
          id?: string | null
          join_date?: string | null
          languages?: string[] | null
          last_name?: never
          linkedin_url?: string | null
          location_city?: string | null
          location_country?: string | null
          looking_for?: string | null
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          mission_statement?: string | null
          offering?: string | null
          onboarding_completed?: boolean | null
          referral_count?: number | null
          skills?: string[] | null
          timezone?: string | null
          updated_at?: string | null
          user_id?: string | null
          website_url?: string | null
        }
        Update: {
          goals?: string[] | null
          offers?: string[] | null
          seeking?: string[] | null
          here_for?: string[] | null
          growing_skills?: string[] | null
          help_ways?: string[] | null
          avatar_url?: string | null
          bio?: string | null
          created_at?: string | null
          display_name?: never
          first_name?: never
          full_name?: never
          headline?: string | null
          id?: string | null
          join_date?: string | null
          languages?: string[] | null
          last_name?: never
          linkedin_url?: string | null
          location_city?: string | null
          location_country?: string | null
          looking_for?: string | null
          member_type?: Database["public"]["Enums"]["member_type"][] | null
          mission_statement?: string | null
          offering?: string | null
          onboarding_completed?: boolean | null
          referral_count?: number | null
          skills?: string[] | null
          timezone?: string | null
          updated_at?: string | null
          user_id?: string | null
          website_url?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_member_emails: { Args: never; Returns: { user_id: string; email: string | null }[] }
      admin_member_account: { Args: { _user_id: string }; Returns: { email: string | null; last_sign_in_at: string | null }[] }
      chat_overview: {
        Args: never
        Returns: {
          id: string; slug: string; name: string; description: string | null; icon: string | null; kind: string
          sort_order: number; event_id: string | null; team_id: string | null; event_kind: string | null
          event_location: string | null; starts_at: string | null; ends_at: string | null; i_am_going: boolean
          other_user_id: string | null; other_name: string | null; other_avatar: string | null
          last_message_at: string | null; last_read_at: string | null; unread: number; unread_mentions: number
          unread_authors: string[]; first_unread_id: string | null
        }[]
      }
      mark_chat_read: { Args: { _room_id: string }; Returns: undefined }
      open_direct_chat: { Args: { _other: string }; Returns: string }
      report_chat_message: { Args: { _message_id: string; _reason: string; _note?: string | null }; Returns: undefined }
      resolve_chat_report: { Args: { _report_id: string; _remove: boolean }; Returns: undefined }
      send_chat_invite: {
        Args: { _kind: string; _to: string; _team_id: string | null; _reasons: string[]; _note: string | null }
        Returns: string
      }
      respond_chat_invite: { Args: { _invite_id: string; _accept: boolean }; Returns: undefined }
      withdraw_chat_invite: { Args: { _invite_id: string }; Returns: undefined }
      thank_member: { Args: { _room_id: string; _to: string; _value: string; _note?: string | null }; Returns: string }
      can_read_chat_room: { Args: { _room_id: string; _user_id: string }; Returns: boolean }
      can_post_chat_room: { Args: { _room_id: string; _user_id: string }; Returns: boolean }
      match_members: {
        Args: { _purpose: string; _team_id?: string | null; _other?: string | null; _text?: string | null; _room_id?: string | null; _limit?: number }
        Returns: { user_id: string; name: string; avatar_url: string | null; headline: string | null; score: number; reasons: string[] }[]
      }
      related_messages: {
        Args: { _text: string; _exclude?: string | null }
        Returns: { id: string; room_slug: string; room_name: string; author: string; excerpt: string; created_at: string; hits: number }[]
      }
      explore_members: {
        Args: { _section: string; _limit?: number }
        Returns: { user_id: string; name: string; avatar_url: string | null; headline: string | null; location: string | null; detail: string | null }[]
      }
      work_group_detail: { Args: { _team_id: string }; Returns: Json }
      member_names: {
        Args: { _ids: string[] }
        Returns: { user_id: string; name: string; first_name: string | null; avatar_url: string | null }[]
      }
      mention_search: {
        Args: { _q: string; _room_id?: string | null }
        Returns: { user_id: string; name: string; first_name: string | null; avatar_url: string | null }[]
      }
      can_host_events: {
        Args: { _user_id: string }
        Returns: boolean
      }
      event_guest_seats: {
        Args: { _event_id: string }
        Returns: number
      }
      create_work_group: {
        Args: { _description: string; _join_mode: string; _name: string; _skills: string[] }
        Returns: string
      }
      decide_work_group_request: {
        Args: { _approve: boolean; _team_id: string; _user_id: string }
        Returns: undefined
      }
      get_public_member_stats: { Args: never; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hub_since: { Args: { _since: string }; Returns: Json }
      is_community_team_member: {
        Args: { _team_id: string; _user_id: string }
        Returns: boolean
      }
      is_work_group_lead: {
        Args: { _team_id: string; _user_id: string }
        Returns: boolean
      }
      join_work_group: { Args: { _team_id: string }; Returns: string }
      leave_work_group: { Args: { _team_id: string }; Returns: undefined }
      list_work_groups: {
        Args: never
        Returns: {
          created_at: string
          description: string | null
          id: string
          join_mode: string
          member_count: number
          my_request: boolean
          my_role: string | null
          name: string
          pending_requests: number
          skills: string[]
        }[]
      }
      mark_hub_visit: { Args: never; Returns: undefined }
      purge_old_chat_messages: { Args: never; Returns: undefined }
      review_builder_application: {
        Args: {
          _application_id: string
          _decision_message?: string
          _review_note?: string
          _status: Database["public"]["Enums"]["builder_application_status"]
        }
        Returns: Database["public"]["Tables"]["builder_applications"]["Row"]
      }
      work_group_requests: {
        Args: { _team_id: string }
        Returns: { avatar_url: string | null; created_at: string; name: string; user_id: string }[]
      }
    }
    Enums: {
      activity_type:
        | "event"
        | "course"
        | "project"
        | "contribution"
        | "mentoring"
        | "workshop"
      app_role: "admin" | "moderator" | "member"
      builder_application_status:
        | "submitted"
        | "in_review"
        | "accepted"
        | "declined"
        | "withdrawn"
      connection_request_status: "pending" | "accepted" | "declined"
      interest_category: "passion" | "learning" | "expertise" | "seeking"
      member_type: "entrepreneur" | "academic" | "learner" | "professional"
      membership_tier: "pathways" | "builders"
      work_type:
        | "startup"
        | "academic_institution"
        | "organization"
        | "independent"
        | "other"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      activity_type: [
        "event",
        "course",
        "project",
        "contribution",
        "mentoring",
        "workshop",
      ],
      app_role: ["admin", "moderator", "member"],
      builder_application_status: [
        "submitted",
        "in_review",
        "accepted",
        "declined",
        "withdrawn",
      ],
      connection_request_status: ["pending", "accepted", "declined"],
      interest_category: ["passion", "learning", "expertise", "seeking"],
      member_type: ["entrepreneur", "academic", "learner", "professional"],
      membership_tier: ["pathways", "builders"],
      work_type: [
        "startup",
        "academic_institution",
        "organization",
        "independent",
        "other",
      ],
    },
  },
} as const

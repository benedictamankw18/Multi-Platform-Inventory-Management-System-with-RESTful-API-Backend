-- 011_notification_push_targets.sql
-- Additive: stores device/web push targets for notification delivery.

CREATE TABLE IF NOT EXISTS notification_push_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  platform varchar(30) NOT NULL CHECK (platform IN ('mobile_expo', 'web_push')),
  token text,
  subscription jsonb,
  device_id text,
  user_agent text,
  is_active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_push_targets_payload_check CHECK (
    (platform = 'mobile_expo' AND token IS NOT NULL)
    OR (platform = 'web_push' AND subscription IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_push_targets_mobile_token
  ON notification_push_targets (platform, token)
  WHERE platform = 'mobile_expo' AND token IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_push_targets_web_endpoint
  ON notification_push_targets ((subscription->>'endpoint'))
  WHERE platform = 'web_push' AND subscription IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notification_push_targets_user_active
  ON notification_push_targets (user_id, is_active);

-- Every 10 minutes, ask the hub-mail edge function to send the event reminders
-- that are due (1 day and 2 hours before). The function is safe to call at any
-- time: claim_due_reminders() hands out each reminder once.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.unschedule('hub-event-reminders')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hub-event-reminders');

SELECT cron.schedule(
  'hub-event-reminders',
  '*/10 * * * *',
  $$SELECT net.http_post(
      url := 'https://xrqjoivtqxkrwwwkllgc.supabase.co/functions/v1/hub-mail',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := '{"action": "reminders"}'::jsonb,
      timeout_milliseconds := 20000
    )$$
);

-- Migration: Add admin-configurable events_base_url to app_settings
-- Enables real-time domain switching for live events (events.txt, event_cats.txt, and pro/ stream files)
-- without hitting the database on every event poll.

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS events_base_url TEXT NOT NULL DEFAULT 'https://pabbdyzone.shop/';

-- Ensure existing row id = 1 has a valid default
UPDATE public.app_settings
SET events_base_url = 'https://pabbdyzone.shop/'
WHERE id = 1 AND (events_base_url IS NULL OR btrim(events_base_url) = '');

-- Ensure app_settings is included in supabase_realtime publication so clients receive URL updates immediately
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'app_settings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
    END IF;
  END IF;
END $$;

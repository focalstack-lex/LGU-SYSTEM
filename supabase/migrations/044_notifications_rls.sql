-- =============================================
-- Migration 044: Row level security for notifications
--
-- Migration 019 created both tables without RLS, so any signed-in account could
-- read every user's private notifications, and insert, edit or delete any row,
-- straight through the Supabase API.
--
-- The server writes with the service role, which bypasses RLS. The browser only
-- needs SELECT on notifications, for the Realtime subscription. Visibility
-- matches visibleTo() in server/routes/notifications.js.
-- Re-runnable.
-- =============================================

ALTER TABLE public.notifications      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notifications      FROM anon, authenticated;
REVOKE ALL ON public.notification_reads FROM anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;

DROP POLICY IF EXISTS "Users read own and broadcast notifications" ON public.notifications;
CREATE POLICY "Users read own and broadcast notifications"
  ON public.notifications FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      user_id IS NULL
      AND (
        target_role = 'all'
        OR (target_role IN ('officer', 'admin') AND public.is_officer())
        OR (target_role = 'student' AND NOT public.is_officer())
      )
    )
  );

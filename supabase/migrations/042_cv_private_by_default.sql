-- =============================================
-- Migration 042: Make student CVs private by default (Finding 4a)
-- Forward-only migration: changes the default for newly created CVs
-- to FALSE so students must explicitly opt in before a share link works.
-- Does not backfill existing rows so existing share links are not broken
-- without an explicit human decision.
-- =============================================

ALTER TABLE public.student_cvs
  ALTER COLUMN is_public SET DEFAULT FALSE;

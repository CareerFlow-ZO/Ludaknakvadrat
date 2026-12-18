-- LNK BUSINESS production preflight: read-only, no customer content.
-- Run only against the verified legacy project mwgnwbmssiyugwlsnotz.
-- This project also serves other apps; never alter or copy non-lb_ tables.
BEGIN READ ONLY;
SELECT count(*) AS lb_tables,
       count(*) FILTER (WHERE c.relrowsecurity) AS rls_enabled,
       string_agg(s.relname || '=' || s.n_live_tup::text, ', ' ORDER BY s.relname) AS table_row_estimates
FROM pg_stat_user_tables s
JOIN pg_class c ON c.oid=s.relid
WHERE s.schemaname='public' AND s.relname LIKE 'lb\_%' ESCAPE '\';
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema='public' AND table_name LIKE 'lb\_%' ESCAPE '\'
ORDER BY table_name, ordinal_position;
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname='public' AND tablename LIKE 'lb\_%' ESCAPE '\'
ORDER BY tablename, policyname;
ROLLBACK;

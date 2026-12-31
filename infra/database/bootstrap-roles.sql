-- Idempotent bootstrap for least-privilege Cloud107 database roles.
-- Run as the PostgreSQL administrator; never use the admin role for the API or migrations.

SELECT format('CREATE ROLE cloud107_migrator LOGIN PASSWORD %L', :'migration_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cloud107_migrator') \gexec
SELECT format('ALTER ROLE cloud107_migrator WITH LOGIN PASSWORD %L', :'migration_password') \gexec

SELECT format('CREATE ROLE cloud107_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cloud107_app') \gexec
SELECT format('ALTER ROLE cloud107_app WITH LOGIN PASSWORD %L', :'app_password') \gexec

GRANT CONNECT ON DATABASE :"database_name" TO cloud107_migrator, cloud107_app;
ALTER SCHEMA public OWNER TO cloud107_migrator;
GRANT USAGE, CREATE ON SCHEMA public TO cloud107_migrator;
GRANT USAGE ON SCHEMA public TO cloud107_app;

DO $
DECLARE
  object_record record;
BEGIN
  FOR object_record IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO cloud107_migrator', object_record.tablename);
  END LOOP;
  FOR object_record IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO cloud107_migrator', object_record.sequencename);
  END LOOP;
END
$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cloud107_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cloud107_app;

ALTER DEFAULT PRIVILEGES FOR ROLE cloud107_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cloud107_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cloud107_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO cloud107_app;

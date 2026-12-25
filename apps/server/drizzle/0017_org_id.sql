-- 조직 데이터의 모든 행에 조직을 적는다. 행을 지우거나 다른 값을 바꾸지 않는다.
-- 앞부분은 drizzle-kit 이 스키마에서 만들었고, 채우기·트리거·권한은 손으로 썼다.
ALTER TABLE "model_columns" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_custom_fields" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_domains" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_indexes" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_notes" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_relationships" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_table_groups" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_tables" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_terms" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "model_words" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "project_members" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "promotion_requests" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "resource_items" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "org_id" uuid;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_org_id_id_key" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "model_domains" ADD CONSTRAINT "model_domains_org_id_id_key" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "model_table_groups" ADD CONSTRAINT "model_table_groups_org_id_id_key" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "model_tables" ADD CONSTRAINT "model_tables_org_id_id_key" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_org_id_id_key" UNIQUE("org_id","id");--> statement-breakpoint
ALTER TABLE "resource_libraries" ADD CONSTRAINT "resource_libraries_org_id_id_key" UNIQUE("org_id","id");--> statement-breakpoint
-- 프로젝트의 조직으로 채운다.
UPDATE "project_members" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_table_groups" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_tables" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_columns" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_domains" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_words" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_terms" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_custom_fields" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_relationships" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_indexes" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "model_notes" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "revisions" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "snapshots" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "promotion_requests" t SET "org_id" = p."org_id" FROM "projects" p WHERE p."id" = t."project_id";--> statement-breakpoint
UPDATE "resource_items" t SET "org_id" = l."org_id" FROM "resource_libraries" l WHERE l."id" = t."library_id";--> statement-breakpoint
-- 0.9.0 은 이 열을 모르고 넣는다. 그 버전으로 되돌려도 새 행에 조직이 적히게 한다. 지금 코드는 언제나 스스로 적는다.
CREATE FUNCTION "fill_org_id"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.org_id IS NULL THEN
    IF TG_TABLE_NAME = 'resource_items' THEN
      SELECT l.org_id INTO NEW.org_id FROM public.resource_libraries l WHERE l.id = NEW.library_id;
    ELSE
      SELECT p.org_id INTO NEW.org_id FROM public.projects p WHERE p.id = NEW.project_id;
    END IF;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "project_members" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_table_groups" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_tables" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_columns" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_domains" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_words" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_terms" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_custom_fields" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_relationships" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_indexes" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "model_notes" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "revisions" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "snapshots" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "promotion_requests" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
CREATE TRIGGER "fill_org_id" BEFORE INSERT ON "resource_items" FOR EACH ROW EXECUTE FUNCTION "fill_org_id"();--> statement-breakpoint
-- 앱 로그인은 withTenant·withSystem 안에서만 조직 데이터에 닿는다.
SELECT core.grant_tenant_access('public.projects');--> statement-breakpoint
SELECT core.grant_tenant_access('public.project_members');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_table_groups');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_tables');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_columns');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_domains');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_words');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_terms');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_custom_fields');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_relationships');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_indexes');--> statement-breakpoint
SELECT core.grant_tenant_access('public.model_notes');--> statement-breakpoint
SELECT core.grant_tenant_access('public.revisions');--> statement-breakpoint
SELECT core.grant_tenant_access('public.snapshots');--> statement-breakpoint
SELECT core.grant_tenant_access('public.promotion_requests');--> statement-breakpoint
SELECT core.grant_tenant_access('public.resource_libraries');--> statement-breakpoint
SELECT core.grant_tenant_access('public.resource_items');--> statement-breakpoint
-- 이름을 붙이고 역할을 보는 데 필요한 열만 연다. 비밀번호 해시는 조직의 트랜잭션에서 읽히지 않는다.
DO $$
BEGIN
  IF (SELECT mode FROM core.db_mode) = 'roles' THEN
    GRANT SELECT (id, email, name) ON public.users TO app_user, app_system;
    GRANT SELECT (id, org_id, user_id, role) ON public.members TO app_user, app_system;
  END IF;
END
$$;

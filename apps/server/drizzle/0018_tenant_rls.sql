-- 조직끼리 DB 에서 가른다. 외래 키가 조직까지 함께 가리키게 하고, 조직 데이터의 모든 테이블에 행 수준 보안을 건다.
-- 가운데는 drizzle-kit 이 스키마에서 만들었고, 앞의 확인과 뒤의 트리거·정책은 손으로 썼다.
-- 다른 조직의 것을 가리키는 행이 있으면 외래 키를 걸 수 없다. 어느 테이블의 몇 건인지 알리고 멈춘다. 한 트랜잭션이라 아무것도 바뀌지 않는다.
DO $$
DECLARE
  ref record;
  n bigint;
  found text := '';
BEGIN
  FOR ref IN SELECT * FROM (VALUES
    ('project_members', 'project_id', 'projects'),
    ('model_table_groups', 'project_id', 'projects'),
    ('model_tables', 'project_id', 'projects'),
    ('model_columns', 'project_id', 'projects'),
    ('model_domains', 'project_id', 'projects'),
    ('model_words', 'project_id', 'projects'),
    ('model_terms', 'project_id', 'projects'),
    ('model_custom_fields', 'project_id', 'projects'),
    ('model_relationships', 'project_id', 'projects'),
    ('model_indexes', 'project_id', 'projects'),
    ('model_notes', 'project_id', 'projects'),
    ('revisions', 'project_id', 'projects'),
    ('snapshots', 'project_id', 'projects'),
    ('promotion_requests', 'project_id', 'projects'),
    ('project_members', 'member_id', 'members'),
    ('promotion_requests', 'library_id', 'resource_libraries'),
    ('resource_items', 'library_id', 'resource_libraries'),
    ('model_tables', 'group_id', 'model_table_groups'),
    ('model_columns', 'table_id', 'model_tables'),
    ('model_columns', 'domain_id', 'model_domains'),
    ('model_terms', 'domain_id', 'model_domains'),
    ('model_indexes', 'table_id', 'model_tables'),
    ('model_relationships', 'parent_table_id', 'model_tables'),
    ('model_relationships', 'child_table_id', 'model_tables')
  ) AS r (child, col, parent) LOOP
    EXECUTE format('SELECT count(*) FROM public.%I c JOIN public.%I p ON p.id = c.%I WHERE p.org_id IS DISTINCT FROM c.org_id', ref.child, ref.parent, ref.col) INTO n;
    IF n > 0 THEN found := found || format(', %s.%s %s건', ref.child, ref.col, n); END IF;
  END LOOP;
  SELECT count(*) INTO n FROM public.resource_libraries WHERE (scope = 'global') <> (org_id IS NULL);
  IF n > 0 THEN found := found || format(', resource_libraries.scope %s건', n); END IF;
  IF found <> '' THEN
    RAISE EXCEPTION '다른 조직의 데이터를 가리키는 행이 있어 업데이트하지 않았습니다. DB는 그대로입니다: %', substr(found, 3);
  END IF;
END
$$;--> statement-breakpoint
-- 0.9.0 으로 되돌린 서버를 위해 두었던 것이다. 이제 조직을 적지 않은 행은 거절한다.
DROP TRIGGER "fill_org_id" ON "project_members";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_table_groups";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_tables";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_columns";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_domains";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_words";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_terms";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_custom_fields";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_relationships";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_indexes";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "model_notes";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "revisions";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "snapshots";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "promotion_requests";--> statement-breakpoint
DROP TRIGGER "fill_org_id" ON "resource_items";--> statement-breakpoint
DROP FUNCTION "fill_org_id"();--> statement-breakpoint
ALTER TABLE "model_columns" DROP CONSTRAINT "model_columns_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_columns" DROP CONSTRAINT "model_columns_table_id_model_tables_id_fk";--> statement-breakpoint
ALTER TABLE "model_columns" DROP CONSTRAINT "model_columns_domain_id_model_domains_id_fk";--> statement-breakpoint
ALTER TABLE "model_custom_fields" DROP CONSTRAINT "model_custom_fields_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_domains" DROP CONSTRAINT "model_domains_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_indexes" DROP CONSTRAINT "model_indexes_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_indexes" DROP CONSTRAINT "model_indexes_table_id_model_tables_id_fk";--> statement-breakpoint
ALTER TABLE "model_notes" DROP CONSTRAINT "model_notes_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_relationships" DROP CONSTRAINT "model_relationships_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_relationships" DROP CONSTRAINT "model_relationships_parent_table_id_model_tables_id_fk";--> statement-breakpoint
ALTER TABLE "model_relationships" DROP CONSTRAINT "model_relationships_child_table_id_model_tables_id_fk";--> statement-breakpoint
ALTER TABLE "model_table_groups" DROP CONSTRAINT "model_table_groups_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_tables" DROP CONSTRAINT "model_tables_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_tables" DROP CONSTRAINT "model_tables_group_id_model_table_groups_id_fk";--> statement-breakpoint
ALTER TABLE "model_terms" DROP CONSTRAINT "model_terms_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "model_terms" DROP CONSTRAINT "model_terms_domain_id_model_domains_id_fk";--> statement-breakpoint
ALTER TABLE "model_words" DROP CONSTRAINT "model_words_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "project_members" DROP CONSTRAINT "project_members_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "project_members" DROP CONSTRAINT "project_members_member_id_members_id_fk";--> statement-breakpoint
ALTER TABLE "promotion_requests" DROP CONSTRAINT "promotion_requests_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "promotion_requests" DROP CONSTRAINT "promotion_requests_library_id_resource_libraries_id_fk";--> statement-breakpoint
ALTER TABLE "revisions" DROP CONSTRAINT "revisions_project_id_projects_id_fk";--> statement-breakpoint
ALTER TABLE "snapshots" DROP CONSTRAINT "snapshots_project_id_projects_id_fk";--> statement-breakpoint
DROP INDEX "ux_project_members_project_member";--> statement-breakpoint
DROP INDEX "ix_promotion_requests_library_status";--> statement-breakpoint
DROP INDEX "ix_promotion_requests_project";--> statement-breakpoint
DROP INDEX "ux_revisions_project_seq";--> statement-breakpoint
ALTER TABLE "model_columns" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_custom_fields" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_domains" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_indexes" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_notes" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_relationships" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_table_groups" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_tables" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_terms" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_words" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_members" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "promotion_requests" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "revisions" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots" ALTER COLUMN "org_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "model_columns" ADD CONSTRAINT "model_columns_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_columns" ADD CONSTRAINT "model_columns_table_id_model_tables_id_fk" FOREIGN KEY ("org_id","table_id") REFERENCES "public"."model_tables"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_columns" ADD CONSTRAINT "model_columns_domain_id_model_domains_id_fk" FOREIGN KEY ("org_id","domain_id") REFERENCES "public"."model_domains"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_custom_fields" ADD CONSTRAINT "model_custom_fields_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_domains" ADD CONSTRAINT "model_domains_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_indexes" ADD CONSTRAINT "model_indexes_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_indexes" ADD CONSTRAINT "model_indexes_table_id_model_tables_id_fk" FOREIGN KEY ("org_id","table_id") REFERENCES "public"."model_tables"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_notes" ADD CONSTRAINT "model_notes_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_relationships" ADD CONSTRAINT "model_relationships_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_relationships" ADD CONSTRAINT "model_relationships_parent_table_id_model_tables_id_fk" FOREIGN KEY ("org_id","parent_table_id") REFERENCES "public"."model_tables"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_relationships" ADD CONSTRAINT "model_relationships_child_table_id_model_tables_id_fk" FOREIGN KEY ("org_id","child_table_id") REFERENCES "public"."model_tables"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_table_groups" ADD CONSTRAINT "model_table_groups_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_tables" ADD CONSTRAINT "model_tables_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_tables" ADD CONSTRAINT "model_tables_group_id_model_table_groups_id_fk" FOREIGN KEY ("org_id","group_id") REFERENCES "public"."model_table_groups"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_terms" ADD CONSTRAINT "model_terms_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_terms" ADD CONSTRAINT "model_terms_domain_id_model_domains_id_fk" FOREIGN KEY ("org_id","domain_id") REFERENCES "public"."model_domains"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_words" ADD CONSTRAINT "model_words_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_member_id_members_id_fk" FOREIGN KEY ("org_id","member_id") REFERENCES "public"."members"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_library_id_resource_libraries_id_fk" FOREIGN KEY ("org_id","library_id") REFERENCES "public"."resource_libraries"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_items" ADD CONSTRAINT "resource_items_org_id_library_id_fk" FOREIGN KEY ("org_id","library_id") REFERENCES "public"."resource_libraries"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots" ADD CONSTRAINT "snapshots_project_id_projects_id_fk" FOREIGN KEY ("org_id","project_id") REFERENCES "public"."projects"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_project_members_project_member" ON "project_members" USING btree ("org_id","project_id","member_id");--> statement-breakpoint
CREATE INDEX "ix_promotion_requests_library_status" ON "promotion_requests" USING btree ("org_id","library_id","status");--> statement-breakpoint
CREATE INDEX "ix_promotion_requests_project" ON "promotion_requests" USING btree ("org_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_revisions_project_seq" ON "revisions" USING btree ("org_id","project_id","seq");--> statement-breakpoint
ALTER TABLE "resource_libraries" ADD CONSTRAINT "ck_resource_libraries_scope_org" CHECK (("resource_libraries"."scope" = 'global') = ("resource_libraries"."org_id" IS NULL));--> statement-breakpoint
-- 정책을 건다. 이 아래에 행을 고치는 문장을 두지 않는다 — 접속한 로그인에 따라 오류 없이 0행을 고친다.
SELECT core.enable_tenant_rls('public.projects');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.project_members');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_table_groups');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_tables');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_columns');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_domains');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_words');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_terms');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_custom_fields');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_relationships');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_indexes');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.model_notes');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.revisions');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.snapshots');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.promotion_requests');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.resource_libraries');--> statement-breakpoint
SELECT core.enable_tenant_rls('public.resource_items');--> statement-breakpoint
-- 전역 라이브러리는 조직이 비어 있고 어느 조직에서나 읽는다. 쓰기는 위의 정책만 보므로 조직의 트랜잭션에서는 거절된다.
CREATE POLICY "global_read" ON "resource_libraries" FOR SELECT USING ("org_id" IS NULL);--> statement-breakpoint
-- 항목은 라이브러리까지 전역이어야 한다. 조직 라이브러리의 항목에 조직이 빠졌을 때 모두에게 보이지 않게 한다.
CREATE POLICY "global_read" ON "resource_items" FOR SELECT
  USING ("org_id" IS NULL AND "library_id" IN (SELECT "id" FROM "public"."resource_libraries" WHERE "org_id" IS NULL));

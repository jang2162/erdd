import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import {
  DEFAULT_NAMING_RULES,
  DEFAULT_TABLE_OPTIONS,
  type Dialect,
  type NamingRules,
  type Op,
  type Origin,
  type ProjectModel,
  type TableOptions,
} from '@erdd/core'

/**
 * 조직 데이터의 주인. 프로젝트의 `org_id` 와 늘 같다 — 넣을 때 적고 고치지 않는다(docs/guides/tenancy.md).
 * 이 열이 있는 테이블끼리는 외래 키도 `org_id` 를 함께 가리킨다. 그래야 다른 조직의 행을 가리킬 수 없다.
 */
const ownerOrg = () => uuid('org_id').notNull()

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: text('role', { enum: ['admin', 'user'] })
    .notNull()
    .default('user'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['personal', 'team'] }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const members = pgTable(
  'members',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'admin', 'member'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ux_members_org_user').on(t.orgId, t.userId),
    unique('members_org_id_id_key').on(t.orgId, t.id),
  ],
)

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    dialects: jsonb('dialects').$type<Dialect[]>().notNull(),
    namingRules: jsonb('naming_rules').$type<NamingRules>().notNull().default(DEFAULT_NAMING_RULES),
    // 프로젝트 수준 테이블 옵션(방언 4키 × 자유 문자열). naming_rules(0005)와 같은 모양이다.
    tableOptions: jsonb('table_options')
      .$type<TableOptions>()
      .notNull()
      .default(DEFAULT_TABLE_OPTIONS),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('projects_org_id_id_key').on(t.orgId, t.id)],
)

export const projectMembers = pgTable(
  'project_members',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    memberId: uuid('member_id').notNull(),
    role: text('role', { enum: ['admin', 'editor', 'viewer'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ux_project_members_project_member').on(t.orgId, t.projectId, t.memberId),
    foreignKey({
      name: 'project_members_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'project_members_member_id_members_id_fk',
      columns: [t.orgId, t.memberId],
      foreignColumns: [members.orgId, members.id],
    }).onDelete('cascade'),
  ],
)

export const sessions = pgTable('sessions', {
  /** 쿠키 값의 SHA-256(hex). 원문은 쿠키에만 있다(auth/session.ts). */
  id: text('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const accessTokens = pgTable('access_tokens', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
})

export const invitations = pgTable('invitations', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  // null이면 "조직 합류 없는 초대"다 — 관리자 페이지가 만드는 계정 전용 초대.
  // 수락하면 개인 조직만 생기고 어느 팀에도 들어가지 않는다.
  orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
  orgRole: text('org_role', { enum: ['admin', 'member'] }),
  // 서비스 역할은 초대 행이 들고 있다 — 수락자가 스스로 admin이 될 수 있으면 안 된다.
  userRole: text('user_role', { enum: ['admin', 'user'] })
    .notNull()
    .default('user'),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// ─── 프로젝트 모델 상태 테이블 (packages/core ProjectModel과 1:1) ───

export const modelTableGroups = pgTable(
  'model_table_groups',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull(),
    comment: text('comment'),
    // 물리명 조합용 별칭. 선택 입력이라 null 이 아니라 빈 문자열이다.
    alias: text('alias').notNull().default(''),
  },
  (t) => [
    unique('model_table_groups_org_id_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'model_table_groups_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
  ],
)

export const modelTables = pgTable(
  'model_tables',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    logicalName: text('logical_name').notNull(),
    physicalName: text('physical_name').notNull(),
    comment: text('comment'),
    groupId: uuid('group_id'),
    position: jsonb('position').$type<{ x: number; y: number }>().notNull(),
    groupPosition: jsonb('group_position').$type<{ x: number; y: number }>(),
    custom: jsonb('custom').$type<Record<string, string>>().notNull().default({}),
  },
  (t) => [
    unique('model_tables_org_id_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'model_tables_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'model_tables_group_id_model_table_groups_id_fk',
      columns: [t.orgId, t.groupId],
      foreignColumns: [modelTableGroups.orgId, modelTableGroups.id],
    }),
  ],
)

export const modelColumns = pgTable(
  'model_columns',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    tableId: uuid('table_id').notNull(),
    logicalName: text('logical_name').notNull(),
    physicalName: text('physical_name').notNull(),
    type: text('type').notNull(),
    isPk: boolean('is_pk').notNull(),
    autoIncrement: boolean('auto_increment').notNull(),
    nullable: boolean('nullable').notNull(),
    defaultValue: text('default_value'),
    order: integer('order').notNull(),
    comment: text('comment'),
    domainId: uuid('domain_id'),
    custom: jsonb('custom').$type<Record<string, string>>().notNull().default({}),
  },
  (t) => [
    foreignKey({
      name: 'model_columns_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'model_columns_table_id_model_tables_id_fk',
      columns: [t.orgId, t.tableId],
      foreignColumns: [modelTables.orgId, modelTables.id],
    }),
    foreignKey({
      name: 'model_columns_domain_id_model_domains_id_fk',
      columns: [t.orgId, t.domainId],
      foreignColumns: [modelDomains.orgId, modelDomains.id],
    }),
  ],
)

export const modelDomains = pgTable(
  'model_domains',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    name: text('name').notNull(),
    category: text('category'),
    logicalType: text('logical_type').notNull(),
    dialectTypes: jsonb('dialect_types')
      .$type<{
        postgresql: string | null
        mysql: string | null
        oracle: string | null
        mssql: string | null
      }>()
      .notNull(),
    defaultValue: text('default_value'),
    allowedValues: jsonb('allowed_values').$type<string[]>().notNull(),
    description: text('description'),
    origin: jsonb('origin').$type<Origin>(),
  },
  (t) => [
    unique('model_domains_org_id_id_key').on(t.orgId, t.id),
    foreignKey({
      name: 'model_domains_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
  ],
)

export const modelWords = pgTable(
  'model_words',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    logicalName: text('logical_name').notNull(),
    abbreviation: text('abbreviation').notNull(),
    englishName: text('english_name'),
    description: text('description'),
    origin: jsonb('origin').$type<Origin>(),
  },
  (t) => [
    foreignKey({
      name: 'model_words_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
  ],
)

export const modelTerms = pgTable(
  'model_terms',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    logicalName: text('logical_name').notNull(),
    physicalName: text('physical_name').notNull(),
    domainId: uuid('domain_id'),
    description: text('description'),
    origin: jsonb('origin').$type<Origin>(),
  },
  (t) => [
    foreignKey({
      name: 'model_terms_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'model_terms_domain_id_model_domains_id_fk',
      columns: [t.orgId, t.domainId],
      foreignColumns: [modelDomains.orgId, modelDomains.id],
    }),
  ],
)

export const modelCustomFields = pgTable(
  'model_custom_fields',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    name: text('name').notNull(),
    target: text('target', { enum: ['table', 'column'] }).notNull(),
    type: text('type', { enum: ['text', 'boolean', 'select'] }).notNull(),
    options: jsonb('options').$type<string[]>().notNull(),
    required: boolean('required').notNull(),
    defaultValue: text('default_value'),
    order: integer('order').notNull(),
    origin: jsonb('origin').$type<Origin>(),
  },
  (t) => [
    foreignKey({
      name: 'model_custom_fields_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
  ],
)

export const modelRelationships = pgTable(
  'model_relationships',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    parentTableId: uuid('parent_table_id').notNull(),
    childTableId: uuid('child_table_id').notNull(),
    columnMappings: jsonb('column_mappings')
      .$type<Array<{ childColumnId: string; parentColumnId: string }>>()
      .notNull(),
    cardinality: text('cardinality', { enum: ['1:1', '1:N'] }).notNull(),
    identifying: boolean('identifying').notNull(),
    name: text('name'),
  },
  (t) => [
    foreignKey({
      name: 'model_relationships_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'model_relationships_parent_table_id_model_tables_id_fk',
      columns: [t.orgId, t.parentTableId],
      foreignColumns: [modelTables.orgId, modelTables.id],
    }),
    foreignKey({
      name: 'model_relationships_child_table_id_model_tables_id_fk',
      columns: [t.orgId, t.childTableId],
      foreignColumns: [modelTables.orgId, modelTables.id],
    }),
  ],
)

export const modelIndexes = pgTable(
  'model_indexes',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    tableId: uuid('table_id').notNull(),
    name: text('name').notNull(),
    columns: jsonb('columns')
      .$type<Array<{ columnId: string; direction: 'asc' | 'desc' }>>()
      .notNull(),
    unique: boolean('unique').notNull(),
  },
  (t) => [
    foreignKey({
      name: 'model_indexes_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'model_indexes_table_id_model_tables_id_fk',
      columns: [t.orgId, t.tableId],
      foreignColumns: [modelTables.orgId, modelTables.id],
    }),
  ],
)

export const modelNotes = pgTable(
  'model_notes',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    content: text('content').notNull(),
    position: jsonb('position').$type<{ x: number; y: number }>().notNull(),
    color: text('color').notNull(),
  },
  (t) => [
    foreignKey({
      name: 'model_notes_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
  ],
)

export const revisions = pgTable(
  'revisions',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    seq: integer('seq').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id),
    source: text('source', { enum: ['web', 'cli', 'system'] }).notNull(),
    ops: jsonb('ops').$type<Op[]>().notNull(),
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ux_revisions_project_seq').on(t.orgId, t.projectId, t.seq),
    foreignKey({
      name: 'revisions_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
  ],
)

export const snapshots = pgTable(
  'snapshots',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    revisionSeq: integer('revision_seq').notNull(),
    model: jsonb('model').$type<ProjectModel>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'snapshots_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
  ],
)

// ─── 공용 리소스 라이브러리 (프로젝트 모델 밖 — op 로그 대상이 아니다) ───

export const resourceLibraries = pgTable(
  'resource_libraries',
  {
    id: uuid('id').primaryKey(),
    scope: text('scope', { enum: ['global', 'org'] }).notNull(),
    /** scope='org'일 때만 채워진다. 비어 있으면 모든 조직이 읽는다(정책 global_read). */
    orgId: uuid('org_id').references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ix_resource_libraries_org_id').on(t.orgId),
    unique('resource_libraries_org_id_id_key').on(t.orgId, t.id),
    check('ck_resource_libraries_scope_org', sql`(${t.scope} = 'global') = (${t.orgId} IS NULL)`),
  ],
)

export const resourceItems = pgTable(
  'resource_items',
  {
    id: uuid('id').primaryKey(),
    /** 라이브러리의 조직. 전역 라이브러리의 항목은 비어 있다. */
    orgId: uuid('org_id'),
    libraryId: uuid('library_id')
      .notNull()
      .references(() => resourceLibraries.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['domain', 'word', 'term', 'customField'] }).notNull(),
    /** core RESOURCE_PAYLOAD_SCHEMAS[kind]를 통과한 값. term.domainId는 라이브러리 항목 id. */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // 조회 모달이 (라이브러리, 종류)로 좁혀 페이지를 자른다. 기존 library_id 단일 인덱스는 이 인덱스의 앞 열과
    // 겹쳐 지웠다 — library_id 만으로 거르는 조회(items.list·loadLibraryItems)도 이 인덱스를 탄다.
    index('ix_resource_items_library_kind').on(t.libraryId, t.kind),
    // 전역 항목은 org_id 가 비어 이 외래 키가 보지 않는다. 그래서 library_id 하나짜리도 함께 둔다.
    foreignKey({
      name: 'resource_items_org_id_library_id_fk',
      columns: [t.orgId, t.libraryId],
      foreignColumns: [resourceLibraries.orgId, resourceLibraries.id],
    }).onDelete('cascade'),
  ],
)

/**
 * 승격 요청 큐 — op 로그 밖의 일반 테이블이다(resource_libraries와 같은 계층).
 *
 * 요청은 **엔티티 포인터만** 담는다. payload를 동결하지 않으므로 승인 시점에 planPromote를
 * 다시 돌려 최신 값으로 승격한다. 요청 생성이 library.orgId === project.orgId 를 강제하므로
 * `orgId` 는 프로젝트의 조직이면서 라이브러리의 조직이다.
 */
export const promotionRequests = pgTable(
  'promotion_requests',
  {
    id: uuid('id').primaryKey(),
    orgId: ownerOrg(),
    projectId: uuid('project_id').notNull(),
    libraryId: uuid('library_id').notNull(),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 프로젝트 엔티티 id 묶음. */
    entityIds: jsonb('entity_ids').$type<string[]>().notNull(),
    note: text('note').notNull().default(''),
    status: text('status', { enum: ['pending', 'resolved', 'rejected', 'cancelled'] })
      .notNull()
      .default('pending'),
    /** 처리자(승인·반려) 또는 취소자. */
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolutionNote: text('resolution_note').notNull().default(''),
    /** 실제로 승격된 엔티티 id(부분 승인의 결과). pending이면 null. */
    approvedEntityIds: jsonb('approved_entity_ids').$type<string[]>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ix_promotion_requests_library_status').on(t.orgId, t.libraryId, t.status),
    index('ix_promotion_requests_project').on(t.orgId, t.projectId),
    foreignKey({
      name: 'promotion_requests_project_id_projects_id_fk',
      columns: [t.orgId, t.projectId],
      foreignColumns: [projects.orgId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'promotion_requests_library_id_resource_libraries_id_fk',
      columns: [t.orgId, t.libraryId],
      foreignColumns: [resourceLibraries.orgId, resourceLibraries.id],
    }).onDelete('cascade'),
  ],
)

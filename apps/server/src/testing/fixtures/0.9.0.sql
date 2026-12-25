-- 0.9.0 서버가 만든 DB 의 표본. 업그레이드 시험(upgrade.test.ts)이 읽는다. 지어낸 자료이고, 비밀번호는 모두 시험용이다.
-- 다시 만들지 않는다: 나중 버전의 서버로는 이 스키마가 나오지 않는다.
-- PostgreSQL database dump
-- Dumped from database version 17.12 (Debian 17.12-1.pgdg13+1)
-- Dumped by pg_dump version 17.12 (Debian 17.12-1.pgdg13+1)
CREATE SCHEMA drizzle;
CREATE TABLE drizzle.__drizzle_migrations (
    id integer NOT NULL,
    hash text NOT NULL,
    created_at bigint
);
CREATE SEQUENCE drizzle.__drizzle_migrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE drizzle.__drizzle_migrations_id_seq OWNED BY drizzle.__drizzle_migrations.id;
CREATE TABLE public.access_tokens (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    token_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone
);
CREATE TABLE public.invitations (
    id uuid NOT NULL,
    email text NOT NULL,
    org_id uuid,
    org_role text,
    user_role text DEFAULT 'user'::text NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.members (
    id uuid NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.model_columns (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    table_id uuid NOT NULL,
    logical_name text NOT NULL,
    physical_name text NOT NULL,
    type text NOT NULL,
    is_pk boolean NOT NULL,
    auto_increment boolean NOT NULL,
    nullable boolean NOT NULL,
    default_value text,
    "order" integer NOT NULL,
    comment text,
    domain_id uuid,
    custom jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE public.model_custom_fields (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL,
    target text NOT NULL,
    type text NOT NULL,
    options jsonb NOT NULL,
    required boolean NOT NULL,
    default_value text,
    "order" integer NOT NULL,
    origin jsonb
);
CREATE TABLE public.model_domains (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL,
    category text,
    logical_type text NOT NULL,
    dialect_types jsonb NOT NULL,
    default_value text,
    allowed_values jsonb NOT NULL,
    description text,
    origin jsonb
);
CREATE TABLE public.model_indexes (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    table_id uuid NOT NULL,
    name text NOT NULL,
    columns jsonb NOT NULL,
    "unique" boolean NOT NULL
);
CREATE TABLE public.model_notes (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    content text NOT NULL,
    "position" jsonb NOT NULL,
    color text NOT NULL
);
CREATE TABLE public.model_relationships (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    parent_table_id uuid NOT NULL,
    child_table_id uuid NOT NULL,
    column_mappings jsonb NOT NULL,
    cardinality text NOT NULL,
    identifying boolean NOT NULL,
    name text
);
CREATE TABLE public.model_table_groups (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL,
    color text NOT NULL,
    comment text,
    alias text DEFAULT ''::text NOT NULL
);
CREATE TABLE public.model_tables (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    logical_name text NOT NULL,
    physical_name text NOT NULL,
    comment text,
    group_id uuid,
    "position" jsonb NOT NULL,
    group_position jsonb,
    custom jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE public.model_terms (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    logical_name text NOT NULL,
    physical_name text NOT NULL,
    domain_id uuid,
    description text,
    origin jsonb
);
CREATE TABLE public.model_words (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    logical_name text NOT NULL,
    abbreviation text NOT NULL,
    description text,
    origin jsonb,
    english_name text
);
CREATE TABLE public.organizations (
    id uuid NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.password_reset_tokens (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.project_members (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    member_id uuid NOT NULL,
    role text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.projects (
    id uuid NOT NULL,
    org_id uuid NOT NULL,
    name text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    dialects jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    naming_rules jsonb DEFAULT '{"case": "UPPER_SNAKE", "separator": "_", "maxLengthBytes": 30, "logicalSeparator": "_", "tableLogicalTemplate": "", "tablePhysicalTemplate": ""}'::jsonb NOT NULL,
    table_options jsonb DEFAULT '{"mssql": "", "mysql": "", "oracle": "", "postgresql": ""}'::jsonb NOT NULL
);
CREATE TABLE public.promotion_requests (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    library_id uuid NOT NULL,
    requester_id uuid NOT NULL,
    entity_ids jsonb NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    resolved_by uuid,
    resolved_at timestamp with time zone,
    resolution_note text DEFAULT ''::text NOT NULL,
    approved_entity_ids jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.resource_items (
    id uuid NOT NULL,
    library_id uuid NOT NULL,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.resource_libraries (
    id uuid NOT NULL,
    scope text NOT NULL,
    org_id uuid,
    name text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.revisions (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    seq integer NOT NULL,
    actor_user_id uuid NOT NULL,
    source text NOT NULL,
    ops jsonb NOT NULL,
    summary text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.sessions (
    id text NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.snapshots (
    id uuid NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    revision_seq integer NOT NULL,
    model jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.users (
    id uuid NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    role text DEFAULT 'user'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL
);
ALTER TABLE ONLY drizzle.__drizzle_migrations ALTER COLUMN id SET DEFAULT nextval('drizzle.__drizzle_migrations_id_seq'::regclass);
-- Data for Name: __drizzle_migrations; Type: TABLE DATA; Schema: drizzle; Owner: -
INSERT INTO drizzle.__drizzle_migrations VALUES (1, '9bde73deb7687c991bd595a50d6d4cbba68a951b3a00b6138899e0a1386ffd74', 1784795420534);
INSERT INTO drizzle.__drizzle_migrations VALUES (2, '86b08dfd45e7e351608aa4b84987cda83d2637347d63edf7444f34ae65f6a75e', 1784814756749);
INSERT INTO drizzle.__drizzle_migrations VALUES (3, '7d4a2fe906e8ef8dd67d9d6e65431b32caec68904615ecba1edc914c5d3c9a0c', 1784859791764);
INSERT INTO drizzle.__drizzle_migrations VALUES (4, '445ef8533d276be5c029d661d8354173231a6bbfb79c1b1f4619813dd3c30f4d', 1784954642363);
INSERT INTO drizzle.__drizzle_migrations VALUES (5, 'd6ea382f1bc0ccfd4533317afb6e7f7d82b87c31bf161f39db6dede6c4a822eb', 1784988528760);
INSERT INTO drizzle.__drizzle_migrations VALUES (6, 'a2781e0a77701899629769c0d43d49a953c0cfc51885b2114eb85c59fae76abf', 1784999989246);
INSERT INTO drizzle.__drizzle_migrations VALUES (7, '918c230a1b928fbf9b35edd9b3de8e175a8bbbb1f94fa2cb2e0f8a1fc00fb76f', 1785119532378);
INSERT INTO drizzle.__drizzle_migrations VALUES (8, '026a214800bfcf88ccfddafb810380583c3475db403b5191f965ca0c5fd2fb6d', 1785207604776);
INSERT INTO drizzle.__drizzle_migrations VALUES (9, '9abe0010e7e7d317c0844a6b1c58d6a96cff690fd3a4440a34223750db160866', 1785213928975);
INSERT INTO drizzle.__drizzle_migrations VALUES (10, '3114dc754f7bd95e48b54f52edc8282866429e93e7e8c5545c54fe69891296fb', 1785215749131);
INSERT INTO drizzle.__drizzle_migrations VALUES (11, '8795502db68705312e9532417c2801c0cce90500b1aca52c5cf4c632d6a2a7dc', 1785749877048);
INSERT INTO drizzle.__drizzle_migrations VALUES (12, '5d0305940ac29e4da2afc3e72016e3ba7106942785cb66c6dc976991ccfd2522', 1785853892165);
INSERT INTO drizzle.__drizzle_migrations VALUES (13, '513b0fd5364927aa1ac3b9d28afa3b1f8586586b464436ea6061c06570e55a8f', 1786010364847);
INSERT INTO drizzle.__drizzle_migrations VALUES (14, '64aa371dcd6a4d26d393658f3febff7923e63b379236fcac8b8f9a291a9cd4ec', 1786885266244);
INSERT INTO drizzle.__drizzle_migrations VALUES (15, '3ea862ffdf45af13bf59f903e66a7da111bc8e6203653a8950d5d47dcd9965e2', 1788433354934);
INSERT INTO drizzle.__drizzle_migrations VALUES (16, '95dd8fc58208a4294da820a402a9979a7b8b8dba8e5c3291a9240c5b57d0de57', 1790235374046);
-- Data for Name: access_tokens; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.access_tokens VALUES ('01a2ac2f-2388-7524-ac57-87a4f940b939', '01a2ac2f-1938-77a5-ba24-e2ed3248bee3', 'cli', '75cf610fa6afc4d2357ec9076d27e7872c9f77d38ca703e4c7fc05911a9f7729', '2026-12-25 07:51:40.169448+00', NULL, NULL);
-- Data for Name: invitations; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.invitations VALUES ('01a2ac2f-1863-71e9-a687-f903d4d39f54', 'alice@t.dev', NULL, NULL, 'user', '067d038ac9cf2e9335df66a5db39a643ff6ee52ff73ab8d270c2922899d23e3d', '2027-01-01 07:51:37.315+00', '2026-12-25 07:51:37.548+00', '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2026-12-25 07:51:37.31771+00');
INSERT INTO public.invitations VALUES ('01a2ac2f-19ec-7f51-a85a-11bbf9a44fa5', 'bob@t.dev', NULL, NULL, 'user', '7e8710596608705779f6da67fd17eef88be8d8c29b970ba5fdacb54ee8e3f090', '2027-01-01 07:51:37.708+00', '2026-12-25 07:51:37.789+00', '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2026-12-25 07:51:37.70882+00');
INSERT INTO public.invitations VALUES ('01a2ac2f-1af8-7537-bc4d-b59575e271d9', 'both@t.dev', NULL, NULL, 'user', 'f3a1a750f17bb872cd0ce33577e602c898467b3ebf30ab8a10bd5849da5ab1f1', '2027-01-01 07:51:37.976+00', '2026-12-25 07:51:38.076+00', '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2026-12-25 07:51:37.978114+00');
INSERT INTO public.invitations VALUES ('01a2ac2f-1c30-7410-811a-10f3ff92b9a3', 'viewer@t.dev', NULL, NULL, 'user', 'aad9795de4dd8e8e86baadeab48c469272569541cd0bfd84a9392e067e38e1e9', '2027-01-01 07:51:38.288+00', '2026-12-25 07:51:38.429+00', '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2026-12-25 07:51:38.289315+00');
INSERT INTO public.invitations VALUES ('01a2ac2f-1d91-7997-9751-460130aa4255', 'gone@t.dev', NULL, NULL, 'user', 'a793ac0c97e3aba95d7f04c95ed651fc534b77e4067354e8c645d2b3f2f1c002', '2027-01-01 07:51:38.641+00', '2026-12-25 07:51:38.954+00', '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2026-12-25 07:51:38.64426+00');
INSERT INTO public.invitations VALUES ('01a2ac2f-23b0-7a9b-863f-d36ca3af4643', 'invited@t.dev', '01a2ac2f-1f96-763f-ba1f-6200d641e9fe', 'member', 'user', '91fc489a9239a250c4b20576c7b58df2fb9afd2f44f2f9407ef5ad5437746b6f', '2027-01-01 07:51:40.208+00', NULL, '01a2ac2f-1938-77a5-ba24-e2ed3248bee3', '2026-12-25 07:51:40.209151+00');
INSERT INTO public.invitations VALUES ('01a2ac2f-23d8-763b-86ee-74dbf2b8d43d', 'service@t.dev', NULL, NULL, 'user', '4a7c8c1b595023943bb834571e1d840d47d4be891fbc63f2f3bba0040db4c9c3', '2027-01-01 07:51:40.248+00', NULL, '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2026-12-25 07:51:40.26431+00');
-- Data for Name: members; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.members VALUES ('01a2ac2f-11d4-75a4-9db8-2f8ec7fa03af', '01a2ac2f-11c8-7a77-b0cb-02610055d890', '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', 'owner', '2026-12-25 07:51:35.605897+00');
INSERT INTO public.members VALUES ('01a2ac2f-1945-7be0-9c22-d0528bb6e658', '01a2ac2f-193f-7784-9f52-d54dbe8b0ce0', '01a2ac2f-1938-77a5-ba24-e2ed3248bee3', 'owner', '2026-12-25 07:51:37.361237+00');
INSERT INTO public.members VALUES ('01a2ac2f-1a3c-7791-940f-de654b5c8887', '01a2ac2f-1a3b-7429-bf5c-fc861db4457b', '01a2ac2f-1a3b-7429-bf5c-fc8520248a48', 'owner', '2026-12-25 07:51:37.729576+00');
INSERT INTO public.members VALUES ('01a2ac2f-1b5c-71fb-b5cd-9e8268219922', '01a2ac2f-1b5b-753b-ad82-07f36c3fc01d', '01a2ac2f-1b5b-753b-ad82-07f258105ac2', 'owner', '2026-12-25 07:51:38.021519+00');
INSERT INTO public.members VALUES ('01a2ac2f-1cb7-7053-a2c6-0163ca82dcfc', '01a2ac2f-1cb4-770a-9d34-e62372120fa0', '01a2ac2f-1caf-70b0-98f8-144dbf48c8c2', 'owner', '2026-12-25 07:51:38.313947+00');
INSERT INTO public.members VALUES ('01a2ac2f-1ec7-7783-8920-91177cfe78b1', '01a2ac2f-1ec0-76e4-862c-cb7849e43562', '01a2ac2f-1ebd-78a4-913a-e3b4b332868a', 'owner', '2026-12-25 07:51:38.663706+00');
INSERT INTO public.members VALUES ('01a2ac2f-1f99-78f4-b6e2-22a1f713d75a', '01a2ac2f-1f96-763f-ba1f-6200d641e9fe', '01a2ac2f-1938-77a5-ba24-e2ed3248bee3', 'owner', '2026-12-25 07:51:39.157574+00');
INSERT INTO public.members VALUES ('01a2ac2f-1fbd-763f-a6a4-591e90f0a748', '01a2ac2f-1f96-763f-ba1f-6200d641e9fe', '01a2ac2f-1b5b-753b-ad82-07f258105ac2', 'member', '2026-12-25 07:51:39.199474+00');
INSERT INTO public.members VALUES ('01a2ac2f-1fdf-720c-a3e6-fcc4ff3083ab', '01a2ac2f-1f96-763f-ba1f-6200d641e9fe', '01a2ac2f-1caf-70b0-98f8-144dbf48c8c2', 'member', '2026-12-25 07:51:39.23256+00');
INSERT INTO public.members VALUES ('01a2ac2f-201f-7531-83b5-24a9e8709f52', '01a2ac2f-1f96-763f-ba1f-6200d641e9fe', '01a2ac2f-1ebd-78a4-913a-e3b4b332868a', 'admin', '2026-12-25 07:51:39.299443+00');
INSERT INTO public.members VALUES ('01a2ac2f-2186-775d-ae7b-cbd6233c6152', '01a2ac2f-2184-7ba0-90d8-8098e90c3a29', '01a2ac2f-1a3b-7429-bf5c-fc8520248a48', 'owner', '2026-12-25 07:51:39.651795+00');
INSERT INTO public.members VALUES ('01a2ac2f-21a7-7165-956c-227915bd4ef7', '01a2ac2f-2184-7ba0-90d8-8098e90c3a29', '01a2ac2f-1b5b-753b-ad82-07f258105ac2', 'admin', '2026-12-25 07:51:39.688166+00');
-- Data for Name: model_columns; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_columns VALUES ('cfb10850-eeab-4873-967b-e87c58511059', '01a2ac2f-205c-7be1-9791-5253742672e4', '31746fe6-9649-4089-9b95-d03c83bf6667', 'ID', 'ID', 'BIGINT', true, false, false, NULL, 0, NULL, 'b1287455-d4f6-4d15-9e62-ea1880280836', '{}');
INSERT INTO public.model_columns VALUES ('a0bf81fa-5e53-4f98-81b7-6a230f63af6c', '01a2ac2f-205c-7be1-9791-5253742672e4', '1eda598c-a820-40f3-979c-ce9b3144477c', 'ID', 'ID', 'BIGINT', true, false, false, NULL, 0, NULL, NULL, '{}');
INSERT INTO public.model_columns VALUES ('6c98992f-fd51-4b7b-8b18-4aad3de966b2', '01a2ac2f-205c-7be1-9791-5253742672e4', '1eda598c-a820-40f3-979c-ce9b3144477c', 'MEMBER_ID', 'MEMBER_ID', 'BIGINT', false, false, true, NULL, 1, NULL, 'b1287455-d4f6-4d15-9e62-ea1880280836', '{}');
INSERT INTO public.model_columns VALUES ('360b47ac-e0e4-4364-b666-61d373ea342c', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '432eceed-c72b-465d-9ac1-f9bbe4bc48a1', 'ID', 'ID', 'BIGINT', true, false, false, NULL, 0, NULL, '3af8ed31-bef8-47f5-8907-40edbcbc246a', '{}');
INSERT INTO public.model_columns VALUES ('75bab95b-1daf-4fe2-9f1b-64229dfb83ba', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7', 'ID', 'ID', 'BIGINT', true, false, false, NULL, 0, NULL, NULL, '{}');
INSERT INTO public.model_columns VALUES ('13ce1c00-cb00-4334-a299-8021a92f3918', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7', 'MEMBER_ID', 'MEMBER_ID', 'BIGINT', false, false, true, NULL, 1, NULL, '3af8ed31-bef8-47f5-8907-40edbcbc246a', '{}');
-- Data for Name: model_custom_fields; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_custom_fields VALUES ('9a2565aa-0780-47d2-a5e4-a4c5d75399af', '01a2ac2f-205c-7be1-9791-5253742672e4', '비고', 'table', 'text', '[]', false, NULL, 0, NULL);
INSERT INTO public.model_custom_fields VALUES ('02c0d247-09ae-4aaf-91e3-f26f9702ad21', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '비고', 'table', 'text', '[]', false, NULL, 0, NULL);
-- Data for Name: model_domains; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_domains VALUES ('b1287455-d4f6-4d15-9e62-ea1880280836', '01a2ac2f-205c-7be1-9791-5253742672e4', '식별번호', NULL, 'BIGINT', '{"mssql": null, "mysql": null, "oracle": null, "postgresql": null}', NULL, '[]', NULL, NULL);
INSERT INTO public.model_domains VALUES ('3af8ed31-bef8-47f5-8907-40edbcbc246a', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '식별번호', NULL, 'BIGINT', '{"mssql": null, "mysql": null, "oracle": null, "postgresql": null}', NULL, '[]', NULL, NULL);
-- Data for Name: model_indexes; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_indexes VALUES ('270e7bb6-c94b-4285-8ac8-a42542e20bca', '01a2ac2f-205c-7be1-9791-5253742672e4', '1eda598c-a820-40f3-979c-ce9b3144477c', 'IX_ORDERS', '[{"columnId": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "direction": "asc"}]', false);
INSERT INTO public.model_indexes VALUES ('dbaec91c-a66a-4374-b2e4-0d4eed0a3a5a', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7', 'IX_ORDERS', '[{"columnId": "13ce1c00-cb00-4334-a299-8021a92f3918", "direction": "asc"}]', false);
-- Data for Name: model_notes; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_notes VALUES ('22d46b05-33a2-4edc-9279-9c865642ea00', '01a2ac2f-205c-7be1-9791-5253742672e4', '메모', '{"x": 0, "y": 300}', '#fff');
INSERT INTO public.model_notes VALUES ('7e22598a-b0c9-4f46-be92-d3294f9b5c86', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '메모', '{"x": 0, "y": 300}', '#fff');
-- Data for Name: model_relationships; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_relationships VALUES ('b6f1273f-a4c1-4aed-9366-ea48c06c0bfc', '01a2ac2f-205c-7be1-9791-5253742672e4', '31746fe6-9649-4089-9b95-d03c83bf6667', '1eda598c-a820-40f3-979c-ce9b3144477c', '[{"childColumnId": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "parentColumnId": "cfb10850-eeab-4873-967b-e87c58511059"}]', '1:N', false, NULL);
INSERT INTO public.model_relationships VALUES ('cf2966e3-18c9-4820-b5dc-bb7ffe9e64a0', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '432eceed-c72b-465d-9ac1-f9bbe4bc48a1', '896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7', '[{"childColumnId": "13ce1c00-cb00-4334-a299-8021a92f3918", "parentColumnId": "360b47ac-e0e4-4364-b666-61d373ea342c"}]', '1:N', false, NULL);
-- Data for Name: model_table_groups; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_table_groups VALUES ('293e1904-dede-4b4e-adee-83f22b9ee2fb', '01a2ac2f-205c-7be1-9791-5253742672e4', '회원', '#aabbcc', NULL, '');
INSERT INTO public.model_table_groups VALUES ('955d2537-ab69-4bb1-85f2-8294cf21318c', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '회원', '#aabbcc', NULL, '');
-- Data for Name: model_tables; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_tables VALUES ('31746fe6-9649-4089-9b95-d03c83bf6667', '01a2ac2f-205c-7be1-9791-5253742672e4', '회원', 'MEMBER', NULL, '293e1904-dede-4b4e-adee-83f22b9ee2fb', '{"x": 0, "y": 0}', NULL, '{"9a2565aa-0780-47d2-a5e4-a4c5d75399af": "메모"}');
INSERT INTO public.model_tables VALUES ('1eda598c-a820-40f3-979c-ce9b3144477c', '01a2ac2f-205c-7be1-9791-5253742672e4', '주문', 'ORDERS', '주문서', NULL, '{"x": 300, "y": 0}', NULL, '{}');
INSERT INTO public.model_tables VALUES ('432eceed-c72b-465d-9ac1-f9bbe4bc48a1', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '회원', 'MEMBER', NULL, '955d2537-ab69-4bb1-85f2-8294cf21318c', '{"x": 0, "y": 0}', NULL, '{"02c0d247-09ae-4aaf-91e3-f26f9702ad21": "메모"}');
INSERT INTO public.model_tables VALUES ('896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '주문', 'ORDERS', '주문서', NULL, '{"x": 300, "y": 0}', NULL, '{}');
-- Data for Name: model_terms; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_terms VALUES ('c48ee4de-64e3-431b-9fa9-4c70de25eb82', '01a2ac2f-205c-7be1-9791-5253742672e4', '회원번호', 'MBR_NO', 'b1287455-d4f6-4d15-9e62-ea1880280836', NULL, NULL);
INSERT INTO public.model_terms VALUES ('8a3c3bef-3289-41a5-8772-03b172113e5c', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '회원번호', 'MBR_NO', '3af8ed31-bef8-47f5-8907-40edbcbc246a', NULL, NULL);
-- Data for Name: model_words; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.model_words VALUES ('26eb819e-f8a3-46bd-bcbb-0e67c51ce544', '01a2ac2f-205c-7be1-9791-5253742672e4', 'A팀단어', 'WRD', NULL, NULL, NULL);
INSERT INTO public.model_words VALUES ('1b65608a-c189-4d1c-a199-0b34c164605e', '01a2ac2f-205c-7be1-9791-5253742672e4', '회원', 'MBR', NULL, NULL, NULL);
INSERT INTO public.model_words VALUES ('c4091058-95a4-489c-8275-dd32f0b3cd81', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', 'B팀단어', 'WRD', NULL, NULL, NULL);
INSERT INTO public.model_words VALUES ('0e8e456c-e294-41c8-a0ee-c32694b76f8c', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '회원', 'MBR', NULL, NULL, NULL);
-- Data for Name: organizations; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.organizations VALUES ('01a2ac2f-11c8-7a77-b0cb-02610055d890', '관리자의 공간', 'personal', '2026-12-25 07:51:35.605897+00');
INSERT INTO public.organizations VALUES ('01a2ac2f-193f-7784-9f52-d54dbe8b0ce0', 'alice의 공간', 'personal', '2026-12-25 07:51:37.361237+00');
INSERT INTO public.organizations VALUES ('01a2ac2f-1a3b-7429-bf5c-fc861db4457b', 'bob의 공간', 'personal', '2026-12-25 07:51:37.729576+00');
INSERT INTO public.organizations VALUES ('01a2ac2f-1b5b-753b-ad82-07f36c3fc01d', 'both의 공간', 'personal', '2026-12-25 07:51:38.021519+00');
INSERT INTO public.organizations VALUES ('01a2ac2f-1cb4-770a-9d34-e62372120fa0', 'viewer의 공간', 'personal', '2026-12-25 07:51:38.313947+00');
INSERT INTO public.organizations VALUES ('01a2ac2f-1ec0-76e4-862c-cb7849e43562', 'gone의 공간', 'personal', '2026-12-25 07:51:38.663706+00');
INSERT INTO public.organizations VALUES ('01a2ac2f-1f96-763f-ba1f-6200d641e9fe', 'A팀', 'team', '2026-12-25 07:51:39.157574+00');
INSERT INTO public.organizations VALUES ('01a2ac2f-2184-7ba0-90d8-8098e90c3a29', 'B팀', 'team', '2026-12-25 07:51:39.651795+00');
-- Data for Name: password_reset_tokens; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.password_reset_tokens VALUES ('01a2ac2f-2441-70a0-99fb-75041270b07a', '01a2ac2f-1caf-70b0-98f8-144dbf48c8c2', '7501e61607afcda7ca164598c9b90c755afc2cb5ce2537ca3979d547967d720e', '2026-12-26 07:51:40.353+00', NULL, '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2026-12-25 07:51:40.353956+00');
-- Data for Name: project_members; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.project_members VALUES ('01a2ac2f-2062-752b-bafb-d1481d895183', '01a2ac2f-205c-7be1-9791-5253742672e4', '01a2ac2f-1f99-78f4-b6e2-22a1f713d75a', 'admin', '2026-12-25 07:51:39.352954+00');
INSERT INTO public.project_members VALUES ('01a2ac2f-21c4-71f2-b779-5e94f2da0b36', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', '01a2ac2f-2186-775d-ae7b-cbd6233c6152', 'admin', '2026-12-25 07:51:39.714905+00');
INSERT INTO public.project_members VALUES ('01a2ac2f-232d-7bb8-a5ee-37c5777da6a8', '01a2ac2f-205c-7be1-9791-5253742672e4', '01a2ac2f-1fbd-763f-a6a4-591e90f0a748', 'editor', '2026-12-25 07:51:40.07735+00');
INSERT INTO public.project_members VALUES ('01a2ac2f-233d-72e7-9d3c-2789cf468ddb', '01a2ac2f-205c-7be1-9791-5253742672e4', '01a2ac2f-1fdf-720c-a3e6-fcc4ff3083ab', 'viewer', '2026-12-25 07:51:40.093444+00');
-- Data for Name: projects; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.projects VALUES ('01a2ac2f-205c-7be1-9791-5253742672e4', '01a2ac2f-1f96-763f-ba1f-6200d641e9fe', 'A팀 프로젝트', '', '["postgresql", "mysql"]', '2026-12-25 07:51:39.352954+00', '{"case": "UPPER_SNAKE", "separator": "_", "maxLengthBytes": 30, "logicalSeparator": "_", "tableLogicalTemplate": "", "tablePhysicalTemplate": ""}', '{"mssql": "", "mysql": "", "oracle": "", "postgresql": ""}');
INSERT INTO public.projects VALUES ('01a2ac2f-21c3-7bd2-9453-95bee33084dd', '01a2ac2f-2184-7ba0-90d8-8098e90c3a29', 'B팀 프로젝트', '', '["postgresql", "mysql"]', '2026-12-25 07:51:39.714905+00', '{"case": "UPPER_SNAKE", "separator": "_", "maxLengthBytes": 30, "logicalSeparator": "_", "tableLogicalTemplate": "", "tablePhysicalTemplate": ""}', '{"mssql": "", "mysql": "", "oracle": "", "postgresql": ""}');
-- Data for Name: promotion_requests; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.promotion_requests VALUES ('01a2ac2f-2365-75e8-b918-46f543661e32', '01a2ac2f-205c-7be1-9791-5253742672e4', '01a2ac2f-2159-7a30-9cba-d04e0b225bae', '01a2ac2f-1b5b-753b-ad82-07f258105ac2', '["26eb819e-f8a3-46bd-bcbb-0e67c51ce544"]', '올려 주세요', 'pending', NULL, NULL, '', NULL, '2026-12-25 07:51:40.134326+00', '2026-12-25 07:51:40.134326+00');
-- Data for Name: resource_items; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e51efe71348', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'domain', '{"name": "식별번호", "category": "번호", "description": "순번형 식별자", "logicalType": "BIGINT", "defaultValue": null, "dialectTypes": {"mssql": null, "mysql": null, "oracle": null, "postgresql": null}, "allowedValues": []}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5275beab83', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'domain', '{"name": "이름100", "category": "명칭", "description": "일반 명칭", "logicalType": "VARCHAR(100)", "defaultValue": null, "dialectTypes": {"mssql": null, "mysql": null, "oracle": null, "postgresql": null}, "allowedValues": []}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5337e80497', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'domain', '{"name": "금액", "category": "수량/금액", "description": "통화 금액", "logicalType": "DECIMAL(15,2)", "defaultValue": "0", "dialectTypes": {"mssql": null, "mysql": null, "oracle": null, "postgresql": null}, "allowedValues": []}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e54d7c6ed56', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'word', '{"description": null, "logicalName": "회원", "abbreviation": "MBR"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e55e622ebf7', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'word', '{"description": null, "logicalName": "주문", "abbreviation": "ORD"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5634c4f798', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'word', '{"description": null, "logicalName": "번호", "abbreviation": "NO"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5786548ce4', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'word', '{"description": null, "logicalName": "이름", "abbreviation": "NM"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e585722b005', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'word', '{"description": null, "logicalName": "금액", "abbreviation": "AMT"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e59321ee936', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'word', '{"description": null, "logicalName": "일자", "abbreviation": "DT"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5ac51ec8d7', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'term', '{"domainId": "01a2ac2f-120f-7007-a26a-0e51efe71348", "description": null, "logicalName": "회원번호", "physicalName": "MBR_NO"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5bcf47e883', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'term', '{"domainId": "01a2ac2f-120f-7007-a26a-0e5275beab83", "description": null, "logicalName": "회원명", "physicalName": "MBR_NM"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5ceddd5570', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'term', '{"domainId": "01a2ac2f-120f-7007-a26a-0e5337e80497", "description": null, "logicalName": "주문금액", "physicalName": "ORD_AMT"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5dfddea2c4', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'customField', '{"name": "개인정보여부", "type": "select", "target": "column", "options": ["해당없음", "개인정보", "민감정보"], "required": false, "defaultValue": "해당없음"}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-120f-7007-a26a-0e5e89672df7', '01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'customField', '{"name": "비고", "type": "text", "target": "table", "options": [], "required": false, "defaultValue": null}', 1, '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-2167-70f7-b582-5730c48605d8', '01a2ac2f-2159-7a30-9cba-d04e0b225bae', 'word', '{"description": null, "englishName": null, "logicalName": "상품", "abbreviation": "PRD"}', 1, '2026-12-25 07:51:39.623432+00', '2026-12-25 07:51:39.623432+00');
INSERT INTO public.resource_items VALUES ('01a2ac2f-2303-78e4-9f7e-28e7344417cc', '01a2ac2f-22cf-7ff5-ae5e-71327de32247', 'word', '{"description": null, "englishName": null, "logicalName": "상품", "abbreviation": "PRD"}', 1, '2026-12-25 07:51:40.036914+00', '2026-12-25 07:51:40.036914+00');
-- Data for Name: resource_libraries; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.resource_libraries VALUES ('01a2ac2f-1206-78b9-9368-3ecee0d725e9', 'global', NULL, '표준 사전(예시)', '가져오기·재동기화를 시험해 볼 수 있는 예시 데이터입니다. 행안부 표준 사전 실데이터는 별도 소싱 예정입니다.', '2026-12-25 07:51:35.668237+00', '2026-12-25 07:51:35.668237+00');
INSERT INTO public.resource_libraries VALUES ('01a2ac2f-2159-7a30-9cba-d04e0b225bae', 'org', '01a2ac2f-1f96-763f-ba1f-6200d641e9fe', 'A팀 사전', '', '2026-12-25 07:51:39.609859+00', '2026-12-25 07:51:39.625+00');
INSERT INTO public.resource_libraries VALUES ('01a2ac2f-22cf-7ff5-ae5e-71327de32247', 'org', '01a2ac2f-2184-7ba0-90d8-8098e90c3a29', 'B팀 사전', '', '2026-12-25 07:51:39.983358+00', '2026-12-25 07:51:40.047+00');
-- Data for Name: revisions; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.revisions VALUES ('01a2ac2f-2104-784f-b0b6-1b478837fca2', '01a2ac2f-205c-7be1-9791-5253742672e4', 1, '01a2ac2f-1938-77a5-ba24-e2ed3248bee3', 'web', '[{"data": {"id": "9a2565aa-0780-47d2-a5e4-a4c5d75399af", "name": "비고", "type": "text", "order": 0, "origin": null, "target": "table", "options": [], "required": false, "defaultValue": null}, "action": "create", "entity": "customField", "entityId": "9a2565aa-0780-47d2-a5e4-a4c5d75399af"}, {"data": {"id": "b1287455-d4f6-4d15-9e62-ea1880280836", "name": "식별번호", "origin": null, "category": null, "description": null, "logicalType": "BIGINT", "defaultValue": null, "dialectTypes": {"mssql": null, "mysql": null, "oracle": null, "postgresql": null}, "allowedValues": []}, "action": "create", "entity": "domain", "entityId": "b1287455-d4f6-4d15-9e62-ea1880280836"}, {"data": {"id": "26eb819e-f8a3-46bd-bcbb-0e67c51ce544", "origin": null, "description": null, "englishName": null, "logicalName": "A팀단어", "abbreviation": "WRD"}, "action": "create", "entity": "word", "entityId": "26eb819e-f8a3-46bd-bcbb-0e67c51ce544"}, {"data": {"id": "1b65608a-c189-4d1c-a199-0b34c164605e", "origin": null, "description": null, "englishName": null, "logicalName": "회원", "abbreviation": "MBR"}, "action": "create", "entity": "word", "entityId": "1b65608a-c189-4d1c-a199-0b34c164605e"}, {"data": {"id": "c48ee4de-64e3-431b-9fa9-4c70de25eb82", "origin": null, "domainId": "b1287455-d4f6-4d15-9e62-ea1880280836", "description": null, "logicalName": "회원번호", "physicalName": "MBR_NO"}, "action": "create", "entity": "term", "entityId": "c48ee4de-64e3-431b-9fa9-4c70de25eb82"}, {"data": {"id": "293e1904-dede-4b4e-adee-83f22b9ee2fb", "name": "회원", "alias": "", "color": "#aabbcc", "comment": null}, "action": "create", "entity": "tableGroup", "entityId": "293e1904-dede-4b4e-adee-83f22b9ee2fb"}, {"data": {"id": "31746fe6-9649-4089-9b95-d03c83bf6667", "custom": {"9a2565aa-0780-47d2-a5e4-a4c5d75399af": "메모"}, "comment": null, "groupId": "293e1904-dede-4b4e-adee-83f22b9ee2fb", "position": {"x": 0, "y": 0}, "logicalName": "회원", "physicalName": "MEMBER", "groupPosition": null}, "action": "create", "entity": "table", "entityId": "31746fe6-9649-4089-9b95-d03c83bf6667"}, {"data": {"id": "1eda598c-a820-40f3-979c-ce9b3144477c", "custom": {}, "comment": "주문", "groupId": null, "position": {"x": 300, "y": 0}, "logicalName": "주문", "physicalName": "ORDERS", "groupPosition": null}, "action": "create", "entity": "table", "entityId": "1eda598c-a820-40f3-979c-ce9b3144477c"}, {"data": {"id": "cfb10850-eeab-4873-967b-e87c58511059", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "31746fe6-9649-4089-9b95-d03c83bf6667", "domainId": "b1287455-d4f6-4d15-9e62-ea1880280836", "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}, "action": "create", "entity": "column", "entityId": "cfb10850-eeab-4873-967b-e87c58511059"}, {"data": {"id": "a0bf81fa-5e53-4f98-81b7-6a230f63af6c", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "1eda598c-a820-40f3-979c-ce9b3144477c", "domainId": null, "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}, "action": "create", "entity": "column", "entityId": "a0bf81fa-5e53-4f98-81b7-6a230f63af6c"}, {"data": {"id": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "isPk": false, "type": "BIGINT", "order": 1, "custom": {}, "comment": null, "tableId": "1eda598c-a820-40f3-979c-ce9b3144477c", "domainId": "b1287455-d4f6-4d15-9e62-ea1880280836", "nullable": true, "logicalName": "MEMBER_ID", "defaultValue": null, "physicalName": "MEMBER_ID", "autoIncrement": false}, "action": "create", "entity": "column", "entityId": "6c98992f-fd51-4b7b-8b18-4aad3de966b2"}, {"data": {"id": "b6f1273f-a4c1-4aed-9366-ea48c06c0bfc", "name": null, "cardinality": "1:N", "identifying": false, "childTableId": "1eda598c-a820-40f3-979c-ce9b3144477c", "parentTableId": "31746fe6-9649-4089-9b95-d03c83bf6667", "columnMappings": [{"childColumnId": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "parentColumnId": "cfb10850-eeab-4873-967b-e87c58511059"}]}, "action": "create", "entity": "relationship", "entityId": "b6f1273f-a4c1-4aed-9366-ea48c06c0bfc"}, {"data": {"id": "270e7bb6-c94b-4285-8ac8-a42542e20bca", "name": "IX_ORDERS", "unique": false, "columns": [{"columnId": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "direction": "asc"}], "tableId": "1eda598c-a820-40f3-979c-ce9b3144477c"}, "action": "create", "entity": "index", "entityId": "270e7bb6-c94b-4285-8ac8-a42542e20bca"}, {"data": {"id": "22d46b05-33a2-4edc-9279-9c865642ea00", "color": "#fff", "content": "메모", "position": {"x": 0, "y": 300}}, "action": "create", "entity": "note", "entityId": "22d46b05-33a2-4edc-9279-9c865642ea00"}]', '커스텀 항목 생성 외 13건', '2026-12-25 07:51:39.392368+00');
INSERT INTO public.revisions VALUES ('01a2ac2f-213f-7302-a7a8-bf16547eb7e3', '01a2ac2f-205c-7be1-9791-5253742672e4', 2, '01a2ac2f-1938-77a5-ba24-e2ed3248bee3', 'web', '[{"action": "update", "entity": "table", "changes": {"comment": {"to": "주문서", "from": "주문"}}, "entityId": "1eda598c-a820-40f3-979c-ce9b3144477c"}]', '테이블 수정', '2026-12-25 07:51:39.577066+00');
INSERT INTO public.revisions VALUES ('01a2ac2f-222a-74e1-83d0-f28683c3659c', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', 1, '01a2ac2f-1a3b-7429-bf5c-fc8520248a48', 'web', '[{"data": {"id": "02c0d247-09ae-4aaf-91e3-f26f9702ad21", "name": "비고", "type": "text", "order": 0, "origin": null, "target": "table", "options": [], "required": false, "defaultValue": null}, "action": "create", "entity": "customField", "entityId": "02c0d247-09ae-4aaf-91e3-f26f9702ad21"}, {"data": {"id": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "name": "식별번호", "origin": null, "category": null, "description": null, "logicalType": "BIGINT", "defaultValue": null, "dialectTypes": {"mssql": null, "mysql": null, "oracle": null, "postgresql": null}, "allowedValues": []}, "action": "create", "entity": "domain", "entityId": "3af8ed31-bef8-47f5-8907-40edbcbc246a"}, {"data": {"id": "c4091058-95a4-489c-8275-dd32f0b3cd81", "origin": null, "description": null, "englishName": null, "logicalName": "B팀단어", "abbreviation": "WRD"}, "action": "create", "entity": "word", "entityId": "c4091058-95a4-489c-8275-dd32f0b3cd81"}, {"data": {"id": "0e8e456c-e294-41c8-a0ee-c32694b76f8c", "origin": null, "description": null, "englishName": null, "logicalName": "회원", "abbreviation": "MBR"}, "action": "create", "entity": "word", "entityId": "0e8e456c-e294-41c8-a0ee-c32694b76f8c"}, {"data": {"id": "8a3c3bef-3289-41a5-8772-03b172113e5c", "origin": null, "domainId": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "description": null, "logicalName": "회원번호", "physicalName": "MBR_NO"}, "action": "create", "entity": "term", "entityId": "8a3c3bef-3289-41a5-8772-03b172113e5c"}, {"data": {"id": "955d2537-ab69-4bb1-85f2-8294cf21318c", "name": "회원", "alias": "", "color": "#aabbcc", "comment": null}, "action": "create", "entity": "tableGroup", "entityId": "955d2537-ab69-4bb1-85f2-8294cf21318c"}, {"data": {"id": "432eceed-c72b-465d-9ac1-f9bbe4bc48a1", "custom": {"02c0d247-09ae-4aaf-91e3-f26f9702ad21": "메모"}, "comment": null, "groupId": "955d2537-ab69-4bb1-85f2-8294cf21318c", "position": {"x": 0, "y": 0}, "logicalName": "회원", "physicalName": "MEMBER", "groupPosition": null}, "action": "create", "entity": "table", "entityId": "432eceed-c72b-465d-9ac1-f9bbe4bc48a1"}, {"data": {"id": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "custom": {}, "comment": "주문", "groupId": null, "position": {"x": 300, "y": 0}, "logicalName": "주문", "physicalName": "ORDERS", "groupPosition": null}, "action": "create", "entity": "table", "entityId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7"}, {"data": {"id": "360b47ac-e0e4-4364-b666-61d373ea342c", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "432eceed-c72b-465d-9ac1-f9bbe4bc48a1", "domainId": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}, "action": "create", "entity": "column", "entityId": "360b47ac-e0e4-4364-b666-61d373ea342c"}, {"data": {"id": "75bab95b-1daf-4fe2-9f1b-64229dfb83ba", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "domainId": null, "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}, "action": "create", "entity": "column", "entityId": "75bab95b-1daf-4fe2-9f1b-64229dfb83ba"}, {"data": {"id": "13ce1c00-cb00-4334-a299-8021a92f3918", "isPk": false, "type": "BIGINT", "order": 1, "custom": {}, "comment": null, "tableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "domainId": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "nullable": true, "logicalName": "MEMBER_ID", "defaultValue": null, "physicalName": "MEMBER_ID", "autoIncrement": false}, "action": "create", "entity": "column", "entityId": "13ce1c00-cb00-4334-a299-8021a92f3918"}, {"data": {"id": "cf2966e3-18c9-4820-b5dc-bb7ffe9e64a0", "name": null, "cardinality": "1:N", "identifying": false, "childTableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "parentTableId": "432eceed-c72b-465d-9ac1-f9bbe4bc48a1", "columnMappings": [{"childColumnId": "13ce1c00-cb00-4334-a299-8021a92f3918", "parentColumnId": "360b47ac-e0e4-4364-b666-61d373ea342c"}]}, "action": "create", "entity": "relationship", "entityId": "cf2966e3-18c9-4820-b5dc-bb7ffe9e64a0"}, {"data": {"id": "dbaec91c-a66a-4374-b2e4-0d4eed0a3a5a", "name": "IX_ORDERS", "unique": false, "columns": [{"columnId": "13ce1c00-cb00-4334-a299-8021a92f3918", "direction": "asc"}], "tableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7"}, "action": "create", "entity": "index", "entityId": "dbaec91c-a66a-4374-b2e4-0d4eed0a3a5a"}, {"data": {"id": "7e22598a-b0c9-4f46-be92-d3294f9b5c86", "color": "#fff", "content": "메모", "position": {"x": 0, "y": 300}}, "action": "create", "entity": "note", "entityId": "7e22598a-b0c9-4f46-be92-d3294f9b5c86"}]', '커스텀 항목 생성 외 13건', '2026-12-25 07:51:39.757076+00');
INSERT INTO public.revisions VALUES ('01a2ac2f-22aa-79a8-80f0-d991a639cff3', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', 2, '01a2ac2f-1a3b-7429-bf5c-fc8520248a48', 'web', '[{"action": "update", "entity": "table", "changes": {"comment": {"to": "주문서", "from": "주문"}}, "entityId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7"}]', '테이블 수정', '2026-12-25 07:51:39.925705+00');
-- Data for Name: sessions; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.sessions VALUES ('NUzMm0U93AmW7vqH-sayPEGGp3R_E7C1_fVuLD1ebTY', '01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', '2027-01-08 07:51:37.244+00', '2026-12-25 07:51:37.247664+00');
INSERT INTO public.sessions VALUES ('CmHYuHYZxdISpiD5puEsz3_5CmtI0SYbJxtL4m-GQuU', '01a2ac2f-1938-77a5-ba24-e2ed3248bee3', '2027-01-08 07:51:37.671+00', '2026-12-25 07:51:37.672144+00');
INSERT INTO public.sessions VALUES ('XIJ6UvztzgrT3D2dU1fcL_cPRIRX0AeC1_wh_97A_Ek', '01a2ac2f-1a3b-7429-bf5c-fc8520248a48', '2027-01-08 07:51:37.93+00', '2026-12-25 07:51:37.931094+00');
INSERT INTO public.sessions VALUES ('PUOQDfIKgAINYPfVcH6qvADYd2FJqxpJNAKqBiq57kk', '01a2ac2f-1b5b-753b-ad82-07f258105ac2', '2027-01-08 07:51:38.2+00', '2026-12-25 07:51:38.201735+00');
INSERT INTO public.sessions VALUES ('aW464itP37Zje5ukOy0FjB9ueSROX2_ojHfokWbIRKk', '01a2ac2f-1caf-70b0-98f8-144dbf48c8c2', '2027-01-08 07:51:38.618+00', '2026-12-25 07:51:38.619315+00');
-- Data for Name: snapshots; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.snapshots VALUES ('01a2ac2f-212c-7a7c-99ed-77c0bdc045cf', '01a2ac2f-205c-7be1-9791-5253742672e4', 'v1', '', 1, '{"notes": {"22d46b05-33a2-4edc-9279-9c865642ea00": {"id": "22d46b05-33a2-4edc-9279-9c865642ea00", "color": "#fff", "content": "메모", "position": {"x": 0, "y": 300}}}, "terms": {"c48ee4de-64e3-431b-9fa9-4c70de25eb82": {"id": "c48ee4de-64e3-431b-9fa9-4c70de25eb82", "origin": null, "domainId": "b1287455-d4f6-4d15-9e62-ea1880280836", "description": null, "logicalName": "회원번호", "physicalName": "MBR_NO"}}, "words": {"1b65608a-c189-4d1c-a199-0b34c164605e": {"id": "1b65608a-c189-4d1c-a199-0b34c164605e", "origin": null, "description": null, "englishName": null, "logicalName": "회원", "abbreviation": "MBR"}, "26eb819e-f8a3-46bd-bcbb-0e67c51ce544": {"id": "26eb819e-f8a3-46bd-bcbb-0e67c51ce544", "origin": null, "description": null, "englishName": null, "logicalName": "A팀단어", "abbreviation": "WRD"}}, "tables": {"1eda598c-a820-40f3-979c-ce9b3144477c": {"id": "1eda598c-a820-40f3-979c-ce9b3144477c", "custom": {}, "comment": "주문", "groupId": null, "position": {"x": 300, "y": 0}, "logicalName": "주문", "physicalName": "ORDERS", "groupPosition": null}, "31746fe6-9649-4089-9b95-d03c83bf6667": {"id": "31746fe6-9649-4089-9b95-d03c83bf6667", "custom": {"9a2565aa-0780-47d2-a5e4-a4c5d75399af": "메모"}, "comment": null, "groupId": "293e1904-dede-4b4e-adee-83f22b9ee2fb", "position": {"x": 0, "y": 0}, "logicalName": "회원", "physicalName": "MEMBER", "groupPosition": null}}, "columns": {"6c98992f-fd51-4b7b-8b18-4aad3de966b2": {"id": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "isPk": false, "type": "BIGINT", "order": 1, "custom": {}, "comment": null, "tableId": "1eda598c-a820-40f3-979c-ce9b3144477c", "domainId": "b1287455-d4f6-4d15-9e62-ea1880280836", "nullable": true, "logicalName": "MEMBER_ID", "defaultValue": null, "physicalName": "MEMBER_ID", "autoIncrement": false}, "a0bf81fa-5e53-4f98-81b7-6a230f63af6c": {"id": "a0bf81fa-5e53-4f98-81b7-6a230f63af6c", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "1eda598c-a820-40f3-979c-ce9b3144477c", "domainId": null, "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}, "cfb10850-eeab-4873-967b-e87c58511059": {"id": "cfb10850-eeab-4873-967b-e87c58511059", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "31746fe6-9649-4089-9b95-d03c83bf6667", "domainId": "b1287455-d4f6-4d15-9e62-ea1880280836", "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}}, "domains": {"b1287455-d4f6-4d15-9e62-ea1880280836": {"id": "b1287455-d4f6-4d15-9e62-ea1880280836", "name": "식별번호", "origin": null, "category": null, "description": null, "logicalType": "BIGINT", "defaultValue": null, "dialectTypes": {"mssql": null, "mysql": null, "oracle": null, "postgresql": null}, "allowedValues": []}}, "indexes": {"270e7bb6-c94b-4285-8ac8-a42542e20bca": {"id": "270e7bb6-c94b-4285-8ac8-a42542e20bca", "name": "IX_ORDERS", "unique": false, "columns": [{"columnId": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "direction": "asc"}], "tableId": "1eda598c-a820-40f3-979c-ce9b3144477c"}}, "tableGroups": {"293e1904-dede-4b4e-adee-83f22b9ee2fb": {"id": "293e1904-dede-4b4e-adee-83f22b9ee2fb", "name": "회원", "alias": "", "color": "#aabbcc", "comment": null}}, "customFields": {"9a2565aa-0780-47d2-a5e4-a4c5d75399af": {"id": "9a2565aa-0780-47d2-a5e4-a4c5d75399af", "name": "비고", "type": "text", "order": 0, "origin": null, "target": "table", "options": [], "required": false, "defaultValue": null}}, "relationships": {"b6f1273f-a4c1-4aed-9366-ea48c06c0bfc": {"id": "b6f1273f-a4c1-4aed-9366-ea48c06c0bfc", "name": null, "cardinality": "1:N", "identifying": false, "childTableId": "1eda598c-a820-40f3-979c-ce9b3144477c", "parentTableId": "31746fe6-9649-4089-9b95-d03c83bf6667", "columnMappings": [{"childColumnId": "6c98992f-fd51-4b7b-8b18-4aad3de966b2", "parentColumnId": "cfb10850-eeab-4873-967b-e87c58511059"}]}}}', '2026-12-25 07:51:39.5645+00');
INSERT INTO public.snapshots VALUES ('01a2ac2f-225b-7ba4-8d12-b4baa5cb36ad', '01a2ac2f-21c3-7bd2-9453-95bee33084dd', 'v1', '', 1, '{"notes": {"7e22598a-b0c9-4f46-be92-d3294f9b5c86": {"id": "7e22598a-b0c9-4f46-be92-d3294f9b5c86", "color": "#fff", "content": "메모", "position": {"x": 0, "y": 300}}}, "terms": {"8a3c3bef-3289-41a5-8772-03b172113e5c": {"id": "8a3c3bef-3289-41a5-8772-03b172113e5c", "origin": null, "domainId": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "description": null, "logicalName": "회원번호", "physicalName": "MBR_NO"}}, "words": {"0e8e456c-e294-41c8-a0ee-c32694b76f8c": {"id": "0e8e456c-e294-41c8-a0ee-c32694b76f8c", "origin": null, "description": null, "englishName": null, "logicalName": "회원", "abbreviation": "MBR"}, "c4091058-95a4-489c-8275-dd32f0b3cd81": {"id": "c4091058-95a4-489c-8275-dd32f0b3cd81", "origin": null, "description": null, "englishName": null, "logicalName": "B팀단어", "abbreviation": "WRD"}}, "tables": {"432eceed-c72b-465d-9ac1-f9bbe4bc48a1": {"id": "432eceed-c72b-465d-9ac1-f9bbe4bc48a1", "custom": {"02c0d247-09ae-4aaf-91e3-f26f9702ad21": "메모"}, "comment": null, "groupId": "955d2537-ab69-4bb1-85f2-8294cf21318c", "position": {"x": 0, "y": 0}, "logicalName": "회원", "physicalName": "MEMBER", "groupPosition": null}, "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7": {"id": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "custom": {}, "comment": "주문", "groupId": null, "position": {"x": 300, "y": 0}, "logicalName": "주문", "physicalName": "ORDERS", "groupPosition": null}}, "columns": {"13ce1c00-cb00-4334-a299-8021a92f3918": {"id": "13ce1c00-cb00-4334-a299-8021a92f3918", "isPk": false, "type": "BIGINT", "order": 1, "custom": {}, "comment": null, "tableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "domainId": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "nullable": true, "logicalName": "MEMBER_ID", "defaultValue": null, "physicalName": "MEMBER_ID", "autoIncrement": false}, "360b47ac-e0e4-4364-b666-61d373ea342c": {"id": "360b47ac-e0e4-4364-b666-61d373ea342c", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "432eceed-c72b-465d-9ac1-f9bbe4bc48a1", "domainId": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}, "75bab95b-1daf-4fe2-9f1b-64229dfb83ba": {"id": "75bab95b-1daf-4fe2-9f1b-64229dfb83ba", "isPk": true, "type": "BIGINT", "order": 0, "custom": {}, "comment": null, "tableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "domainId": null, "nullable": false, "logicalName": "ID", "defaultValue": null, "physicalName": "ID", "autoIncrement": false}}, "domains": {"3af8ed31-bef8-47f5-8907-40edbcbc246a": {"id": "3af8ed31-bef8-47f5-8907-40edbcbc246a", "name": "식별번호", "origin": null, "category": null, "description": null, "logicalType": "BIGINT", "defaultValue": null, "dialectTypes": {"mssql": null, "mysql": null, "oracle": null, "postgresql": null}, "allowedValues": []}}, "indexes": {"dbaec91c-a66a-4374-b2e4-0d4eed0a3a5a": {"id": "dbaec91c-a66a-4374-b2e4-0d4eed0a3a5a", "name": "IX_ORDERS", "unique": false, "columns": [{"columnId": "13ce1c00-cb00-4334-a299-8021a92f3918", "direction": "asc"}], "tableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7"}}, "tableGroups": {"955d2537-ab69-4bb1-85f2-8294cf21318c": {"id": "955d2537-ab69-4bb1-85f2-8294cf21318c", "name": "회원", "alias": "", "color": "#aabbcc", "comment": null}}, "customFields": {"02c0d247-09ae-4aaf-91e3-f26f9702ad21": {"id": "02c0d247-09ae-4aaf-91e3-f26f9702ad21", "name": "비고", "type": "text", "order": 0, "origin": null, "target": "table", "options": [], "required": false, "defaultValue": null}}, "relationships": {"cf2966e3-18c9-4820-b5dc-bb7ffe9e64a0": {"id": "cf2966e3-18c9-4820-b5dc-bb7ffe9e64a0", "name": null, "cardinality": "1:N", "identifying": false, "childTableId": "896ab8d7-7126-4eb7-b9eb-c3e0c8c870e7", "parentTableId": "432eceed-c72b-465d-9ac1-f9bbe4bc48a1", "columnMappings": [{"childColumnId": "13ce1c00-cb00-4334-a299-8021a92f3918", "parentColumnId": "360b47ac-e0e4-4364-b666-61d373ea342c"}]}}}', '2026-12-25 07:51:39.868415+00');
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
INSERT INTO public.users VALUES ('01a2ac2f-11b7-7231-ba93-e7cf4bfbc799', 'admin@t.dev', 'scrypt:vaD3vzuR3UGbkiaJymDOnA:AbLH9ODNLzL1GoXkQoiYAHoLnWWPE9mCQsGoQhl-ink5lr_FOd9UiQxnPRbYnMOZQkbpOk_zrnYUJS_5psM5gQ', '관리자', '2026-12-25 07:51:35.605897+00', 'admin', true);
INSERT INTO public.users VALUES ('01a2ac2f-1938-77a5-ba24-e2ed3248bee3', 'alice@t.dev', 'scrypt:Gy9nRw6ESnvdFze1inRsJQ:kgpaG627_Yo-fRh0n73QhUb58OssPAoRuf_B4wFPv0Tw3Qje6HcIgynvAhFpgP93jtek3WuOh-AKNupYbqxcjg', 'alice', '2026-12-25 07:51:37.361237+00', 'user', true);
INSERT INTO public.users VALUES ('01a2ac2f-1a3b-7429-bf5c-fc8520248a48', 'bob@t.dev', 'scrypt:2JwlHz4kQxU93tNsrYDU8w:AirP-56qp6aJuOa9CivlDRm2doLcwGAn7K6dL0U-vxGL8GaEAvmzdH7BXI0tc8Zdlbi-jsAd7sFJE40XrHTQvw', 'bob', '2026-12-25 07:51:37.729576+00', 'user', true);
INSERT INTO public.users VALUES ('01a2ac2f-1b5b-753b-ad82-07f258105ac2', 'both@t.dev', 'scrypt:A-GBNVkV959AvTSoA4KF4g:swmdeeyiVylU3nWEBVZxPuUKVuAZwxIf0IFAOOogppPvzNGuc5AjqSoCjTouSd5xSnAnUudTdFWs38-ZvJ_FWQ', 'both', '2026-12-25 07:51:38.021519+00', 'user', true);
INSERT INTO public.users VALUES ('01a2ac2f-1caf-70b0-98f8-144dbf48c8c2', 'viewer@t.dev', 'scrypt:jw1hWCHQXS68Lht-pvsC9w:2mS3ZG1dayohj1hN9now54Y2SePE9mQ-ZKjpHtZDCmRT_bfG1V5oGmO6Vcnqd_6ZXciXmnTR4rymNCfgSCLpgg', 'viewer', '2026-12-25 07:51:38.313947+00', 'user', true);
INSERT INTO public.users VALUES ('01a2ac2f-1ebd-78a4-913a-e3b4b332868a', 'gone@t.dev', 'scrypt:GUMF20G5q-DkKIKQG6Clag:xLpy9E77SENb-e120Kkvi9wQvrxp7MfhVUNfHrgiGSc1NvBAt2B3MoWeoRNEhDSUZHUTfzsQCgZU-id8qHS2qg', 'gone', '2026-12-25 07:51:38.663706+00', 'user', false);
SELECT pg_catalog.setval('drizzle.__drizzle_migrations_id_seq', 16, true);
ALTER TABLE ONLY drizzle.__drizzle_migrations
    ADD CONSTRAINT __drizzle_migrations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.access_tokens
    ADD CONSTRAINT access_tokens_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.access_tokens
    ADD CONSTRAINT access_tokens_token_hash_unique UNIQUE (token_hash);
ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_token_hash_unique UNIQUE (token_hash);
ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_columns
    ADD CONSTRAINT model_columns_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_custom_fields
    ADD CONSTRAINT model_custom_fields_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_domains
    ADD CONSTRAINT model_domains_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_indexes
    ADD CONSTRAINT model_indexes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_notes
    ADD CONSTRAINT model_notes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_relationships
    ADD CONSTRAINT model_relationships_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_table_groups
    ADD CONSTRAINT model_table_groups_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_tables
    ADD CONSTRAINT model_tables_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_terms
    ADD CONSTRAINT model_terms_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.model_words
    ADD CONSTRAINT model_words_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_token_hash_unique UNIQUE (token_hash);
ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.promotion_requests
    ADD CONSTRAINT promotion_requests_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.resource_items
    ADD CONSTRAINT resource_items_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.resource_libraries
    ADD CONSTRAINT resource_libraries_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.revisions
    ADD CONSTRAINT revisions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.snapshots
    ADD CONSTRAINT snapshots_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_unique UNIQUE (email);
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);
CREATE INDEX ix_promotion_requests_library_status ON public.promotion_requests USING btree (library_id, status);
CREATE INDEX ix_promotion_requests_project ON public.promotion_requests USING btree (project_id);
CREATE INDEX ix_resource_items_library_kind ON public.resource_items USING btree (library_id, kind);
CREATE INDEX ix_resource_libraries_org_id ON public.resource_libraries USING btree (org_id);
CREATE UNIQUE INDEX ux_members_org_user ON public.members USING btree (org_id, user_id);
CREATE UNIQUE INDEX ux_project_members_project_member ON public.project_members USING btree (project_id, member_id);
CREATE UNIQUE INDEX ux_revisions_project_seq ON public.revisions USING btree (project_id, seq);
ALTER TABLE ONLY public.access_tokens
    ADD CONSTRAINT access_tokens_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_created_by_users_id_fk FOREIGN KEY (created_by) REFERENCES public.users(id);
ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_org_id_organizations_id_fk FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_org_id_organizations_id_fk FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_columns
    ADD CONSTRAINT model_columns_domain_id_model_domains_id_fk FOREIGN KEY (domain_id) REFERENCES public.model_domains(id);
ALTER TABLE ONLY public.model_columns
    ADD CONSTRAINT model_columns_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_columns
    ADD CONSTRAINT model_columns_table_id_model_tables_id_fk FOREIGN KEY (table_id) REFERENCES public.model_tables(id);
ALTER TABLE ONLY public.model_custom_fields
    ADD CONSTRAINT model_custom_fields_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_domains
    ADD CONSTRAINT model_domains_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_indexes
    ADD CONSTRAINT model_indexes_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_indexes
    ADD CONSTRAINT model_indexes_table_id_model_tables_id_fk FOREIGN KEY (table_id) REFERENCES public.model_tables(id);
ALTER TABLE ONLY public.model_notes
    ADD CONSTRAINT model_notes_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_relationships
    ADD CONSTRAINT model_relationships_child_table_id_model_tables_id_fk FOREIGN KEY (child_table_id) REFERENCES public.model_tables(id);
ALTER TABLE ONLY public.model_relationships
    ADD CONSTRAINT model_relationships_parent_table_id_model_tables_id_fk FOREIGN KEY (parent_table_id) REFERENCES public.model_tables(id);
ALTER TABLE ONLY public.model_relationships
    ADD CONSTRAINT model_relationships_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_table_groups
    ADD CONSTRAINT model_table_groups_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_tables
    ADD CONSTRAINT model_tables_group_id_model_table_groups_id_fk FOREIGN KEY (group_id) REFERENCES public.model_table_groups(id);
ALTER TABLE ONLY public.model_tables
    ADD CONSTRAINT model_tables_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_terms
    ADD CONSTRAINT model_terms_domain_id_model_domains_id_fk FOREIGN KEY (domain_id) REFERENCES public.model_domains(id);
ALTER TABLE ONLY public.model_terms
    ADD CONSTRAINT model_terms_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.model_words
    ADD CONSTRAINT model_words_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_created_by_users_id_fk FOREIGN KEY (created_by) REFERENCES public.users(id);
ALTER TABLE ONLY public.password_reset_tokens
    ADD CONSTRAINT password_reset_tokens_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_member_id_members_id_fk FOREIGN KEY (member_id) REFERENCES public.members(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_org_id_organizations_id_fk FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.promotion_requests
    ADD CONSTRAINT promotion_requests_library_id_resource_libraries_id_fk FOREIGN KEY (library_id) REFERENCES public.resource_libraries(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.promotion_requests
    ADD CONSTRAINT promotion_requests_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.promotion_requests
    ADD CONSTRAINT promotion_requests_requester_id_users_id_fk FOREIGN KEY (requester_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.promotion_requests
    ADD CONSTRAINT promotion_requests_resolved_by_users_id_fk FOREIGN KEY (resolved_by) REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.resource_items
    ADD CONSTRAINT resource_items_library_id_resource_libraries_id_fk FOREIGN KEY (library_id) REFERENCES public.resource_libraries(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.resource_libraries
    ADD CONSTRAINT resource_libraries_org_id_organizations_id_fk FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.revisions
    ADD CONSTRAINT revisions_actor_user_id_users_id_fk FOREIGN KEY (actor_user_id) REFERENCES public.users(id);
ALTER TABLE ONLY public.revisions
    ADD CONSTRAINT revisions_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.snapshots
    ADD CONSTRAINT snapshots_project_id_projects_id_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
-- PostgreSQL database dump complete

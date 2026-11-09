# 배치 방식 추가와 에이전트 배치 요청 — 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 공용 배치 엔진(core, dagre 주입)을 만들고, 웹 「자동 정렬」을 네 방식 메뉴로, 새 `erdd layout` 명령으로 에이전트가 힌트(묶음·순서·방향)를 줘 로컬 `layout.yaml` 또는 서버 좌표를 정리하게 한다.

**Architecture:** core 의 순수 함수가 크기 추정·힌트 해석·묶음 2단계 배치를 하고, 계층 배치 한 번(`LayeredFn`)만 웹과 CLI 가 각자 dagre 로 넣는다. CLI 는 대상(`file`·`server`)에 따라 `layout.yaml` 을 쓰거나 `model.push` 로 좌표 op 만 보내고, 직전 좌표를 `.erdd/local/layout-undo.json` 에 남겨 `--revert` 한 단계를 준다.

**Tech Stack:** TypeScript, zod(core), `@dagrejs/dagre`(web·cli), React + shadcn `dropdown-menu`, vitest.

**Spec:** `docs/superpowers/specs/2026-11-09-agent-layout-design.md`

## Global Constraints

- core 에 런타임 의존성을 더하지 않는다(`docs/guides/data-layer.md` 「core 규칙」). dagre 는 `apps/web` 과 `packages/cli` 의 dependencies 에만. 주입 관례는 `packages/core/src/ddl-apply.ts` 의 `LayoutFn` 을 따른다.
- 결정성: 노드·엣지·묶음 처리 순서는 물리명 → id 오름차순. 같은 입력이면 같은 좌표.
- 간격: 계층 배치 `ranksep 80`·`nodesep 60`(지금 값), 묶음 상자 사이 간격은 `GROUP_PAD * 2`(56) **초과**.
- CLI 는 전체 뷰 `position` 만 바꾼다. `groupPosition`·메모·스키마·`groupId` 는 바꾸지 않는다(설계 반목표).
- 서버 쓰기는 `model.push`(`expectedSeq`), `CONFLICT` 한 번 재시도, op 5000(`MAX_OPS_PER_MUTATION`) 초과면 보내지 않고 실패.
- 확인 갈래는 `push.ts` 의 `confirmDeletes` 와 같다 — `--yes` 면 건너뜀, `ctx.confirm` 이 없으면 문구 `확인이 필요한 변경입니다 — 비대화형(--json)에서는 --yes를 함께 주세요`, 거절은 `CANCELLED`.
- 🔥 `.env` 를 로드해 `pnpm verify` 를 돌리지 않는다. typecheck 는 종료코드를 본다. 테스트는 실행 개수를 적는다.
- 문서 규약 `docs/guides/doc-conventions.md`. 매뉴얼은 en 원본 → 같은 작업에서 ko 번역본.

## 확정 문구 (설계와 이 계획이 정한 사용자 문구 — 그대로 쓴다)

| 자리 | 문구 |
|---|---|
| 적용 | `테이블 {n}개를 옮겼습니다 — 서버 (seq {seq})` / `테이블 {n}개를 옮겼습니다 — {LAYOUT_FILE}` |
| 변화 없음 | `옮길 테이블이 없습니다` |
| dry-run | `테이블 {n}개를 옮깁니다 (영역 {w}×{h}) — 적용하지 않았습니다` |
| 그룹 끌어오기 | `그룹 {그룹명} 의 나머지 멤버를 묶음 {묶음명} 에 넣었습니다: {물리명, …}` (묶음명이 없으면 `{번호}번째`) |
| 서버 확인 | `테이블 {n}개의 서버 좌표를 바꿉니다.` 뒤 `계속할까요?` |
| 미저장 편집 | `저장하지 않은 편집이 있습니다. 먼저 erdd serve 화면에서 저장한 뒤 배치를 정리하세요` |
| 되돌림 | `테이블 {n}개를 되돌렸습니다` + 건너뜀이 있으면 ` (건너뜀 {k}개 — 그 사이 옮겨졌거나 지워졌습니다)` |
| 되돌릴 것 없음 | `되돌릴 배치가 없습니다` |
| 웹 메뉴 | 버튼 「자동 정렬」 → 항목 「위에서 아래로」 「왼쪽에서 오른쪽으로」 「그룹별로 묶기」 「격자로 촘촘하게」 |

## Review Focus

1. **실제 렌더 폭이 추정보다 넓은 테이블**(긴 물리명·한글 논리명·긴 타입) — CLI 결과를 웹으로 열었을 때 겹치면 안 된다. Task 1 의 추정은 크게 기울고, Task 7 스모크가 실제 화면에서 잰다.
2. **서버 대상에서 남이 그 사이 테이블을 옮긴 뒤 `--revert`** — 그 테이블은 건너뛰어야 한다(Task 5 테스트).
3. **힌트의 오타·중복·그룹 쪼개기** — 조용히 무시하지 않고 전부 나열해 종료 1(Task 2 테스트).
4. **`erdd serve` 가 미저장 편집을 가진 채 `erdd layout` (file 대상)** — 거절(Task 4 테스트).
5. **테이블 0개·1개, 관계 없는 묶음, 자기참조 관계** — 예외 없이 결정적 결과(Task 1 테스트).

---

### Task 1: core 배치 엔진

**Files:**
- Create: `packages/core/src/layout-engine.ts`, `packages/core/src/layout-engine.test.ts`
- Modify: `packages/core/src/index.ts` (export), `packages/core/src/layout.ts` (`applyLayout` 주석의 「dagre 는 apps/web 전용」을 「계층 배치는 호출자가 주입한다 — `layout-engine.ts`」로)

**Interfaces — Produces:**
```ts
export type LayeredFn = (
  nodes: Array<{ id: string; width: number; height: number }>,
  edges: Array<{ source: string; target: string }>,
  opts: { rankdir: 'TB' | 'LR'; ranksep: number; nodesep: number },
) => Map<string, Position>            // 좌상단 좌표
export type SizeMode = 'physical' | 'logical' | 'both'
export function estimateTableSize(model: ProjectModel, tableId: string, mode?: SizeMode): { width: number; height: number }  // 기본 'both'
export type LayoutCluster = { name: string | null; tableIds: string[]; direction?: 'TB' | 'LR' }
export type LayoutRequest = {
  tableIds: string[]
  sizes: ReadonlyMap<string, { width: number; height: number }>
  edges: Array<{ source: string; target: string }>   // 부모 → 자식, 자기참조 제외는 엔진이
  clusters: LayoutCluster[] | null                    // null = 묶음 없음(단일 계층 배치)
  direction: 'TB' | 'LR'
  flow: 'TB' | 'LR'                                    // 묶음 상자 쌓는 방향
  grid?: boolean                                       // true = 관계 무시 격자
}
export function computeLayout(req: LayoutRequest, layered: LayeredFn): Map<string, Position>
export type LayoutStrategy = 'tb' | 'lr' | 'groups' | 'grid'
export function strategyRequest(model: ProjectModel, strategy: LayoutStrategy, tableIds: string[], sizes: ReadonlyMap<string, { width: number; height: number }>): LayoutRequest
```

- [ ] **Step 1: 실패하는 테스트** — `layout-engine.test.ts` 에 테스트용 `LayeredFn`(간단한 결정적 계층 배치 — 실제 dagre 를 devDependency 로 쓰지 말고, rank 를 위상 순서로 매기는 작은 구현)을 두고:
  - `computeLayout 은 어떤 두 테이블도 겹치지 않게 놓는다` — 테이블 30개·관계 40개·묶음 4개 고정 픽스처에서 모든 쌍의 사각형이 교차하지 않는다.
  - `묶음 상자 사이 간격은 56 보다 크다` — 묶음별 bbox 끼리 최소 거리 > 56.
  - `묶음은 적힌 순서대로 flow 방향에 놓인다` — flow `LR` 에서 묶음 i 의 bbox minX < 묶음 i+1 의 minX(같은 줄일 때), 관계가 뒤로 향해도.
  - `묶음이 많으면 줄을 바꾼다` — 같은 크기 묶음 20개가 한 줄(같은 minY)에 모두 놓이지 않는다.
  - `같은 입력이면 같은 좌표` — 입력 배열 순서를 섞어도 결과 Map 의 값이 같다.
  - `0개는 빈 Map, 1개는 원점, 자기참조 관계는 무시한다`.
  - `grid 는 관계를 무시하고 물리명 순으로 행을 채운다`.
  - `estimateTableSize 는 긴 물리명·한글 논리명·긴 타입에서 폭이 커지고 최소 192 이다`, `높이는 44 + max(1, 컬럼 수) × 28`.
  - `strategyRequest('groups')` — 묶음 = 테이블 그룹(그룹 이름 순), 미분류는 마지막 묶음 하나.
- [ ] **Step 2:** `pnpm -C packages/core exec vitest run src/layout-engine.test.ts` → FAIL(모듈 없음).
- [ ] **Step 3: 구현.**
  - `estimateTableSize`: 헤더 줄(물리명 14px mono bold + 논리명 12px, mode 에 따라)과 컬럼 행(아이콘 16 + 이름 + 타입 mono + `NN` 표식) 중 가장 긴 줄로 폭을 낸다. 문자 폭: 라틴 mono 12px ≈ 7.3, 14px ≈ 8.5, 전각(한글·CJK) = 글꼴 크기, 좌우 패딩 24 + 줄 안 gap. **이 상수들은 Task 7 에서 실측으로 보정하고, 보정 결과가 실측 이상이어야 한다** — 지금은 이 값으로 시작한다. 최소 192(`min-w-48`).
  - `computeLayout`: `clusters === null` → `layered` 한 번. 묶음이 있으면 묶음마다 안쪽 `layered`(묶음 안 엣지만, 방향은 묶음 `direction ?? req.direction`) → 묶음 bbox 를 `flow` 방향으로 차례로 쌓고 간격 `CLUSTER_GAP = 80`(> 56), 줄 길이가 `max(가장 큰 묶음 변, sqrt(묶음 면적 합) × 1.5)` 를 넘으면 줄을 바꾼다. `grid` → 열 수 `ceil(sqrt(n))`, 행마다 높이 최대값, 간격 nodesep.
  - `strategyRequest`: `tb`·`lr` 은 묶음 없음, `groups` 는 위 규칙, `grid` 는 `grid: true`.
- [ ] **Step 4:** 같은 명령 → PASS. `pnpm -C packages/core test` 전체 실행 개수 기록, `pnpm -C packages/core typecheck; echo $?` → 0.
- [ ] **Step 5:** 구분력 — 겹침·간격·순서·결정성 테스트 각각에 대응하는 구현 줄을 되돌려 실패 확인 후 복구.
- [ ] **Step 6:** `pnpm fmt && pnpm lint` 후 경로 지정 커밋 `feat(core): 공용 배치 엔진(묶음 2단계·크기 추정)을 더한다`.

---

### Task 2: core 힌트 해석

**Files:**
- Create: `packages/core/src/layout-hints.ts`, `packages/core/src/layout-hints.test.ts`
- Modify: `packages/core/src/index.ts`

**Interfaces:**
- Consumes: Task 1 의 `LayoutCluster`.
- Produces:
```ts
export const LayoutHintsSchema   // zod strictObject: { direction?: 'TB'|'LR', flow?: 'TB'|'LR', clusters: [{ name?: string, tables: string[] (min 1), direction?: 'TB'|'LR' }] }
export type LayoutHintIssue = { path: string; message: string }
export type ResolvedHints = {
  clusters: LayoutCluster[]          // 「나머지」 묶음 포함, 순서 = 힌트 순서 + 나머지 마지막
  direction: 'TB' | 'LR'; flow: 'TB' | 'LR'
  pulled: Array<{ groupName: string; clusterLabel: string; tables: string[] }>  // 끌어온 물리명
}
export function resolveLayoutHints(raw: unknown, model: ProjectModel): { ok: true; hints: ResolvedHints } | { ok: false; issues: LayoutHintIssue[] }
```

- [ ] **Step 1: 실패하는 테스트**
  - `물리명과 id 를 모두 받는다`.
  - `없는 테이블·두 묶음에 든 테이블·알 수 없는 키를 전부 모아 낸다` — 세 가지를 한 파일에 섞으면 issues 가 셋 이상이고 각 path 가 `clusters[i].tables[j]` 꼴.
  - `그룹 멤버 일부만 적으면 나머지를 그 묶음으로 끌어오고 pulled 에 적는다`.
  - `한 그룹이 두 묶음에 갈리면 거절하고 그룹 이름과 갈린 묶음들을 문구에 담는다`.
  - `힌트에 없는 테이블과 한 번도 안 적힌 그룹은 「나머지」 묶음 하나로 마지막에 둔다` — 다 적혔으면 나머지 묶음이 없다.
  - `기본값은 direction TB, flow LR`.
- [ ] **Step 2:** 해당 파일만 돌려 FAIL.
- [ ] **Step 3: 구현** — 스키마 오류는 zod issue 를 `LayoutHintIssue` 로 옮긴다. 물리명이 둘 이상 테이블에 겹치면(물리명 중복 모델) 그 이름은 모호하다고 issue 로 낸다.
- [ ] **Step 4:** PASS, core 전체 실행 개수, typecheck 0.
- [ ] **Step 5:** 구분력 — 끌어오기·갈림 거절·전부 모으기 각각 되돌려 실패 확인.
- [ ] **Step 6:** 커밋 `feat(core): 배치 힌트 해석(그룹 끌어오기·오류 모으기)을 더한다`.

---

### Task 3: 웹 — 자동 정렬 메뉴

**Files:**
- Modify: `apps/web/src/editor/auto-layout.ts` (dagre 를 `LayeredFn` 으로 감싼 `dagreLayered` 를 export. 기존 `computeAutoLayout` 은 `LayoutFn` 호환으로 남겨 DDL 가져오기가 그대로 쓴다)
- Modify: `apps/web/src/editor/toolbar.tsx` (`onAutoLayout(strategy)`, 버튼 → `DropdownMenu`)
- Modify: `apps/web/src/editor/group-move.ts`, `apps/web/src/editor/group-nodes.ts` (폭·높이 추정을 `estimateTableSize` 로 — 그룹 영역은 store 의 `viewMode` 를 `SizeMode` 로 넘긴다)
- Test: `apps/web/src/editor/toolbar.test.tsx`(없으면 만든다), `group-move.test.ts`

**Interfaces:** Consumes Task 1 `computeLayout`, `strategyRequest`, `estimateTableSize`, `LayeredFn`.

- [ ] **Step 1: 실패하는 테스트**
  - `자동 정렬 메뉴는 네 항목을 보이고, 그룹 뷰에서는 「그룹별로 묶기」를 비활성으로 둔다`.
  - `항목을 고르면 mutate 를 summary 「자동 정렬」로 한 번 부른다` — 「왼쪽에서 오른쪽으로」를 골랐을 때 넘어간 좌표가 `strategyRequest('lr')` 결과와 같다.
  - `그룹 뷰에서는 groupPosition 만 바꾼다`.
  - `group-move` 기존 테스트가 새 추정으로 깨지면 기대값을 새 추정 기준으로 고친다(간격 불변식 — 겹치지 않음·GAP — 은 그대로 단언).
- [ ] **Step 2:** `pnpm -C apps/web exec vitest run src/editor/toolbar.test.tsx src/editor/group-move.test.ts` → FAIL.
- [ ] **Step 3: 구현** — 크기는 React Flow 실측(`n.measured`), 없으면 `estimateTableSize(model, id, viewMode)`. 테이블 2개 미만이면 메뉴 비활성(지금 동작).
- [ ] **Step 4:** PASS, `pnpm -C apps/web test` 실행 개수, `pnpm -C apps/web typecheck; echo $?` → 0.
- [ ] **Step 5:** 구분력 — 그룹 뷰 분기와 strategy 전달을 되돌려 실패 확인.
- [ ] **Step 6:** 커밋 `feat(web): 자동 정렬을 네 방식 메뉴로 바꾼다`.

---

### Task 4: CLI — `erdd layout` (file 대상, 되돌리기 포함)

**Files:**
- Create: `packages/cli/src/commands/layout.ts`, `packages/cli/src/commands/layout.test.ts`, `packages/cli/src/layout-dagre.ts` (dagre → `LayeredFn`)
- Create: `packages/cli/src/local/layout-undo.ts` (+ test)
- Modify: `packages/cli/src/main.ts` (USAGE 두 줄, `case 'layout'`, 플래그 `--hints`·`--strategy`(enumFlag)·`--target`(enumFlag)·`--dry-run`·`--revert`), `packages/cli/package.json` (`@dagrejs/dagre` 를 `apps/web` 과 같은 범위로 dependencies 에 — `pnpm add` 로)

**Interfaces:**
- Consumes: Task 1·2 전부, `readTree`·`filesToModel`·`applyLayout`·`layoutFromModel`, `LAYOUT_FILE`, `hasDraft`, `readConfig`.
- Produces:
```ts
export type LayoutCtx = CommandCtx & { hints?: string; strategy?: LayoutStrategy; target?: 'server' | 'file'; dryRun: boolean; revert: boolean }
export function layout(ctx: LayoutCtx): Promise<number>
// layout-undo.ts
export const LAYOUT_UNDO_FILE = `${STATE_DIR}/layout-undo.json`
export type LayoutUndo = { formatVersion: 1; target: 'server' | 'file'; projectId: string | null; createdAt: string; tables: Record<string, { before: Position; after: Position }> }
export function readLayoutUndo(cwd: string): Promise<LayoutUndo | null>
export function writeLayoutUndo(cwd: string, u: LayoutUndo): Promise<void>   // tmp + rename
export function removeLayoutUndo(cwd: string): Promise<void>
export function revertPlan(u: LayoutUndo, current: ReadonlyMap<string, Position>): { restore: Map<string, Position>; skipped: string[] }
```

- [ ] **Step 1: 실패하는 테스트** (`layout.test.ts`, 임시 디렉터리 + `.erdd/config.yaml` 로컬 전용)
  - `--strategy lr 로 layout.yaml 의 position 만 바꾸고 메모·groupPosition 은 그대로 둔다`.
  - `--hints 로 묶음을 주면 그 순서대로 놓고, 끌어온 그룹 멤버를 출력에 알린다` — 확정 문구.
  - `힌트 오류는 종료 1, --json 봉투에 issues 전부`.
  - `--hints 와 --strategy 를 함께 주면 종료 2`.
  - `미저장 편집(draft.json)이 있으면 확정 문구로 거절하고 아무것도 쓰지 않는다`.
  - `--dry-run 은 아무것도 쓰지 않고 확정 문구를 낸다, --json 이면 테이블별 새 좌표`.
  - `적용하면 layout-undo.json 을 쓰고, --revert 는 그 좌표로 되돌린 뒤 파일을 지운다`.
  - `--revert 는 그 사이 옮겨진 테이블을 건너뛰고 수를 센다` (layout.yaml 을 손으로 고친 뒤).
  - `되돌릴 것이 없으면 확정 문구, 종료 0`.
  - `로컬 전용에서 --target server 는 NO_CONFIG 문구로 실패`.
  - `두 번 돌려도 layout.yaml 이 바이트 단위로 같다`(결정성).
  - `revertPlan` 단위 테스트(after 와 다른 테이블·없는 테이블 skipped).
- [ ] **Step 2:** 해당 테스트 FAIL 확인.
- [ ] **Step 3: 구현** — 모델은 `applyLayout(filesToModel(readTree).model, readLayout)`. 배치 대상은 전체 테이블, 크기는 `estimateTableSize(model, id, 'both')`. 좌표가 실제로 바뀐 테이블만 센다. `layout.yaml` 쓰기는 store 의 쓰기와 같은 `stringifyYaml(layoutFromModel(next))`. undo 는 적용이 성공한 뒤에 쓴다(실패하면 남기지 않는다). `--revert` 는 기록된 대상을 쓰고, `--target` 이 기록과 다르면 USAGE.
- [ ] **Step 4:** PASS, `pnpm -C packages/cli test` 실행 개수, cli typecheck 0.
- [ ] **Step 5:** 구분력 — 미저장 거절·건너뛰기·메모 보존·결정성 각각 되돌려 실패 확인.
- [ ] **Step 6:** 커밋 `feat(cli): erdd layout 으로 layout.yaml 의 배치를 정리하고 되돌린다`.

---

### Task 5: CLI — server 대상

**Files:**
- Modify: `packages/cli/src/commands/layout.ts`, `layout.test.ts`

**Interfaces:** Consumes Task 4 의 `LayoutCtx`·undo 함수, `clientFor`, `requireConnection`, `diffModels`, `MAX_OPS_PER_MUTATION`.

- [ ] **Step 1: 실패하는 테스트** (주입 `ctx.client` 가짜 서버)
  - `서버 연결 프로젝트의 기본 대상은 server 다 — model.get 뒤 model.push 를 expectedSeq·summary 「자동 정렬 (CLI)」로 한 번 부르고, op 은 전부 entity table·changes 는 position 하나뿐이다`.
  - `로컬 파일·base.json·layout.yaml 을 건드리지 않는다`.
  - `--yes 없이 confirm 이 없으면 확정 문구로 멈추고 push 를 부르지 않는다, confirm 이 false 면 CANCELLED`.
  - `CONFLICT 면 다시 받아 다시 계산해 한 번 더 보내고, 두 번째도 CONFLICT 면 실패한다`.
  - `op 이 5000 을 넘으면 push 를 부르지 않고 실패한다`.
  - `--revert(server) 는 서버의 지금 좌표가 after 와 같은 테이블만 되돌리고, 다른 projectId 의 기록이면 VALIDATION`.
  - `--target file 은 서버를 부르지 않고 layout.yaml 에 쓴다`.
- [ ] **Step 2:** FAIL 확인.
- [ ] **Step 3: 구현** — `next = 서버 모델에 새 position 을 얹은 모델`, `ops = diffModels(server, next)`. 서버 `apply`·`revert` 모두 확인 갈래를 지난다. 응답 seq 를 성공 문구에 넣는다.
- [ ] **Step 4:** PASS, cli 실행 개수, typecheck 0.
- [ ] **Step 5:** 구분력 — 확인 생략·재시도·5000 상한·revert 건너뛰기 되돌려 실패 확인.
- [ ] **Step 6:** 커밋 `feat(cli): erdd layout 이 서버 좌표를 확인 후 바꾸고 되돌린다`.

---

### Task 6: 문서

**Files:**
- Modify: `packages/cli/skill/SKILL.md` — 「배치 좌표를 손으로 고치지 않는다」는 유지, 「정리를 부탁받으면」 절 추가: 테이블·관계·그룹을 읽고 → 힌트 작성(형식·끌어오기 규칙·오류 시 고치기) → `erdd layout --hints <파일> --dry-run` → 사용자 확인 → `--yes` 로 적용 → 마음에 안 들면 `--revert`.
- Modify: `docs/manual/en/cli-guide.md`(새 `erdd layout` 절, 명령 표, 종료 코드, 힌트 형식, undo 파일을 5.1 디렉터리 트리 `local/` 에), `docs/manual/en/user-guide.md`(자동 정렬 메뉴), `docs/manual/en/local-guide.md`(관련 언급) → `docs/manual/ko/` 같은 셋
- Modify: `packages/cli/README.md`·`packages/cli/README.ko.md`(명령 목록이 있으면), `docs/guides/cli.md`(서버 좌표 쓰기 경로·되돌리기 규칙·확인 갈래), `docs/guides/data-layer.md`(「core 규칙」에 「계층 배치는 주입 — `layout-engine.ts`」 한 줄), `CHANGELOG.md`

- [ ] **Step 1:** 실물 출력으로 전사 블록을 만든다 — Task 4·5 이후 임시 프로젝트에서 실제로 돌려 받은 출력만 싣는다(`erdd --help` 포함).
- [ ] **Step 2:** en → ko. 제목 수·코드 펜스 수·`$` 줄 수가 en·ko 에서 같은지 센다.
- [ ] **Step 3:** `pnpm -C packages/cli exec node scripts/bundle-docs.mjs; echo $?` → 0.
- [ ] **Step 4:** 커밋 `docs: erdd layout 과 자동 정렬 메뉴를 문서에 더한다`.

---

### Task 7: 스모크와 폭 보정

**Files:** 필요하면 `packages/core/src/layout-engine.ts` 의 폭 상수(보정), 그 테스트.

- [ ] **Step 1: 폭 보정.** 웹을 워크트리 포트로 띄우고(`docs/guides/setup.md`) 긴 물리명·한글 논리명·긴 타입을 가진 테이블 5개 이상이 있는 프로젝트에서, 「물리+논리」 보기로 각 노드의 실측 폭을 재 `estimateTableSize(…,'both')` 와 비교한다. 추정 < 실측인 것이 있으면 상수를 올리고 Task 1 테스트를 맞춘다. 표(테이블·실측·추정)를 보고에 싣는다. 브라우저 도구가 없으면 그렇다고 보고하고 이 단계를 건너뛰지 말고 멈춘다.
- [ ] **Step 2: 로컬 스모크.** `/tmp` 임시 프로젝트 `init --local` → 테이블 10개+ → `erdd layout --hints` 적용 → `erdd serve` 로 열어 겹침 없음 확인 → `--revert` → 원래 좌표 복귀.
- [ ] **Step 3: 서버 스모크.** 워크트리 전용 서버·격리 DB(`setup.md`)로 프로젝트를 만들고, 웹 화면을 연 채 `erdd layout --yes` → 화면에 실시간 반영, 웹에서 테이블 하나를 옮긴 뒤 `--revert --yes` → 그 테이블만 건너뜀.
- [ ] **Step 4:** 실제 출력·스크린샷 경로를 보고에 싣고, 서버·임시 디렉터리를 정리한다.

---

## 사이클을 닫을 때

main 병합 뒤 이 계획서를 지운다.

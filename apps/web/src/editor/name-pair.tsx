import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useDraft } from '@/lib/use-draft'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { Button, Field, IconButton, Text, TextInput } from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  generatePhysicalName,
  restoreLogicalName,
  suggestCompletions,
  type Completion,
  type ProjectModel,
} from '@erdd/core'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { canRegisterWord, createWord } from './dict-edits.js'
import { newId } from './uid.js'
import { cn } from '@/lib/utils'
import { icon } from '@/components/icon'

export type NamePatch = { logicalName?: string; physicalName?: string }
/** 아직 커밋되지 않은 두 이름. `extra` 슬롯이 이 값으로 판정하고 이 값을 넘겨야 한다. */
export type NameDraft = { logicalName: string; physicalName: string }

/**
 * 논리명·물리명을 **쌍으로** 쥐는 컨테이너.
 *
 * ⚠️ 두 draft 를 한 곳에 두는 것이 이 컴포넌트의 존재 이유다 — 화살표 버튼은 *내 필드의 아직
 * 커밋되지 않은 값*을 읽어 **상대**를 채워야 하는데, draft 가 각 필드 안에만 있으면 그 값에 닿을 수
 * 없고 자동완성 확정이 상대 draft 를 바꾸는 것도 불가능하다.
 * **이월 결함(「버튼이 blur 커밋 전 값을 읽는다」)을 실제로 닫는 것이 이 draft 다.** 비제어
 * 인풋이면 친 값이 React 상태 어디에도 없어 버튼이 모델의 커밋된 값밖에 못 본다.
 * 실증: fillOther 가 draft 대신 props 의 커밋된 값을 읽게 바꾸면 「방금 친 값」이 빨개진다.
 *
 * ⚠️ 버튼의 `preventFocusOnPress` 가 막는 것은 **포커스 이탈뿐이다. 뮤테이션 수와 무관하다.**
 * blur 는 실제로 발화하고 `commitSide` 까지 도달한다 — **값-동일 조기 반환은 걸리지 않는다.**
 * `onBlur` 콜백은 자기가 만들어진 렌더의 props 를 쥐고 있어 `current` 가 옛 값이기 때문이다
 * (계측: `commitSide side=logical value="회원주문번호" current="회원" skip=false`).
 * 실제로 막는 것은 **`use-model` 의 `ops.length === 0 → noop` 하나뿐이다** — `fillOther` 가 반대편
 * draft 를 같은 patch 에 접어 넣어 모델이 이미 그 값이 된 뒤에 blur 커밋이 도착하므로 diff 가 비어
 * 있다. 실증: 이 줄들을 지워도 web 전건이 통과하고, 빨개지는 것은 「포커스 유지」 케이스뿐이다.
 *
 * mutate 를 이 컴포넌트가 소유하는 이유: 단어 인라인 등록과 이름 갱신을 **한 producer** 로
 * 합성해야 하기 때문이다. 대상이 테이블인지 컬럼인지는 applyNames 가 안다.
 */
export function NamePair(props: {
  projectId: string
  logicalName: string
  physicalName: string
  idPrefix: string
  physicalLabel: string
  canEdit: boolean
  applyNames: (m: ProjectModel, patch: NamePatch) => ProjectModel
  /**
   * 두 입력란 아래에 붙는 슬롯(컬럼의 「용어 등록」). **렌더 prop 이다** — 그 버튼도 "치고 바로
   * 옆 버튼"이 주 동선이라 화살표와 같은 대우가 필요한데, 고정 ReactNode 로 받으면 컨테이너의 draft 에
   * 닿을 수 없어 커밋된 옛 값을 읽게 된다.
   */
  extra?: (draft: NameDraft) => ReactNode
}) {
  const { logicalName, physicalName, canEdit, applyNames } = props
  const namingRules = useEditorStore((s) => s.namingRules)
  const words = useEditorStore((s) => s.model.words)
  const terms = useEditorStore((s) => s.model.terms)
  const mutate = useModelMutation(props.projectId)
  /*
   * 두 칸의 초안은 따로다 — 한쪽이 원격으로 바뀌어도(실시간 협업·undo·인라인 단어 등록의 반대편 채움)
   * 반대쪽의 커밋되지 않은 타이핑은 남는다. 모델과 맞추는 규칙은 use-draft.ts 가 갖는다.
   */
  const logicalDraft = useDraft(logicalName, props.idPrefix)
  const physicalDraft = useDraft(physicalName, props.idPrefix)
  const draft: NameDraft = {
    logicalName: logicalDraft.draft,
    physicalName: physicalDraft.draft,
  }
  /** 커밋할 값을 두 칸에 보이고, 두 칸 다 치는 중이 아니게 한다. 커밋은 언제나 두 초안을 함께 싣는다. */
  const settle = (patch: NamePatch) => {
    logicalDraft.settle(patch.logicalName)
    physicalDraft.settle(patch.physicalName)
  }

  const commit = (patch: NamePatch, summary: string) => {
    if (Object.keys(patch).length === 0) return
    void mutate((m) => applyNames(m, patch), { summary })
  }

  /**
   * 아직 커밋되지 않은 **반대편 draft** 를 patch 에 접어 넣는다.
   * 자동완성 확정이 상대 draft 만 바꿔 두므로, 이 커밋이 그것을 실어 보내지 않으면
   * 화면과 모델이 갈린 채 남는다. 이미 계산된 값이 patch 에 있으면 건드리지 않는다.
   * 유니온 키로 patch[other] 에 쓰면 TS 가 거부하므로 분기로 적는다.
   */
  const foldOtherDraft = (side: 'logical' | 'physical', patch: NamePatch) => {
    if (side === 'logical') {
      if (patch.physicalName === undefined && draft.physicalName !== physicalName) {
        patch.physicalName = draft.physicalName
      }
    } else if (patch.logicalName === undefined && draft.logicalName !== logicalName) {
      patch.logicalName = draft.logicalName
    }
  }

  /**
   * 한쪽을 커밋한다. overwriteOther 면 상대를 덮고, 아니면 **비어 있을 때만** 채운다.
   * blur 만 false 다 — 필드를 스쳐 지나가기만 해도 발생하므로 손으로 정한 값이 날아가면 안 된다.
   */
  const commitSide = (side: 'logical' | 'physical', value: string, overwriteOther: boolean) => {
    const current = side === 'logical' ? logicalName : physicalName
    const otherDraft = side === 'logical' ? draft.physicalName : draft.logicalName
    const patch: NamePatch = side === 'logical' ? { logicalName: value } : { physicalName: value }
    const shouldFill = overwriteOther || otherDraft.trim() === ''
    if (shouldFill && value.trim() !== '') {
      if (side === 'logical') {
        const gen = generatePhysicalName(value, words, terms, namingRules)
        if (gen.physicalName) patch.physicalName = gen.physicalName
      } else {
        const r = restoreLogicalName(value, words, terms, namingRules)
        if (r.ok) patch.logicalName = r.logicalName
      }
    }
    foldOtherDraft(side, patch)
    // ⚠️ **편집이 없으면 아무 일도 하지 않는다.** blur 를 덮어쓰기에서 뺀 근거는 「손으로
    // 정한 값이 스쳐 지나가는 동작에 파괴되면 안 된다」인데, 아무것도 고치지 않은 Enter 도 같은
    // 성격이다(그대로 두면 Enter 한 번에 상대가 덮이고 Revision 이 1건 남는다).
    // ⚠️ 단순히 `value === current` 로만 판정하면 안 된다 — 자동완성 확정이 **상대 draft 만**
    // 바꿔 둔 상태에서 blur 가 오면 내 쪽 값은 그대로라 조기 반환에 걸려, foldOtherDraft 가
    // 실어 보내야 할 그 값이 통째로 사라진다(「확정 뒤 blur 는 두 필드가 한
    // 뮤테이션」이 red 가 된다). 그래서 **상대 draft 가 커밋값과 다른가**를 함께 본다.
    const dirtyOther =
      side === 'logical' ? draft.physicalName !== physicalName : draft.logicalName !== logicalName
    if (value === current && !dirtyOther) {
      settle({})
      return
    }
    settle(patch)
    commit(patch, side === 'logical' ? '논리명 변경' : '물리명 변경')
  }

  /**
   * 화살표 — **상대** 필드를 내 draft 기준으로 채운다. 덮어쓴다.
   * side 는 버튼이 놓인 칸이고, 채우는 대상은 그 반대다.
   */
  const fillOther = (side: 'logical' | 'physical') => {
    const patch: NamePatch = {}
    if (side === 'logical') {
      const gen = generatePhysicalName(draft.logicalName, words, terms, namingRules)
      if (!gen.physicalName) {
        toast.error(
          gen.unknownWords.length > 0
            ? `사전에 없는 단어: ${gen.unknownWords.join(', ')}`
            : '물리명을 만들지 못했습니다. 논리명을 입력하세요.',
        )
        return
      }
      if (gen.physicalName !== physicalName) patch.physicalName = gen.physicalName
      if (draft.logicalName !== logicalName) patch.logicalName = draft.logicalName
    } else {
      const r = restoreLogicalName(draft.physicalName, words, terms, namingRules)
      if (!r.ok) {
        toast.error(
          r.unknownTokens.length > 0
            ? `사전에 없는 약어: ${r.unknownTokens.join(', ')}`
            : '논리명을 만들지 못했습니다. 물리명을 입력하세요.',
        )
        return
      }
      if (r.logicalName !== logicalName) patch.logicalName = r.logicalName
      if (draft.physicalName !== physicalName) patch.physicalName = draft.physicalName
    }
    settle(patch)
    commit(patch, side === 'logical' ? '물리명 채우기' : '논리명 채우기')
  }

  /**
   * 자동완성 확정 — 상대 draft 만 갱신한다.
   * 확정은 커밋이 아니다(이어서 칠 수 있어야 한다). 화면에는 즉시 보이고 커밋은 blur/Enter 때
   * 두 필드가 함께 나간다(Revision 1건).
   */
  const previewOther = (side: 'logical' | 'physical', value: string) => {
    if (value.trim() === '') return
    if (side === 'logical') {
      const gen = generatePhysicalName(value, words, terms, namingRules)
      if (gen.physicalName) physicalDraft.type(gen.physicalName)
    } else {
      const r = restoreLogicalName(value, words, terms, namingRules)
      if (r.ok) logicalDraft.type(r.logicalName)
    }
  }

  /**
   * 미등록 구간을 단어로 등록한다. 등록과 "반대편이 비어 있으면 채우기"를 **한 producer** 로 묶어
   * Revision 1건 · undo 1회로 만든다.
   * ⚠️ 자동 생성은 next.words(방금 등록한 단어가 든 모델)로 계산해야 한다.
   */
  const registerWord = (logical: string, abbreviation: string) => {
    const id = newId()
    const draftLogical = draft.logicalName
    const draftPhysical = draft.physicalName
    void mutate(
      (m) => {
        const next = createWord(m, {
          id,
          logicalName: logical.trim(),
          abbreviation: abbreviation.trim(),
          englishName: null,
          description: null,
          origin: null,
        })
        const patch: NamePatch = {}
        if (draftPhysical.trim() === '' && draftLogical.trim() !== '') {
          const gen = generatePhysicalName(draftLogical, next.words, next.terms, namingRules)
          if (gen.physicalName) patch.physicalName = gen.physicalName
        } else if (draftLogical.trim() === '' && draftPhysical.trim() !== '') {
          const r = restoreLogicalName(draftPhysical, next.words, next.terms, namingRules)
          if (r.ok) patch.logicalName = r.logicalName
        }
        return Object.keys(patch).length > 0 ? applyNames(next, patch) : next
      },
      { summary: '단어 등록' },
    )
  }

  return (
    <div className="grid gap-3">
      <NameField
        side="physical"
        label={props.physicalLabel}
        id={`${props.idPrefix}-physical`}
        value={draft.physicalName}
        committed={physicalName}
        canEdit={canEdit}
        onChange={physicalDraft.type}
        onCommit={(v, overwrite) => commitSide('physical', v, overwrite)}
        onFillOther={() => fillOther('physical')}
        onPreviewOther={(v) => previewOther('physical', v)}
        onRegisterWord={registerWord}
      />
      <NameField
        side="logical"
        label="논리명"
        id={`${props.idPrefix}-logical`}
        value={draft.logicalName}
        committed={logicalName}
        canEdit={canEdit}
        onChange={logicalDraft.type}
        onCommit={(v, overwrite) => commitSide('logical', v, overwrite)}
        onFillOther={() => fillOther('logical')}
        onPreviewOther={(v) => previewOther('logical', v)}
        onRegisterWord={registerWord}
      />
      {props.extra?.(draft)}
    </div>
  )
}

function NameField(props: {
  side: 'logical' | 'physical'
  label: string
  id: string
  value: string
  /** 모델에 커밋된 값. 미등록 칩은 이것으로만 계산한다(draft 면 타이핑 중 깜박인다). */
  committed: string
  canEdit: boolean
  onChange: (value: string) => void
  /** overwrite 는 상대 필드를 덮어쓸지다 — Enter 는 true, blur 는 false. */
  onCommit: (value: string, overwrite: boolean) => void
  onFillOther: () => void
  onPreviewOther: (value: string) => void
  onRegisterWord: (logical: string, abbreviation: string) => void
}) {
  const model = useEditorStore((s) => s.model)
  const namingRules = useEditorStore((s) => s.namingRules)
  const words = useEditorStore((s) => s.model.words)
  const terms = useEditorStore((s) => s.model.terms)
  const [focused, setFocused] = useState(false)
  const [openChip, setOpenChip] = useState<string | null>(null)
  const [chipValue, setChipValue] = useState('')
  // 확정·Esc 로 닫은 상태. 다음 타이핑에서 풀린다.
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  /** 떠난 칸의 미룬 저장. 돌기 전에 화면이 바뀌면(다른 테이블을 바로 눌렀다) 버리지 않고 그 자리에서 한다. */
  const pendingBlur = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null)
  useEffect(
    () => () => {
      if (pendingBlur.current === null) return
      clearTimeout(pendingBlur.current.timer)
      pendingBlur.current.run()
    },
    [],
  )

  const completions = useMemo(
    () =>
      props.canEdit
        ? suggestCompletions(props.value, props.side, words, terms, namingRules)
        : { query: '', items: [] as Completion[] },
    [props.value, props.side, props.canEdit, words, terms, namingRules],
  )
  const open = focused && !dismissed && completions.items.length > 0
  // ⚠️ query 만 보면 안 된다 — 용어만 나오는 구간은 query 가 '' 로 고정이라, 사전이 바뀌어 항목이
  // 줄어들어도 활성 인덱스가 그대로 남아 범위를 벗어나고 Enter 가 아무 일도 하지 않는다.
  const itemsKey = completions.items.map((i) => `${i.kind}:${i.insert}`).join('|')
  useEffect(() => {
    setActive(0)
  }, [completions.query, itemsKey])

  const apply = (item: Completion) => {
    const next = props.value.slice(0, item.start) + item.insert
    props.onChange(next)
    // 확정은 커밋이 아니지만 상대 draft 는 즉시 따라간다.
    props.onPreviewOther(next)
    setDismissed(true) // 확정하면 닫는다. 다음 글자를 치면 다시 열린다.
  }

  // ⚠️ draft 가 아니라 committed 로 계산한다 — draft 로 하면 타이핑 중 꼬리가 늘 미등록이라 깜박인다.
  const chips = useMemo(() => {
    if (!props.canEdit || props.committed.trim() === '') return []
    if (props.side === 'logical') {
      return generatePhysicalName(props.committed, words, terms, namingRules).unknownWords
    }
    const r = restoreLogicalName(props.committed, words, terms, namingRules)
    return r.ok ? [] : r.unknownTokens
  }, [props.canEdit, props.committed, props.side, words, terms, namingRules])

  // 사전이 바뀌어 칩이 사라지면 펼친 폼도 닫는다.
  useEffect(() => {
    if (openChip !== null && !chips.includes(openChip)) {
      setOpenChip(null)
      setChipValue('')
    }
  }, [chips, openChip])

  const check =
    openChip === null
      ? null
      : canRegisterWord(
          model,
          props.side === 'logical'
            ? { logicalName: openChip, abbreviation: chipValue }
            : { logicalName: chipValue, abbreviation: openChip },
        )

  // ⚠️ 라벨은 **채우는 대상** 기준이다 — 버튼이 놓인 칸의 반대편을 채운다.
  const fillLabel = props.side === 'physical' ? '논리명 채우기' : '물리명 채우기'
  const FillIcon = props.side === 'physical' ? ArrowDown : ArrowUp
  const listId = `${props.id}-completions`

  return (
    <div className="grid gap-1.5">
      <Field label={props.label} isRequired>
        <div className="relative flex items-center gap-1">
          <TextInput
            data-testid={props.id}
            // ⚠️ 읽기 전용에서는 combobox 로 노출하지 않는다 — 목록이 canEdit 로 막혀 있어
            // 스크린리더가 "펼칠 수 있다"고 읽어도 절대 열리지 않는다.
            role={props.canEdit ? 'combobox' : undefined}
            aria-expanded={props.canEdit ? open : undefined}
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open ? `${listId}-${active}` : undefined}
            autoComplete="off"
            value={props.value}
            readonly={!props.canEdit}
            className={cn('min-w-0 flex-1', props.side === 'physical' && 'font-mono')}
            onFocus={() => setFocused(true)}
            onChange={(e) => {
              setDismissed(false)
              props.onChange(e.target.value)
            }}
            onBlur={(e) => {
              const value = e.target.value
              // 목록 항목을 누른 경우 mousedown 의 preventDefault 로 blur 가 오지 않는다.
              // 그래도 방어로 한 틱 미뤄 확정이 먼저 반영되게 한다.
              if (pendingBlur.current) clearTimeout(pendingBlur.current.timer)
              const run = () => {
                pendingBlur.current = null
                setFocused(false)
                props.onCommit(value, false)
              }
              pendingBlur.current = { timer: setTimeout(run, 0), run }
            }}
            onKeyDown={(e) => {
              if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                const delta = e.key === 'ArrowDown' ? 1 : -1
                setActive((i) => (i + delta + completions.items.length) % completions.items.length)
                return
              }
              if (open && e.key === 'Enter') {
                // 목록이 열려 있는 동안 Enter 는 확정 전용이다 — 커밋으로 내려가지 않는다.
                e.preventDefault()
                const item = completions.items[active]
                if (item) apply(item)
                return
              }
              if (open && e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation() // 상위(다이얼로그·캔버스)로 새면 안 된다
                setDismissed(true)
                return
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                props.onCommit(props.value, true)
              }
            }}
          />
          {props.canEdit && (
            <IconButton
              label={fillLabel}
              icon={icon(FillIcon)}
              // ⚠️ 포커스를 뺏지 않는다 — 커서가 입력란에 남아 이어서 칠 수 있다.
              // 「화살표를 눌러도 포커스가 입력란에 남는다」가 이 줄을 잠근다(뮤테이션 수와는 무관하다).
              preventFocusOnPress
              onClick={props.onFillOther}
            />
          )}
          {open && (
            <ul
              id={listId}
              role="listbox"
              className="absolute top-full right-0 left-0 z-50 mt-1 max-h-56 overflow-y-auto rounded-ui border border-ui-border bg-ui-popover p-1 shadow-md"
            >
              {completions.items.map((item, i) => (
                <li
                  key={`${item.kind}-${item.insert}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-ui-sm px-2 py-1',
                    i === active && 'bg-ui-hover',
                  )}
                  onMouseDown={(e) => e.preventDefault()} // blur 로 목록이 닫히기 전에 클릭이 온다
                  onClick={() => apply(item)}
                >
                  <Text className={props.side === 'physical' ? 'font-mono' : undefined}>
                    {item.insert}
                  </Text>
                  <Text size="sm" color="muted" className="shrink-0">
                    {item.kind === 'term' ? `용어 · ${item.hint}` : item.hint}
                  </Text>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Field>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <Text size="sm" color="muted">
            미등록
          </Text>
          {chips.map((chip) => (
            <Button
              key={chip}
              size="sm"
              color="neutral"
              sizing="compact"
              className={props.side === 'physical' ? 'font-mono' : undefined}
              startIcon={icon(Plus)}
              label={chip}
              aria-label={`${chip} 등록`}
              aria-expanded={openChip === chip}
              preventFocusOnPress
              onClick={() => {
                setOpenChip((cur) => (cur === chip ? null : chip))
                setChipValue('')
              }}
            />
          ))}
        </div>
      )}
      {openChip !== null && (
        <div className="grid gap-1 rounded-ui border border-ui-border p-2">
          <Text size="sm" weight="medium">
            {openChip}
          </Text>
          <div className="flex items-center gap-1">
            <TextInput
              aria-label={`${openChip} ${props.side === 'logical' ? '약어' : '논리명'}`}
              placeholder={props.side === 'logical' ? '약어' : '논리명'}
              className={cn('min-w-0 flex-1', props.side === 'logical' && 'font-mono')}
              value={chipValue}
              onChange={(e) => setChipValue(e.target.value)}
            />
            <Button
              label="단어 등록"
              disabled={!check?.ok}
              preventFocusOnPress
              onClick={() => {
                const target = openChip
                const value = chipValue
                setOpenChip(null)
                setChipValue('')
                if (props.side === 'logical') props.onRegisterWord(target, value)
                else props.onRegisterWord(value, target)
              }}
            />
          </div>
          {check?.abbrClash && (
            <Text size="sm" color="muted">
              이미 사용 중인 약어입니다
            </Text>
          )}
          {check?.reason === 'duplicate' && (
            <Text size="sm" color="danger">
              사전에 이미 있는 이름입니다
            </Text>
          )}
        </div>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteColumnCascade, deleteRelationship } from '@erdd/core'
import { toast } from '@/lib/toast'
import { useEditorStore } from './store.js'
import { useModelMutation } from './use-model.js'
import { newId } from './uid.js'
import { parseClipboard, serializeColumns, serializeNotes, serializeTables } from './clipboard.js'
import {
  pasteColumns,
  pasteNotes,
  pasteTables,
  planPasteColumnIds,
  planPasteNoteIds,
  planPasteTableIds,
} from './clipboard-edits.js'
import { removeTable } from './model-edits.js'
import { removeNote } from './note-edits.js'

/** 붙여넣은 테이블을 원본 위에 겹치지 않게 밀어 놓는 거리(px). */
const PASTE_OFFSET = { x: 40, y: 40 }

/** 입력 중인가 — 그렇다면 단축키를 전부 브라우저 기본 동작에 넘긴다. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/** 마우스로 골라 둔 글이 있는가. */
const hasSelectedText = (): boolean => document.getSelection()?.isCollapsed === false

/** 고른 것을 클립보드에 담을 글. 선택은 항상 한 종류다(store의 CLEARED_SELECTION). 컬럼을 골랐으면 컬럼만 담는다. */
function serializeSelection(s: ReturnType<typeof useEditorStore.getState>): string {
  return JSON.stringify(
    s.selectedNoteId
      ? serializeNotes(s.model, [s.selectedNoteId])
      : s.selectedColumnIds.length > 0
        ? serializeColumns(s.model, s.selectedColumnIds)
        : serializeTables(s.model, s.selectedTableIds),
  )
}

/** 복사 이벤트에 글을 싣고, 실렸는지 돌려준다. 싣지 못했으면 클립보드에 있던 것을 그대로 둔다. */
function carry(e: ClipboardEvent, text: string): boolean {
  e.clipboardData?.setData('text/plain', text)
  if (e.clipboardData?.getData('text/plain') !== text) return false
  e.preventDefault()
  return true
}

/**
 * 다이얼로그가 열려 있는가 — 그렇다면 단축키를 전부 브라우저 기본 동작에 넘긴다.
 * 편집 다이얼로그 안의 복사·붙여넣기는 브라우저 기본 동작이어야 한다(editor-state.md 「단축키」).
 *
 * `e.target`이 아니라 **문서 전체**를 본다. 다이얼로그가 떠 있어도 포커스는 닫기 버튼·
 * DialogContent 자신처럼 입력란이 아닌 곳에 있을 수 있고, 그때 Delete가 모달 뒤의 선택
 * 테이블을 지우는 것이 이 가드가 막는 사고다.
 *
 * 표식으로 `role` 만 본다. 닫힌 창은 언마운트되어 잔류 오탐이 없고, 닫히는 애니메이션 동안에는 계속 막는다
 * (막는 방향이 안전한 실패다).
 *
 * ⚠️ 토스트를 빼야 한다. `@develma/ui` 의 토스트는 `role="alertdialog"` 에 `aria-modal="false"` 다 — 빼지 않으면
 * 「저장했습니다」가 떠 있는 동안 캔버스 단축키가 전부 조용히 죽는다.
 */
function isDialogOpen(): boolean {
  return (
    document.querySelector('[role="dialog"], [role="alertdialog"]:not([aria-modal="false"])') !==
    null
  )
}

/**
 * 메뉴가 열려 있는가 — 그렇다면 단축키를 전부 브라우저 기본 동작에 넘긴다.
 *
 * 메뉴는 `role="menu"` 라 `isDialogOpen` 에 걸리지 않는다. 이 가드가 없으면
 * 컬럼 더보기 메뉴를 연 채 Delete 를 누를 때 메뉴 뒤의 선택 테이블이 확인 없이 지워진다.
 * 다이얼로그 가드와 같이 문서 전체를 본다 — 닫힌 메뉴는 언마운트되므로 잔류 오탐이 없다.
 */
function isMenuOpen(): boolean {
  return document.querySelector('[role="menu"]') !== null
}

/**
 * 포커스가 우측 편집 패널 안인가 — 그렇다면 Delete/Backspace 는 아무것도 지우지 않는다.
 *
 * 패널은 폼이다. 컬럼을 편집하려면 그 컬럼을 선택(=펼침)해야 하므로, 패널을 누른 뒤 친 Backspace 가
 * 선택 컬럼을 `deleteColumnCascade` 로 지우는(관계까지) 사고가 패널을 쓸 때마다 열린다.
 * 판정은 DOM 위치 하나다(`edit-panel.tsx` 의 `data-editor-panel`) — 컴포넌트별 예외 목록을 두지 않는다.
 * 패널 경계가 포커스를 받으므로(`tabIndex={-1}`) 패널 어디를 눌러도, 어느 브라우저든 이 판정에 걸린다.
 */
function isInEditPanel(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-editor-panel]') !== null
}

/**
 * 마지막으로 누르거나 포커스가 간 곳이 편집 패널인가. 누른 단추가 그 동작으로 사라지면(인덱스 컬럼 제거, 컬럼
 * 삭제) 포커스가 body 로 떨어져 `isInEditPanel` 만으로는 안 걸리고, 이어 친 Backspace 가 선택 테이블을 지운다.
 *
 * 패널에서 연 메뉴는 문서 끝에 그려지므로 세지 않고 넘긴다 — 그 앞의 판정이 이어진다.
 */
function useLastTouchedPanel() {
  const touched = useRef(false)
  useEffect(() => {
    const onTouch = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return
      touched.current = isInEditPanel(e.target)
    }
    document.addEventListener('pointerdown', onTouch, true)
    document.addEventListener('focusin', onTouch, true)
    return () => {
      document.removeEventListener('pointerdown', onTouch, true)
      document.removeEventListener('focusin', onTouch, true)
    }
  }, [])
  return touched
}

/**
 * 캔버스 단축키. document에 걸되 입력 중에는 아무것도 하지 않는다.
 * 복사·잘라내기·붙여넣기는 키가 아니라 copy·cut·paste 이벤트로 받는다(editor-state.md 「단축키」) —
 * `navigator.clipboard` 는 https 가 아닌 주소에 없고, 읽을 때 권한을 묻는 브라우저가 있다.
 */
export function useEditorShortcuts({ projectId }: { projectId: string }) {
  const mutate = useModelMutation(projectId)
  const lastTouchedPanel = useLastTouchedPanel()
  /*
   * Delete 키가 **테이블 2개 이상**을 겨눌 때 띄울 확인 대상. 빈 배열이면 다이얼로그가 없다.
   *
   * 다중 삭제는 진입점이 몇 개든 확인을 거친다 — undo로 되돌아가긴 하나
   * 실시간으로 남의 화면에도 즉시 반영되는 파괴적 동작이고, 잘못 선택한 채 누르는 것이 다중
   * 선택에서 훨씬 쉽다. 툴바 버튼·일괄 패널과 **같은 BulkDeleteDialog**를 쓴다(나눠 보낼 때의 진행
   * 토스트가 그 안에 있으므로 이 경로에도 자동으로 따라온다).
   *
   * 단일 선택은 기존 동작(즉시 삭제) 그대로다. 컬럼 삭제도 그대로다 — 확인을 요구하는 것은
   * 테이블 일괄 삭제이고, 컬럼은 테이블 하나 안에서 일어나 되돌리기 범위가 눈에 보인다.
   *
   * 다이얼로그가 떠 있는 동안 단축키는 전부 멈춘다(아래 `isDialogOpen` 가드) — Delete를 연타해도
   * 뒤에서 또 삭제가 나가지 않는다.
   */
  const [confirmingIds, setConfirmingIds] = useState<readonly string[]>([])
  const closeConfirm = useCallback(() => setConfirmingIds([]), [])

  useEffect(() => {
    /** 다음 copy·cut 이 단축키에서 온 것인가. 오른쪽 클릭이나 메뉴의 「복사」 도 같은 이벤트로 온다. */
    let fromKey = false

    /**
     * 이 복사·잘라내기를 이 훅이 맡는가. 맡지 않으면 브라우저가 고른 글을 복사한다.
     *
     * 글과 모델을 모두 골라 두었으면 단축키는 모델을, 메뉴는 글을 복사한다.
     * 입력 중인지는 `e.target` 이 아니라 포커스로 본다 — Firefox 는 `<select>` 에 포커스가 있어도 body 에 낸다.
     */
    const takes = (e: Event) => {
      if (isTypingTarget(document.activeElement) || isDialogOpen() || isMenuOpen()) return false
      if (!fromKey && hasSelectedText()) return false
      const { canEdit, selectedNoteId, selectedTableIds } = useEditorStore.getState()
      if (!canEdit && e.type.endsWith('cut')) return false
      return selectedNoteId !== null || selectedTableIds.length > 0
    }

    // 고른 글이 없으면 브라우저는 메뉴의 「복사」·「잘라내기」 를 막아 둔다. 이 이벤트를 막아야 풀린다.
    const onBeforeCopyOrCut = (e: Event) => {
      if (takes(e)) e.preventDefault()
    }

    const onCopyOrCut = (e: ClipboardEvent) => {
      const taken = takes(e)
      fromKey = false
      if (!taken) return
      const s = useEditorStore.getState()
      const isCut = e.type === 'cut'
      if (!carry(e, serializeSelection(s))) {
        toast.error('복사하지 못했습니다', isCut ? '선택한 항목은 삭제하지 않았습니다.' : undefined)
        return
      }
      if (!isCut) return

      if (s.selectedNoteId) {
        const noteId = s.selectedNoteId
        void mutate((m) => removeNote(m, noteId), { summary: '메모 잘라내기' })
        s.selectNote(null)
        return
      }
      // 편집 1건 · 실행 취소 1회. 5,000 op 를 넘으면 Revision 은 조각 수만큼 쌓인다
      // (guides/data-layer.md 「한 요청의 op 상한은 …」).
      const columnIds = [...s.selectedColumnIds]
      const tableIds = [...s.selectedTableIds]
      void mutate(
        (m) =>
          columnIds.length > 0
            ? columnIds.reduce((acc, id) => deleteColumnCascade(acc, id), m)
            : tableIds.reduce((acc, id) => removeTable(acc, id), m),
        { summary: '잘라내기' },
      )
      s.select(null)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      fromKey = (e.metaKey || e.ctrlKey) && /^[cx]$/i.test(e.key)
      if (isTypingTarget(e.target) || isDialogOpen() || isMenuOpen()) return
      const s = useEditorStore.getState()
      const { canEdit, selectedTableIds, selectedColumnIds } = s
      const nothingSelected = selectedTableIds.length === 0

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (isInEditPanel(e.target) || (e.target === document.body && lastTouchedPanel.current)) {
          // 지우지 않을 뿐 아니라 기본 동작도 막는다 — WebKit 은 입력란 밖의 Backspace 를 「뒤로 가기」로
          // 처리하는 설정이 있어, 막지 않으면 패널을 누른 뒤의 Backspace 가 에디터를 떠난다.
          e.preventDefault()
          return
        }
        // 메모·관계는 우측 패널 버튼과 **같은 함수·같은 summary·같은 순서**(선택을 먼저 비우고
        // mutate)를 쓴다 — 진입점이 둘이면 규칙은 하나여야 한다.
        // 확인 다이얼로그는 없다: 그 정책은 「테이블 2개 이상」에만 걸리고 메모·관계는 단일 선택이다.
        //
        // ⚠️ 아래 `selectNote(null)`/`selectRelationship(null)` 은 **테스트로 잠기지 않는다.**
        // 지워도 동작이 같기 때문이다 — 삭제가 반영되면 `pruneSelection`(→ `keptSelection`)이
        // 모델에서 사라진 id 를 어차피 걷어낸다. 패널 버튼과의 **대칭으로** 남긴다.
        // 관측 불가능한 것을 행위 테스트로 잠그려 하지 마라(editor-state.md 「알려진 한계」 의 「관측할 수 없는 것」).
        if (s.selectedNoteId) {
          if (!canEdit) return
          e.preventDefault()
          const noteId = s.selectedNoteId
          s.selectNote(null)
          void mutate((m) => removeNote(m, noteId), { summary: '메모 삭제' })
          return
        }
        if (s.selectedRelationshipId) {
          if (!canEdit) return
          e.preventDefault()
          const relId = s.selectedRelationshipId
          s.selectRelationship(null)
          // ⚠️ deleteRelationship 이다 — 자식 FK 컬럼을 일부러 보존한다.
          // deleteColumnCascade 로 바꾸면 같은 「관계 삭제」가 진입점에 따라 다른 결과를 낸다.
          void mutate((m) => deleteRelationship(m, relId), { summary: '관계 삭제' })
          return
        }
        if (!canEdit || nothingSelected) return
        e.preventDefault()
        const columnIds = [...selectedColumnIds]
        const tableIds = [...selectedTableIds]
        // 테이블 2개 이상은 확인을 거친다(위 주석). 컬럼 선택이 있으면 컬럼 삭제 경로이고
        // 그때 테이블은 불변식상 하나뿐이라 여기 걸리지 않는다.
        if (columnIds.length === 0 && tableIds.length >= 2) {
          setConfirmingIds(tableIds)
          return
        }
        void mutate(
          (m) =>
            columnIds.length > 0
              ? columnIds.reduce((acc, id) => deleteColumnCascade(acc, id), m)
              : tableIds.reduce((acc, id) => removeTable(acc, id), m),
          { summary: columnIds.length > 0 ? '컬럼 삭제' : '테이블 삭제' },
        )
        // 지운 대상은 선택에서 빼야 한다. 컬럼을 지웠을 때 잔재를 남기면 모델에 없는 컬럼 id가
        // selectedColumnIds에 남고, 이어지는 Cmd+C가 `{"kind":"columns","columns":[]}` 빈
        // 페이로드로 **시스템 클립보드를 덮는다**(사용자는 테이블을 복사한 줄 안다).
        // 그렇다고 select(null)로 통째 비우면 보던 테이블에서 벗어난다 — 테이블 선택은 남긴다.
        // `select(tableId)`가 CLEARED_SELECTION을 거쳐 그 테이블만 남기고 컬럼을 비운다.
        // 컬럼 선택은 테이블이 하나일 때만 성립하므로(store 불변식) tableIds[0]가 그 테이블이다.
        s.select(columnIds.length > 0 ? tableIds[0]! : null)
      }
    }

    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(document.activeElement) || isDialogOpen() || isMenuOpen()) return
      const s = useEditorStore.getState()
      if (!s.canEdit) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      const payload = parseClipboard(text)
      if (!payload) return // 이 앱이 쓴 것이 아니면 조용히 무시한다
      e.preventDefault()

      if (payload.kind === 'columns') {
        const tableId = s.selectedTableIds.length === 1 ? s.selectedTableIds[0] : undefined
        if (tableId === undefined) return
        const ids = planPasteColumnIds(payload, newId) // producer 밖에서 발급
        void mutate((m) => pasteColumns(m, payload, { tableId, ids }), { summary: '컬럼 붙여넣기' })
        return
      }

      if (payload.kind === 'notes') {
        // ⚠️ 그룹 뷰에서는 메모를 만들 수 없다 — 하단 바 「메모」 버튼이 `disabled={!!activeGroupView}`
        // 로 막는 것과 **같은 규칙**이다(진입점이 둘이면 규칙은 하나여야 한다).
        // 이 가드가 없으면 메모가 모델에는 들어가는데 캔버스에는 안 그려진다(그룹 뷰는 noteNodes 를
        // 빼고 조립한다 — canvas.tsx) — 그리고 아래 selectNote 가 **보이지 않는 것을 선택해**
        // 편집 패널만 열린다. 붙여넣기는 선택과 무관하게 도달하므로 C·X 와 달리 이 갈래가 실재한다.
        if (s.activeGroupView) return
        const ids = planPasteNoteIds(payload, newId) // producer 밖에서 발급
        void mutate((m) => pasteNotes(m, payload, { ids, offset: PASTE_OFFSET }), {
          summary: '메모 붙여넣기',
        })
        // 테이블 붙여넣기가 selectTables로 하는 것과 대칭 — 붙여넣은 것이 곧바로 선택된다.
        const first = ids[0]
        if (first !== undefined) s.selectNote(first)
        return
      }

      const ids = planPasteTableIds(payload, newId)
      void mutate((m) => pasteTables(m, payload, { ids, offset: PASTE_OFFSET }), {
        summary: '테이블 붙여넣기',
      })
      s.selectTables(ids.map((i) => i.tableId))
    }

    const stop = new AbortController()
    const { signal } = stop
    document.addEventListener('keydown', onKeyDown, { signal })
    document.addEventListener('beforecopy', onBeforeCopyOrCut, { signal })
    document.addEventListener('beforecut', onBeforeCopyOrCut, { signal })
    document.addEventListener('copy', onCopyOrCut, { signal })
    document.addEventListener('cut', onCopyOrCut, { signal })
    document.addEventListener('paste', onPaste, { signal })
    return () => stop.abort()
  }, [mutate])

  // 다이얼로그는 훅이 그릴 수 없으므로 상태만 넘기고 렌더는 Canvas가 한다.
  return { confirmingIds, closeConfirm }
}

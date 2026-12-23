import { useState } from 'react'

/**
 * blur 에 커밋하는 입력칸의 초안. 규칙은 둘이다.
 *
 * - **치는 중이 아니면 모델을 따라간다.** 실행 취소·다시 읽기·남의 편집이 와도 칸에 옛 값이 남지 않는다. 남으면
 *   스치기만 해도 그 값이 다시 커밋돼 되돌린 것과 남의 편집을 덮는다.
 * - **치는 중이면 친 글을 지킨다.** 남의 편집이 와도 지우지 않는다. 떠날 때 내 값이 커밋된다.
 *
 * `owner` 는 이 칸이 고치는 대상의 id 다. 대상이 바뀌면 값이 같아도 새로 시작한다 — 치던 글이 다른 대상에 커밋되지 않게.
 *
 * ⚠️ `key={value}` 로 칸을 새로 만드는 방식으로 되돌리지 마라 — 치는 도중에 값이 바뀌면 친 글과 포커스가 함께 사라진다.
 * effect 에서 이전 값을 ref 로 견주는 방식도 안 된다 — React 가 갱신 함수를 나중에 돌리면 ref 가 이미 새 값이다.
 */
export function useDraft(value: string, owner: string) {
  const [state, setState] = useState({ owner, value, draft: value, typing: false })
  let current = state
  if (state.owner !== owner) current = { owner, value, draft: value, typing: false }
  else if (state.value !== value)
    current = { ...state, value, draft: state.typing ? state.draft : value }
  if (current !== state) setState(current)

  return {
    draft: current.draft,
    /** 아직 커밋하지 않은 값을 넣는다. */
    type: (draft: string) => setState((s) => ({ ...s, draft, typing: true })),
    /** 커밋했거나 고친 것 없이 떠났다. 이제부터 모델을 따라간다. `draft` 를 주면 그 값을 보인다. */
    settle: (draft?: string) => setState((s) => ({ ...s, draft: draft ?? s.draft, typing: false })),
  }
}

/** `useDraft` 를 입력칸에 바로 잇는다. 떠날 때 값이 달라졌으면 `onCommit` 을 부른다. */
export function useDraftInput(
  value: string,
  owner: string,
  onCommit: (value: string) => void,
  normalize: (value: string) => string = (v) => v,
) {
  const { draft, type, settle } = useDraft(value, owner)
  type Event = { target: { value: string } }
  return {
    value: draft,
    onChange: (e: Event) => type(normalize(e.target.value)),
    onBlur: (e: Event) => {
      settle()
      if (e.target.value !== value) onCommit(e.target.value)
    },
  }
}

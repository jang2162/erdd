import { createElement } from 'react'
import { toast as uiToast } from '@develma/ui'

/** 저절로 닫히기까지의 시간. 실패와 진행 중인 토스트는 `@develma/ui` 가 저절로 닫지 않는다. */
const TIMEOUT = 4000

/**
 * 토스트를 띄우는 하나뿐인 길. 화면은 `@develma/ui` 의 `toast` 를 직접 부르지 않는다 — 닫히는 시간과
 * 「같은 알림은 쌓지 않는다」를 여기 한 곳이 정한다. 실패 토스트는 사람이 닫을 때까지 남으므로, 같은 실패를
 * 되풀이하면 같은 글이 줄줄이 쌓인다. 그래서 글을 `id` 로 쓴다.
 */
export const toast = {
  success: (title: string) =>
    uiToast({ id: `success:${title}`, title, color: 'success' }, { timeout: TIMEOUT }),
  info: (title: string) =>
    uiToast({ id: `info:${title}`, title, color: 'info' }, { timeout: TIMEOUT }),
  /** `description` 은 저장하지 못한 내용처럼 알림마다 다른 것이다. 다르면 따로 쌓인다. */
  error: (title: string, description?: string) =>
    uiToast({
      id: `error:${title}${description === undefined ? '' : `:${description}`}`,
      title,
      ...(description === undefined
        ? {}
        : {
            description: createElement('span', { className: 'whitespace-pre-line' }, description),
          }),
      color: 'danger',
    }),
  /** 진행 중. 같은 `id` 로 다시 부르면 글만 바뀐다. 끝나면 `dismiss(id)` 로 닫는다. */
  loading: (title: string, { id }: { id: string }) =>
    uiToast({ id, title, progress: 'indeterminate' }),
  /** 되돌릴 수 있는 삭제. 삭제마다 하나씩 쌓인다 — 합치면 먼저 지운 것을 되살릴 길이 사라진다. */
  undo: (title: string, options: { description?: string; onUndo: () => void }) =>
    uiToast.undo({ title, ...options }),
  dismiss: (id: string) => uiToast.close(id),
}

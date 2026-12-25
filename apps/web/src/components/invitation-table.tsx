import type { ReactNode, RefObject } from 'react'
import {
  Badge,
  Button,
  Cell,
  Column,
  EmptyState,
  Row,
  Table,
  TableBody,
  TableHeader,
  useConfirm,
} from '@develma/ui'
import {
  INVITATION_STATUS_LABEL,
  canRevokeInvitation,
  invitationStatus,
} from '@/lib/invitation-status'
import { Loading } from '@/components/load-state'

type InvitationRow = {
  id: string
  email: string
  expiresAt: Date | string
  usedAt: Date | string | null
}

/** 보낸 초대 목록. 조직 초대와 관리자 초대가 함께 쓴다 — 두 목록은 역할 칸만 다르다. */
export function InvitationTable<T extends InvitationRow>({
  rows,
  isPending,
  isError,
  renderRole,
  headingRef,
  onRevoke,
}: {
  rows: readonly T[]
  isPending: boolean
  isError: boolean
  renderRole: (row: T) => ReactNode
  /** 취소한 줄이 사라지면 포커스가 갈 구역 제목. */
  headingRef: RefObject<HTMLElement | null>
  /** 서버가 거절하면 던진다 — 확인 창이 그 까닭을 보인다. */
  onRevoke: (row: T) => Promise<unknown>
}) {
  const confirm = useConfirm()
  return (
    <Table aria-label="보낸 초대" narrow="stack">
      <TableHeader>
        <Column isRowHeader>이메일</Column>
        <Column>역할</Column>
        <Column>상태</Column>
        <Column>만료</Column>
        <Column align="end">동작</Column>
      </TableHeader>
      <TableBody
        renderEmptyState={() =>
          isPending ? (
            <Loading className="py-8 text-center" />
          ) : isError ? null : (
            <EmptyState size="sm" title="보낸 초대가 없습니다" />
          )
        }
      >
        {rows.map((inv) => {
          const status = invitationStatus(inv)
          return (
            <Row key={inv.id} id={inv.id}>
              <Cell className="font-mono">{inv.email}</Cell>
              <Cell>{renderRole(inv)}</Cell>
              <Cell nowrap>
                {status === 'pending' ? (
                  <Badge color="info">{INVITATION_STATUS_LABEL[status]}</Badge>
                ) : (
                  INVITATION_STATUS_LABEL[status]
                )}
              </Cell>
              <Cell nowrap className="text-ui-muted">
                {new Date(inv.expiresAt).toLocaleString('ko-KR')}
              </Cell>
              <Cell
                align="end"
                label=""
                // 표가 줄마다 접히면 빈 칸이 빈 줄로 남는다.
                className={canRevokeInvitation(inv) ? undefined : '@max-[640px]/table:hidden'}
              >
                {/*
                  만료로 보여도 취소를 남긴다 — 만료 판정은 클라이언트 시계 기준이고, 시계가
                  앞서 있으면 살아 있는 초대에서 취소 버튼이 사라져 죽일 방법이 없어진다.
                  이미 사용된 것에만 내지 않는다. 서버도 조건부 UPDATE로 나머지를 거절한다.
                */}
                {canRevokeInvitation(inv) && (
                  <Button
                    color="neutral"
                    size="sm"
                    label="초대 취소"
                    onClick={() =>
                      void confirm({
                        tone: 'danger',
                        title: `${inv.email} 초대를 취소할까요?`,
                        description:
                          '보낸 링크를 더 이상 쓸 수 없습니다. 다시 초대하려면 새 링크를 만들어 보내세요.',
                        confirmLabel: '초대 취소',
                        // 「취소」 로 두면 초대를 취소한다는 뜻으로도 읽힌다.
                        cancelLabel: '닫기',
                        fallbackFocusRef: headingRef,
                        onConfirm: () => onRevoke(inv),
                      })
                    }
                  />
                )}
              </Cell>
            </Row>
          )
        })}
      </TableBody>
    </Table>
  )
}

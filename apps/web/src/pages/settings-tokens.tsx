import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Card,
  CardBody,
  CopyField,
  EmptyState,
  Field,
  Heading,
  List,
  ListItem,
  Text,
  TextInput,
  useConfirm,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import { useTRPC } from '@/lib/trpc'

export function AccessTokensCard() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const heading = useRef<HTMLHeadingElement>(null)
  const [name, setName] = useState('')
  const [issued, setIssued] = useState<string | null>(null)

  const listOptions = trpc.auth.tokens.list.queryOptions()
  const list = useQuery(listOptions)

  const create = useMutation(
    trpc.auth.tokens.create.mutationOptions({
      onSuccess: (data) => {
        setIssued(data.token)
        setName('')
        void queryClient.invalidateQueries({ queryKey: listOptions.queryKey })
      },
      onError: (err) => toast.error(err.message),
    }),
  )

  const revoke = useMutation(
    trpc.auth.tokens.revoke.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: listOptions.queryKey })
      },
    }),
  )

  return (
    <Card>
      <CardBody>
        <section className="grid gap-4">
          <div>
            <Heading ref={heading} level={2} size="title" tabIndex={-1}>
              액세스 토큰
            </Heading>
            <Text as="p" color="muted">
              CLI에서 사용합니다. 권한은 내 조직·프로젝트 역할과 같습니다.
            </Text>
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              create.mutate({ name })
            }}
          >
            <Field label="토큰 이름" className="flex-1">
              <TextInput
                value={name}
                placeholder="예: 노트북"
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Button
              type="submit"
              label="발급"
              loading={create.isPending}
              disabled={name.trim() === ''}
            />
          </form>

          {issued !== null && (
            <Alert color="warn">
              <div className="grid gap-2">
                <CopyField
                  value={issued}
                  rows={2}
                  aria-label="발급한 토큰"
                  className="font-mono"
                  copiedDuration={Infinity}
                />
                이 토큰은 지금만 볼 수 있습니다. 잃어버리면 새로 발급하세요.
              </div>
            </Alert>
          )}

          <List
            divider
            wrap
            flush
            emptyState={
              list.isPending ? undefined : <EmptyState size="sm" title="토큰이 없습니다" />
            }
          >
            {(list.data ?? []).map((t) => (
              <ListItem
                key={t.id}
                title={t.name}
                action={
                  <Button
                    color="danger"
                    size="sm"
                    label="폐기"
                    aria-label={`${t.name} 폐기`}
                    onClick={() =>
                      void confirm({
                        tone: 'danger',
                        title: `‘${t.name}’ 토큰을 폐기할까요?`,
                        description: '이 토큰을 쓰는 CLI의 접속이 바로 끊기며 되돌릴 수 없습니다.',
                        confirmLabel: '폐기',
                        fallbackFocusRef: heading,
                        onConfirm: () => revoke.mutateAsync({ id: t.id }),
                      })
                    }
                  />
                }
              >
                {t.lastUsedAt === null
                  ? '사용 기록 없음'
                  : `마지막 사용 ${new Date(t.lastUsedAt).toLocaleDateString('ko-KR')}`}
              </ListItem>
            ))}
          </List>
        </section>
      </CardBody>
    </Card>
  )
}

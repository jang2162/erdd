import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileUp, Plus, Trash2, Upload } from 'lucide-react'
import {
  Button,
  Card,
  EmptyState,
  Field,
  Icon,
  IconButton,
  List,
  ListItem,
  TextInput,
  useConfirm,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import { LIBRARY_FILE_EXTENSION } from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { formatCount } from '@/lib/format'
import { libraryDomainsQueryKey } from '@/lib/library-domains'
import { FormDialog } from '@/components/form-dialog'
import { LibraryImportDialog, type LibraryImportTarget } from '@/components/library-import-dialog'
import { LibraryViewDialog } from '@/components/library-view-dialog'
import { Loading, LoadError } from '@/components/load-state'
import { Section, useSectionHeading } from '@/components/section'

/**
 * 전역(/admin)·조직(/org/:orgId) 공용 리소스 라이브러리 관리 화면.
 * 데이터 모델과 로직은 두 스코프가 완전히 같고 권한 판정만 서버에서 갈린다.
 * 라이브러리 행을 누르면 조회 모달(`LibraryViewDialog`)이 열린다 — 항목은 그 모달이 페이지 단위로 받는다.
 */
export function ResourceLibraryManager({
  scope,
  orgId,
  canManage,
}: {
  scope: 'global' | 'org'
  orgId?: string
  canManage: boolean
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const heading = useSectionHeading()
  const listInput = scope === 'global' ? { scope } : { scope, orgId: orgId! }
  const libraries = useQuery(trpc.resource.library.list.queryOptions(listInput))
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [importTarget, setImportTarget] = useState<LibraryImportTarget | null>(null)

  const invalidateLibraries = () =>
    queryClient.invalidateQueries({ queryKey: trpc.resource.library.list.queryKey(listInput) })
  const invalidateItems = (libraryId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: trpc.resource.items.page.queryKey({ libraryId }) }),
      queryClient.invalidateQueries({ queryKey: libraryDomainsQueryKey(libraryId) }),
    ])
  const onError = (err: { message: string }) => toast.error(err.message)

  /** 배포 파일을 내려받는다 — 읽을 수 있으면 누구나(배포 목적). */
  const onExport = async (lib: { id: string; name: string }) => {
    try {
      const res = await queryClient.fetchQuery(
        trpc.resource.library.export.queryOptions({ libraryId: lib.id }),
      )
      const url = URL.createObjectURL(new Blob([res.text], { type: 'application/yaml' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${lib.name.replace(/[\\/:*?"<>|]/g, '_')}${LIBRARY_FILE_EXTENSION}`
      a.click()
      URL.revokeObjectURL(url)
      if (res.danglingDomainRefs > 0) {
        toast.info(
          `삭제된 도메인을 가리키던 용어 ${formatCount(res.danglingDomainRefs)}건은 도메인 없이 내보냈습니다`,
        )
      }
    } catch (err) {
      onError(err as { message: string })
    }
  }

  const createLibrary = useMutation(
    trpc.resource.library.create.mutationOptions({
      onSuccess: async () => {
        toast.success('라이브러리를 만들었습니다')
        setCreateOpen(false)
        setNewName('')
        setNewDescription('')
        await invalidateLibraries()
      },
      onError,
    }),
  )
  const removeLibrary = useMutation(
    trpc.resource.library.remove.mutationOptions({
      onSuccess: async (_data, variables) => {
        if (viewingId === variables.libraryId) setViewingId(null)
        await invalidateLibraries()
      },
    }),
  )

  const viewing = libraries.data?.find((lib) => lib.id === viewingId) ?? null

  return (
    <Section
      headingRef={heading}
      title={scope === 'global' ? '전역 공용 리소스' : '조직 공용 리소스'}
      description='프로젝트에서 "공용 리소스" 화면으로 가져가 쓰는 표준 단어·용어·도메인·커스텀 항목입니다.'
      action={
        canManage && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              color="neutral"
              label="라이브러리 만들기"
              startIcon={
                <Icon>
                  <Plus />
                </Icon>
              }
              onClick={() => setCreateOpen(true)}
            />
            <Button
              size="sm"
              color="neutral"
              label="파일에서 만들기"
              startIcon={
                <Icon>
                  <FileUp />
                </Icon>
              }
              onClick={() =>
                setImportTarget(
                  scope === 'global'
                    ? { kind: 'create', scope }
                    : { kind: 'create', scope, orgId: orgId! },
                )
              }
            />
          </div>
        )
      }
    >
      {libraries.isError ? (
        <LoadError message={libraries.error.message} onRetry={() => void libraries.refetch()} />
      ) : libraries.isPending ? (
        <Loading />
      ) : (
        <Card>
          <List
            divider
            wrap
            emptyState={<EmptyState size="sm" title="아직 라이브러리가 없습니다" />}
          >
            {libraries.data.map((lib) => (
              <ListItem
                key={lib.id}
                title={lib.name}
                onClick={() => setViewingId(lib.id)}
                action={
                  <>
                    <IconButton
                      size="sm"
                      label={`${lib.name} 내보내기`}
                      icon={
                        <Icon>
                          <Download />
                        </Icon>
                      }
                      onClick={() => void onExport(lib)}
                    />
                    {canManage && (
                      <IconButton
                        size="sm"
                        label={`${lib.name} 가져오기`}
                        icon={
                          <Icon>
                            <Upload />
                          </Icon>
                        }
                        onClick={() =>
                          setImportTarget({ kind: 'existing', libraryId: lib.id, name: lib.name })
                        }
                      />
                    )}
                    {canManage && (
                      <IconButton
                        size="sm"
                        color="danger"
                        buttonStyle="plain"
                        label={`${lib.name} 삭제`}
                        icon={
                          <Icon>
                            <Trash2 />
                          </Icon>
                        }
                        onClick={() =>
                          void confirm({
                            tone: 'danger',
                            title: `"${lib.name}"을(를) 삭제할까요?`,
                            description: `항목 ${formatCount(lib.itemCount)}개도 함께 삭제되고 되돌릴 수 없습니다. 이미 가져간 프로젝트의 사본은 그대로 남습니다.`,
                            confirmLabel: '삭제',
                            fallbackFocusRef: heading,
                            onConfirm: () => removeLibrary.mutateAsync({ libraryId: lib.id }),
                          })
                        }
                      />
                    )}
                  </>
                }
              >
                {lib.description || '설명 없음'} · 항목 {formatCount(lib.itemCount)}개
              </ListItem>
            ))}
          </List>
        </Card>
      )}

      <FormDialog
        title="라이브러리 만들기"
        isOpen={createOpen}
        onOpenChange={setCreateOpen}
        submitLabel="만들기"
        isPending={createLibrary.isPending}
        isSubmitDisabled={newName.trim() === ''}
        onSubmit={() =>
          createLibrary.mutate(
            scope === 'global'
              ? { scope, name: newName.trim(), description: newDescription.trim() }
              : {
                  scope,
                  orgId: orgId!,
                  name: newName.trim(),
                  description: newDescription.trim(),
                },
          )
        }
      >
        <Field label="이름" isRequired>
          <TextInput autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} />
        </Field>
        <Field label="설명">
          <TextInput value={newDescription} onChange={(e) => setNewDescription(e.target.value)} />
        </Field>
      </FormDialog>

      {viewing && (
        <LibraryViewDialog
          library={viewing}
          canManage={canManage}
          onClose={() => setViewingId(null)}
          onChanged={invalidateLibraries}
        />
      )}

      {importTarget && (
        <LibraryImportDialog
          target={importTarget}
          onClose={() => setImportTarget(null)}
          onDone={() => {
            setImportTarget(null)
            void invalidateLibraries()
            if (importTarget.kind === 'existing') void invalidateItems(importTarget.libraryId)
          }}
        />
      )}
    </Section>
  )
}

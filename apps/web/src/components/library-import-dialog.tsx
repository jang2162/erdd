import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Alert, Button, Checkbox, Dialog, Field, Text, TextInput } from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  RESOURCE_KIND_LABEL,
  dictIssueText,
  formatLibraryFileIssues,
  libraryDocFromDictSheets,
  parseLibraryFile,
  stringifyLibraryFile,
} from '@erdd/core'
import { useTRPC } from '@/lib/trpc'
import { formatCount } from '@/lib/format'
import { readDictSheets } from '@/editor/excel-file'
import { FileField } from '@/components/file-field'

export type LibraryImportTarget =
  | { kind: 'existing'; libraryId: string; name: string }
  | { kind: 'create'; scope: 'global' | 'org'; orgId?: string }

const SHOWN = 50
const text = (v: unknown): string =>
  v === null || v === undefined ? '(없음)' : typeof v === 'string' ? v : JSON.stringify(v)

/**
 * 라이브러리 파일·Excel 가져오기. 파싱은 브라우저에서 먼저 해 형식 오류를 서버에 가기 전에 보이고,
 * 계획은 서버의 dryRun 이 계산한다(guides/shared-resources.md 「파일 내보내기·가져오기」).
 * 체크박스는 적용 요청에만 실린다 — dryRun 은 두 플래그와 무관하게 전체 분류를 돌려준다.
 */
export function LibraryImportDialog({
  target,
  onClose,
  onDone,
}: {
  target: LibraryImportTarget
  onClose: () => void
  onDone: () => void
}) {
  const trpc = useTRPC()
  const importLibrary = useMutation(trpc.resource.library.import.mutationOptions())
  type ImportSummary = Awaited<ReturnType<typeof importLibrary.mutateAsync>>['summary']
  type Preview = { stateHash: string; summary: ImportSummary }
  const [fileText, setFileText] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [preview, setPreview] = useState<Preview | null>(null)
  const [conflict, setConflict] = useState(false)
  const [prune, setPrune] = useState(false)
  const [includeStale, setIncludeStale] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  // 파일을 빠르게 다시 고르거나 「다시 미리보기」를 연타할 때, 먼저 시작했지만 늦게 응답하는 요청이
  // 나중 요청의 상태를 덮지 않도록 호출마다 세대를 매겨 최신이 아닌 응답을 버린다.
  const genRef = useRef(0)
  const [previewing, setPreviewing] = useState(false)

  const targetInput = (): Parameters<typeof importLibrary.mutateAsync>[0]['target'] =>
    target.kind === 'existing'
      ? { libraryId: target.libraryId }
      : {
          create: {
            scope: target.scope,
            ...(target.orgId ? { orgId: target.orgId } : {}),
            name: name.trim() || '가져온 라이브러리',
            description,
          },
        }

  const runPreview = async (t: string, gen: number) => {
    setConflict(false)
    setPreviewing(true)
    try {
      const res = await importLibrary.mutateAsync({ target: targetInput(), text: t, dryRun: true })
      if (genRef.current !== gen) return
      setPreview({ stateHash: res.stateHash, summary: res.summary })
    } catch (err) {
      if (genRef.current !== gen) return
      toast.error(err instanceof Error ? err.message : '미리보기를 만들지 못했습니다')
    } finally {
      if (genRef.current === gen) setPreviewing(false)
    }
  }

  const onFile = async (file: File) => {
    const gen = ++genRef.current
    setFileName(file.name)
    setPreview(null)
    setIssues([])
    setFileText(null)
    try {
      let t: string
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        // 대상 라이브러리의 도메인 이름은 넘기지 않는다 — 그 이름은 변환 결과(문서)를 바꾸지 않고 「기본 도메인을
        // 찾을 수 없다」 경고(r.warnings)에만 쓰이는데, 화면은 그 경고 대신 서버 dryRun 의 경고를 보인다.
        // 용어의 도메인은 문서에 이름으로 실려 서버가 대상 라이브러리에서 푼다.
        const r = libraryDocFromDictSheets(await readDictSheets(file), {
          name: file.name.replace(/\.xlsx$/i, ''),
          targetDomainNames: [],
        })
        if (genRef.current !== gen) return
        if (!r.ok) {
          setIssues(r.issues.slice(0, 20).map(dictIssueText))
          return
        }
        t = stringifyLibraryFile(r.doc)
      } else {
        t = await file.text()
        if (genRef.current !== gen) return
        const parsed = parseLibraryFile(t, 'source')
        if (!parsed.ok) {
          setIssues(formatLibraryFileIssues(parsed.issues))
          return
        }
        if (target.kind === 'create') {
          setName(parsed.doc.library.name)
          setDescription(parsed.doc.library.description)
        }
      }
      setFileText(t)
      await runPreview(t, gen)
    } catch (err) {
      if (genRef.current !== gen) return
      toast.error(err instanceof Error ? err.message : '파일을 읽지 못했습니다')
    }
  }

  const s = preview?.summary
  const removable = s ? s.counts.remove - s.counts.removeBlocked : 0
  const changes = s
    ? s.counts.add + s.counts.update + (includeStale ? s.counts.stale : 0) + (prune ? removable : 0)
    : 0

  const onApply = async () => {
    if (fileText === null || preview === null || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const res = await importLibrary.mutateAsync({
        target: targetInput(),
        text: fileText,
        prune,
        includeStale,
        dryRun: false,
        expectedStateHash: preview.stateHash,
      })
      const c = res.summary.counts
      toast.success(
        `추가 ${formatCount(c.add)} · 갱신 ${formatCount(c.update + (includeStale ? c.stale : 0))} · 삭제 ${formatCount(prune ? c.remove - c.removeBlocked : 0)}`,
      )
      onDone()
    } catch (err) {
      const code = (err as { data?: { code?: string } }).data?.code
      if (code === 'CONFLICT') setConflict(true)
      else toast.error(err instanceof Error ? err.message : '가져오지 못했습니다')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const section = (title: string, status: ImportSummary['entries'][number]['status']) => {
    const rows = (s?.entries ?? []).filter((e) => e.status === status)
    if (rows.length === 0) return null
    return (
      <div className="grid gap-1">
        <p className="font-semibold">
          {title} {formatCount(rows.length)}건
        </p>
        <ul className="grid gap-0.5 text-[length:var(--ui-text-sub)]">
          {rows.slice(0, SHOWN).map((e, i) => (
            <li key={`${e.kind}:${e.name}:${i}`}>
              {RESOURCE_KIND_LABEL[e.kind]} {e.name}
              {e.status === 'stale' && ` (서버 v${e.currentVersion}, 파일 v${e.fileVersion})`}
              {e.status === 'remove' &&
                e.referencedBy > 0 &&
                `: 용어 ${formatCount(e.referencedBy)}건이 사용 중이라 삭제하지 않습니다`}
              {e.changes.map((c) => (
                <span key={c.field} className="ml-2 text-ui-muted">
                  {c.field}: {text(c.from)} → {text(c.to)}
                </span>
              ))}
            </li>
          ))}
          {rows.length > SHOWN && (
            <li className="text-ui-muted">외 {formatCount(rows.length - SHOWN)}건</li>
          )}
        </ul>
      </div>
    )
  }

  return (
    <Dialog
      title={target.kind === 'existing' ? `라이브러리 가져오기: ${target.name}` : '파일에서 만들기'}
      size="xl"
      isOpen
      isDismissable
      onRequestClose={() => !busy}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      footer={({ close }) => (
        <>
          <Button color="neutral" label="취소" disabled={busy} onClick={close} />
          <Button
            label="가져오기"
            loading={busy}
            disabled={previewing || preview === null || changes === 0 || conflict}
            onClick={() => void onApply()}
          />
        </>
      )}
    >
      <div className="grid gap-3">
        {target.kind === 'create' && (
          <>
            <Field label="이름">
              <TextInput value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="설명">
              <TextInput
                value={description}
                disabled={busy}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </>
        )}
        <FileField
          accept={['.yaml', '.yml', '.xlsx']}
          isDisabled={busy}
          fileName={fileName}
          onFile={(file) => void onFile(file)}
        />
        {issues.length > 0 && (
          <Alert color="danger" live="assertive">
            <ul className="grid gap-0.5">
              {issues.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Alert>
        )}
        {s && (
          <>
            {s.warnings.length > 0 && (
              <Alert color="warn">
                {s.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </Alert>
            )}
            {section('추가', 'add')}
            {section('갱신', 'update')}
            {s.counts.unchanged > 0 && <p>변경 없음 {formatCount(s.counts.unchanged)}건</p>}
            {section('오래된 파일', 'stale')}
            {section('파일에 없음', 'remove')}
            {removable > 0 && (
              <Checkbox isSelected={prune} isDisabled={busy} onChange={setPrune}>
                파일에 없는 항목 {formatCount(removable)}건 삭제
                {prune && (
                  <Text size="xs" color="muted" className="block">
                    이미 가져간 프로젝트의 항목은 삭제하지 않습니다
                  </Text>
                )}
              </Checkbox>
            )}
            {s.counts.stale > 0 && (
              <Checkbox isSelected={includeStale} isDisabled={busy} onChange={setIncludeStale}>
                오래된 파일 항목 {formatCount(s.counts.stale)}건 덮어쓰기
                {includeStale && (
                  <Text size="xs" color="muted" className="block">
                    서버의 최신 값을 파일의 이전 값으로 덮어씁니다
                  </Text>
                )}
              </Checkbox>
            )}
            {changes === 0 && (
              <Text as="p" color="muted">
                변경된 항목이 없습니다
              </Text>
            )}
          </>
        )}
        {conflict && (
          <Alert
            color="danger"
            live="assertive"
            action={
              <Button
                size="sm"
                color="neutral"
                label="다시 미리보기"
                disabled={busy || previewing}
                onClick={() => {
                  if (fileText !== null) {
                    const gen = ++genRef.current
                    void runPreview(fileText, gen)
                  }
                }}
              />
            }
          >
            다른 곳에서 라이브러리를 변경했습니다. 다시 미리보기 하세요.
          </Alert>
        )}
      </div>
    </Dialog>
  )
}

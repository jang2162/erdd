import { useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import {
  Alert,
  Button,
  Checkbox,
  CheckboxGroup,
  CodeBlock,
  CopyButton,
  Dialog,
  Field,
  Segment,
  SegmentedControl,
  Text,
} from '@develma/ui'
import { toast } from '@/lib/toast'
import {
  DIALECTS,
  EXCEL_SHEET_KEYS,
  EXCEL_SHEET_NAME,
  buildExcelSheets,
  generateDdl,
  generateDbml,
  ddlWarnings,
  type Dialect,
  type ExcelSheetKey,
  type ExportScope,
} from '@erdd/core'
import { useEditorStore } from './store.js'
import { downloadCanvasImage, type ImageFormat } from './image-export.js'
import { downloadExcelWorkbook } from './excel-file.js'
import { ExportScopeSelect } from './export-scope-select.js'
import { DIALECT_LABEL } from '@/lib/labels'
import { icon } from '@/components/icon'

type Section = 'ddl' | 'dbml' | 'image' | 'excel'

/** 파일명에 못 쓰는 문자를 밑줄로 바꾼다. */
function safeFileNamePart(s: string): string {
  return s.replace(/[\\/:*?"<>|]/g, '_')
}

/**
 * 헤더의 "내보내기": DDL·DBML·이미지·Excel 네 섹션을 토글로 오간다. 모델을 변경하지 않는
 * 읽기 전용 다이얼로그.
 *
 * DDL 과 DBML 은 방언·범위 state 를 **공유한다** — 형식을 바꿔도 고른 방언·범위가 유지되는
 * 것이 자연스럽고, 경고(`ddlWarnings`)도 두 형식이 같은 것을 쓴다(테이블 선정 판정이 같다).
 */
export function ExportDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const model = useEditorStore((s) => s.model)
  const projectName = useEditorStore((s) => s.projectName)
  const namingRules = useEditorStore((s) => s.namingRules)
  const tableOptions = useEditorStore((s) => s.tableOptions)
  const rf = useReactFlow()
  const [section, setSection] = useState<Section>('ddl')
  const [dialect, setDialect] = useState<Dialect>('postgresql')
  const [scope, setScope] = useState<ExportScope>({ kind: 'all' })
  const [imageFormat, setImageFormat] = useState<ImageFormat>('png')
  const [sheets, setSheets] = useState<ExcelSheetKey[]>([...EXCEL_SHEET_KEYS])

  // 열릴 때 범위를 현재 그룹 뷰에 맞춘다. 제어형이 되어 onOpenChange 가 부모 것이므로 "열림"을
  // 여기서 감지한다. activeGroupView 를 구독해 의존성에 넣으면 **열려 있는 동안** 그룹 뷰가
  // 바뀔 때도 범위가 재설정되어 기존 동작과 달라지므로, 그 순간의 값을 store 에서 직접 읽는다.
  useEffect(() => {
    if (!open) return
    const groupId = useEditorStore.getState().activeGroupView
    setScope(groupId ? { kind: 'group', groupId } : { kind: 'all' })
  }, [open])

  const ddl = useMemo(
    () => generateDdl(model, dialect, scope, namingRules, tableOptions),
    [model, dialect, scope, namingRules, tableOptions],
  )
  const dbml = useMemo(
    () =>
      generateDbml(model, dialect, scope, { projectName: projectName ?? undefined }, namingRules),
    [model, dialect, scope, projectName, namingRules],
  )
  const warnings = useMemo(
    () => ddlWarnings(model, dialect, scope, namingRules),
    [model, dialect, scope, namingRules],
  )

  const onDownload = () => {
    const blob = new Blob([ddl], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `erdd_${dialect}.sql`
    a.click()
    URL.revokeObjectURL(url)
  }

  const onDownloadDbml = () => {
    const blob = new Blob([dbml], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `erdd_${dialect}.dbml`
    a.click()
    URL.revokeObjectURL(url)
  }

  const onDownloadImage = async () => {
    try {
      await downloadCanvasImage(rf, { format: imageFormat })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '이미지를 내보내지 못했습니다')
    }
  }

  const onDownloadExcel = async () => {
    try {
      const data = buildExcelSheets(model, { scope, sheets, rules: namingRules })
      const groupName = scope.kind === 'group' ? model.tableGroups[scope.groupId]?.name : undefined
      const suffix = groupName ? `_${safeFileNamePart(groupName)}` : ''
      await downloadExcelWorkbook(data, `erdd_정의서${suffix}.xlsx`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Excel을 내보내지 못했습니다')
    }
  }

  const download = (onClick: () => void, isDisabled = false) => (
    <Button
      label="다운로드"
      startIcon={icon(Download)}
      disabled={isDisabled}
      onClick={() => onClick()}
    />
  )
  /** 글로 나가는 두 형식(DDL·DBML)은 방언·범위·경고를 함께 쓴다. */
  const textExport = (label: 'DDL' | 'DBML', text: string) => (
    <>
      <div className="grid gap-1">
        <Text size="xs" weight="semibold">
          방언
        </Text>
        <SegmentedControl
          size="sm"
          aria-label="방언"
          value={dialect}
          onChange={(value) => setDialect(value as Dialect)}
        >
          {DIALECTS.map((d) => (
            <Segment key={d} value={d}>
              {DIALECT_LABEL[d]}
            </Segment>
          ))}
        </SegmentedControl>
      </div>
      <ExportScopeSelect value={scope} onChange={setScope} />
      <CodeBlock
        role="region"
        tabIndex={0}
        aria-label={`${label} 미리보기`}
        className="max-h-80 overflow-auto"
      >
        {text}
      </CodeBlock>
      {warnings.length > 0 && (
        <Alert color="warn">
          <ul aria-label={`${label} 경고`} className="grid gap-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Alert>
      )}
    </>
  )

  return (
    <Dialog
      title="내보내기"
      size="xl"
      isOpen={open}
      onOpenChange={onOpenChange}
      isDismissable
      footer={
        <>
          {section === 'ddl' && <CopyButton value={ddl} />}
          {section === 'ddl' && download(onDownload)}
          {section === 'dbml' && <CopyButton value={dbml} />}
          {section === 'dbml' && download(onDownloadDbml)}
          {section === 'image' && download(() => void onDownloadImage())}
          {section === 'excel' && download(() => void onDownloadExcel(), sheets.length === 0)}
        </>
      }
    >
      <div className="grid gap-3">
        <SegmentedControl
          aria-label="내보내기 형식"
          value={section}
          onChange={(value) => setSection(value as Section)}
        >
          <Segment value="ddl">DDL</Segment>
          <Segment value="dbml">DBML</Segment>
          <Segment value="image">이미지</Segment>
          <Segment value="excel">Excel</Segment>
        </SegmentedControl>
        {section === 'ddl' && textExport('DDL', ddl)}
        {section === 'dbml' && textExport('DBML', dbml)}
        {section === 'image' && (
          <>
            <div className="grid gap-1">
              <Text size="xs" weight="semibold">
                포맷
              </Text>
              <SegmentedControl
                size="sm"
                aria-label="포맷"
                value={imageFormat}
                onChange={(value) => setImageFormat(value as ImageFormat)}
              >
                <Segment value="png">PNG</Segment>
                <Segment value="svg">SVG</Segment>
              </SegmentedControl>
            </div>
            <Text as="p" color="muted">
              현재 화면(뷰·보기 모드)이 그대로 저장됩니다
            </Text>
          </>
        )}
        {section === 'excel' && (
          <>
            <ExportScopeSelect value={scope} onChange={setScope} />
            <Field label="시트">
              <CheckboxGroup value={sheets} onChange={(next) => setSheets(next as ExcelSheetKey[])}>
                {EXCEL_SHEET_KEYS.map((k) => (
                  <Checkbox key={k} value={k}>
                    {EXCEL_SHEET_NAME[k]}
                  </Checkbox>
                ))}
              </CheckboxGroup>
            </Field>
            <Text as="p" color="muted">
              범위는 테이블 목록·테이블정의서에만 적용됩니다. 사전 3종은 항상 전체를 내보냅니다
            </Text>
          </>
        )}
      </div>
    </Dialog>
  )
}

import { Save } from 'lucide-react'
import {
  Banner,
  Button,
  IconButton,
  Menu,
  MenuItem,
  SystemIcon,
  Text,
  useConfirm,
} from '@develma/ui'
import { useEditorStore } from './store.js'
import { useLocalSave } from './use-local-save.js'
import { icon } from '@/components/icon'

/**
 * 로컬 모드 헤더의 저장 컨트롤. **`isLocal` 일 때만 렌더한다**(`project.tsx`) — 서버 모드에서는
 * 마운트되지 않으므로 `Cmd+S` 리스너도 붙지 않는다(닫아 두는 것이 아니라 렌더하지 않는 것,
 * cli.md 「로컬 라우터는 서버 라우터의 계약을 따른다」 의 같은 규칙).
 *
 * 자리는 `HeaderTools` **앞**이다 — `HeaderTools` 는 다이얼로그를 여는 도구 모음이고 저장은
 * 문서 수준 동작이라 성격이 다르다.
 */
export function LocalSaveControls() {
  const { dirty, saving, save, discard } = useLocalSave()
  const blocked = useEditorStore((s) => s.blocked)
  const confirm = useConfirm()

  const onDiscard = async () => {
    const ok = await confirm({
      tone: 'danger',
      title: '저장하지 않은 변경을 버릴까요?',
      description: '화면의 편집을 버리고 파일에 저장된 내용으로 되돌립니다. 되돌릴 수 없습니다.',
      confirmLabel: '변경 버리기',
    })
    if (ok) void discard()
  }

  return (
    <>
      {dirty && (
        <span role="status" className="flex items-center gap-1">
          <span aria-hidden className="size-1.5 rounded-full bg-ui-warn-text" />
          <Text size="sm" color="muted">
            미저장
          </Text>
        </span>
      )}
      <Button
        color="neutral"
        buttonStyle="plain"
        startIcon={icon(Save)}
        label="저장"
        // 파일이 깨져 편집이 잠긴 동안에는 저장도 막힌다 — 성한 화면으로 깨진 파일을 덮어쓰면
        // 손으로 고치던 내용이 사라진다.
        disabled={!dirty || saving || blocked !== null}
        // 포커스를 가져가지 않는다 — 입력란에 남겨야 저장이 Cmd+S 와 같은 길(blur → 대기 → 포커스 복원)을
        // 탄다. 가져가면 저장 중 disabled 가 그 포커스를 body 로 떨궈, 이어 친 Backspace 가 선택
        // 테이블을 지운다(docs/guides/editor-state.md 「저장은 편집 중인 입력을 먼저 반영한다(로컬 모드)」).
        // ⚠️ `preventFocusOnPress` 로 바꾸지 마라 — 누른 뒤 한 프레임 동안 blur 를 삼켜, 빠른 클릭이면 저장이
        // 일으키는 blur 까지 사라지고 치던 값이 빠진 채 저장된다.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void save()}
      />

      {/*
        「버릴 시도가 diff 를 더럽힌다」를 막으려고 버리는 수단을 둔다 — 없으면 드래프트가
        재시작을 넘어 살아남아 없앨 방법이 아예 없다.
      */}
      <Menu trigger={<IconButton label="저장 옵션" icon={<SystemIcon name="chevronDown" />} />}>
        <MenuItem isDisabled={!dirty} onAction={() => void onDiscard()}>
          변경 버리기
        </MenuItem>
      </Menu>
    </>
  )
}

/**
 * 외부 변경 배너. `blocked` 배너 **아래**에 둔다 — 편집이 잠긴 것이 더 급한 사실이다.
 *
 * ⚠️ **문구가 대가를 말해야 한다**. 「내 편집 유지」를 고르면 기준선이
 * 지금 디스크로 옮겨져, 이어지는 저장이 **화면 그대로** 파일을 만든다 — 밖에서 추가된 파일도
 * 지워진다. 그것을 모르고 고르면 남의 작업을 말없이 잃는다.
 */
export function LocalSaveBanner() {
  const { external, keep, discard } = useLocalSave()
  const confirm = useConfirm()

  if (!external) return null

  const onReload = async () => {
    const ok = await confirm({
      tone: 'danger',
      title: '파일을 다시 읽을까요?',
      description:
        '저장하지 않은 편집을 버리고 파일의 내용으로 화면을 되돌립니다. 되돌릴 수 없습니다.',
      confirmLabel: '파일 다시 읽기',
    })
    if (ok) void discard()
  }

  return (
    <Banner
      color="warn"
      live="assertive"
      className="shrink-0"
      action={
        <>
          <Button size="sm" color="neutral" label="내 편집 유지" onClick={() => void keep()} />
          <Button
            size="sm"
            color="neutral"
            label="파일 다시 읽기"
            onClick={() => void onReload()}
          />
        </>
      }
    >
      파일이 밖에서 바뀌었습니다.{' '}
      <strong>내 편집을 유지하면 저장할 때 화면의 내용이 파일을 덮어씁니다.</strong>
    </Banner>
  )
}

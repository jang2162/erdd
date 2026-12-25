import { Link, useParams } from 'react-router'
import { ReactFlowProvider } from '@xyflow/react'
import { Settings } from 'lucide-react'
import { Banner, Button, Divider, IconButton, UIScope } from '@develma/ui'
import { useModelLoader } from '@/editor/use-model'
import { useRealtime } from '@/editor/use-realtime'
import { useLocalWatch } from '@/editor/use-local-watch'
import { PresenceBar } from '@/editor/presence'
import { useEditorStore } from '@/editor/store'
import { BottomBar } from '@/editor/bottom-bar'
import { Canvas } from '@/editor/canvas'
import { ConnectionBanner } from '@/editor/connection-banner'
import { DragGhost } from '@/editor/drag-ghost'
import { EditPanel } from '@/editor/edit-panel'
import { HeaderTools } from '@/editor/header-tools'
import { LocalSaveBanner, LocalSaveControls } from '@/editor/local-save-controls'
import { TableTree } from '@/editor/table-tree'
import { AppVersion } from '@/components/app-version'
import { BrandWordmark } from '@/components/brand-mark'
import { UserMenu } from '@/components/user-menu'
import { useIsLocal, useMe } from '@/components/require-auth'
import { icon } from '@/components/icon'
import { Loading, LoadError } from '@/components/load-state'

export function ProjectPage() {
  const { projectId = '' } = useParams()
  const me = useMe()
  const isLocal = useIsLocal()
  const load = useModelLoader(projectId)
  const loaded = useEditorStore((s) => s.loaded)
  const blocked = useEditorStore((s) => s.blocked)
  // 로컬은 협업자가 없다 — 빈 projectId 면 useRealtime의 ready 가드(loadedProjectId === projectId)가
  // 절대 참이 되지 않아 소켓을 열지 않는다.
  useRealtime(isLocal ? '' : projectId)
  useLocalWatch(projectId, isLocal)

  // 이미 연 편집기는 다시 읽기가 실패해도 걷지 않는다 — 치던 것과 보내지 못한 편집이 있다. 볼 수 없게 됐을 때만 치운다.
  if (load.lost || (load.isError && !loaded)) {
    return (
      <div className="grid justify-items-start gap-3 p-8">
        <LoadError
          className="w-full"
          message={
            load.lost
              ? '이 프로젝트를 더 이상 볼 수 없습니다. 권한이 변경되었거나 프로젝트가 삭제되었습니다.'
              : load.error?.message
          }
          onRetry={() => void (load.lost ? load.recheck() : load.refetch())}
        />
        {/* 이 화면에는 상단 바가 없다 — 없는 프로젝트의 주소로 들어오면 나갈 길이 이것뿐이다.
            로컬 모드의 홈은 이 프로젝트로 되돌아오므로 두지 않는다. */}
        {!isLocal && <Button color="neutral" href="/" label="홈으로 이동" />}
      </div>
    )
  }

  return (
    <UIScope density="compact" className="flex h-dvh flex-col">
      <ReactFlowProvider>
        {/* 넘치는 줄(헤더, 가운데, 하단 바)은 저마다 그 안에서 옆으로 민다. 문서가 밀리면 안내까지 화면 밖으로 나가고,
            잘라 내면 넘친 도구와 편집 패널에 닿을 길이 없다. */}
        <header className="flex h-12 shrink-0 items-center justify-between overflow-x-auto border-b border-ui-border bg-ui-card px-4">
          <div className="flex items-center gap-2">
            <Link to="/">
              <BrandWordmark />
            </Link>
            <AppVersion />
          </div>
          <div className="flex items-center gap-2">
            {loaded && !isLocal && <PresenceBar selfUserId={me.id} />}
            {/* 저장은 문서 수준 동작이라 도구 모음(HeaderTools) 앞에 둔다. 서버 모드에서는
                렌더 자체를 하지 않으므로 Cmd+S 리스너도 붙지 않는다. */}
            {loaded && isLocal && <LocalSaveControls />}
            {loaded && <HeaderTools projectId={projectId} />}
            {/* 관리 도구와 계정 사이를 가른다. 설정은 아이콘만 보인다. */}
            <Divider orientation="vertical" className="h-5 self-center" />
            <IconButton label="설정" icon={icon(Settings)} href={`/p/${projectId}/settings`} />
            {!isLocal && <UserMenu />}
          </div>
        </header>
        {/* 트리(w-64)와 편집 패널(w-80)만으로 좁은 화면이 다 찬다. 트리는 읽을 수 있으므로 가리지 않고
            알리기만 한다. 헤더가 넘쳐 로고가 밀려나는 폭이라 홈으로 가는 길을 여기에 둔다. */}
        <Banner
          color="info"
          className="shrink-0 md:hidden"
          action={!isLocal && <Button size="sm" color="neutral" href="/" label="홈으로 이동" />}
        >
          에디터는 넓은 화면에서 여세요.
        </Banner>
        {loaded && <ConnectionBanner />}
        {blocked !== null && (
          <Banner color="danger" live="assertive" className="shrink-0">
            파일을 읽지 못해 편집할 수 없습니다. 파일을 고치면 다시 열립니다.{' '}
            {/* 읽기에 실패한 파일은 메시지가 경로를 이미 말한다. 그 밖의 오류는 경로를 붙여야 고칠 파일을 안다. */}
            {!blocked[0]!.message.includes(blocked[0]!.path) && `${blocked[0]!.path}: `}
            {blocked[0]!.message}
          </Banner>
        )}
        {/* 편집이 잠긴 동안에는 손상 배너만 보인다 — 파일이 고쳐지면 다시 나온다. */}
        {isLocal && blocked === null && <LocalSaveBanner />}
        <div className="flex min-h-0 flex-1 overflow-x-auto">
          {loaded ? (
            <>
              <TableTree projectId={projectId} />
              <Canvas projectId={projectId} selfUserId={me.id} />
              <EditPanel projectId={projectId} />
            </>
          ) : (
            <Loading className="flex flex-1 items-center justify-center" />
          )}
        </div>
        {loaded && <BottomBar projectId={projectId} />}
        {/* 드래그 고스트는 셸 루트에 하나만 둔다 — ReactFlow 뷰포트 안에 넣으면 캔버스 변환에 끌려간다. */}
        <DragGhost />
      </ReactFlowProvider>
    </UIScope>
  )
}

import { Link, useParams } from 'react-router'
import { ReactFlowProvider } from '@xyflow/react'
import { Settings } from 'lucide-react'
import { Banner, Divider, IconButton, UIScope } from '@develma/ui'
import { useModelLoader } from '@/editor/use-model'
import { useRealtime } from '@/editor/use-realtime'
import { useLocalWatch } from '@/editor/use-local-watch'
import { PresenceBar } from '@/editor/presence'
import { useEditorStore } from '@/editor/store'
import { BottomBar } from '@/editor/bottom-bar'
import { Canvas } from '@/editor/canvas'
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

  if (load.isError) {
    return (
      <div className="p-8">
        <LoadError message={load.error.message} onRetry={() => void load.refetch()} />
      </div>
    )
  }

  return (
    <UIScope density="compact" className="flex h-dvh flex-col">
      <ReactFlowProvider>
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-ui-border bg-ui-card px-4">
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
        {blocked !== null && (
          <Banner color="danger" live="assertive" className="shrink-0">
            파일을 읽을 수 없어 편집이 잠겼습니다 — {blocked[0]!.path}: {blocked[0]!.message}
          </Banner>
        )}
        {/* 손상 배너 아래다 — 편집이 잠긴 것이 더 급한 사실이다. */}
        {isLocal && <LocalSaveBanner />}
        <div className="flex min-h-0 flex-1">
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

import { writeFileSync } from 'node:fs'
import { renderConfigDocs } from '@sillplate/config'
import { schema } from './config.js'

/** 설정 스키마에서 만드는 문서. 손으로 고치지 않고 `pnpm -C apps/server gen:config` 로 다시 만든다. */
export const CONFIG_DOC = new URL('../../../docs/guides/configuration.md', import.meta.url)

export const renderConfigDoc = (): string =>
  renderConfigDocs(schema, '서버가 읽는 환경 변수') +
  `
이 표는 \`apps/server/src/config.ts\` 에서 만든다. 고칠 것은 그 파일이고, 고친 뒤 \`pnpm -C apps/server gen:config\` 를 돌린다.
시크릿은 이름 뒤에 \`_FILE\` 을 붙여 파일 경로로도 준다. compose 만 읽는 값(\`POSTGRES_PASSWORD\`, \`ERDD_PORT\` 등)은
루트의 \`.env.example\` 에 있다.
`

if (import.meta.main) writeFileSync(CONFIG_DOC, renderConfigDoc())

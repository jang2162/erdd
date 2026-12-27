import { readFileSync } from 'node:fs'
import { checkConfig } from '@sillplate/config'
import { telemetryConfig, type TelemetryValues } from '@sillplate/telemetry/config'
import { startTelemetry } from '@sillplate/telemetry/otel'

// main.ts 가 다른 것보다 먼저 가져온다. 자동 계측은 pg·http·pino 가 로드되기 전에 훅을 걸어야 하므로 여기서 그것들을 가져오지 않는다.
// 값이 틀렸으면 계측 없이 넘어간다 — 오류는 config.ts 의 검사가 다른 것과 함께 알린다.
const result = checkConfig({ core: [telemetryConfig] })
const { OTEL_EXPORTER_OTLP_ENDPOINT: endpoint, OTEL_SERVICE_NAME: name } = (
  result.ok ? result.values : {}
) as Partial<TelemetryValues>
const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string }

export const telemetry = await startTelemetry({
  serviceName: name ?? 'erdd',
  serviceVersion: version,
  ...(endpoint === undefined ? {} : { endpoint }),
})

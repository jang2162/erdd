// 순서가 뜻이 있다 — 계측이 걸린 뒤에 서버와 DB 를 불러온다.
const { telemetry } = await import('./instrument.js')
const { runCli } = await import('./cli.js')
const code = await runCli(process.argv.slice(2), process.env, {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
})
await telemetry.shutdown()
process.exit(code)

export {}

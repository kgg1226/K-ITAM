// Next.js 가 서버를 띄울 때 한 번 부른다. 스케줄러는 여기서 시작한다 —
// app 컨테이너 안에서 돈다(05-operations).

export async function register() {
  // 엣지 런타임에는 cron 도 DB 도 없다.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  // 시연 모드를 Vercel 밖에서 켰으면 서버를 띄우지 않고 이유를 말한다(05-operations "검증 환경 — 예외 시연 계정").
  // 스케줄러보다 먼저 — 멈출 서버에서 작업을 시작하지 않는다.
  const { assertDemoPlace } = await import('@/core/infra/demo')
  assertDemoPlace()
  const { startScheduler } = await import('@/core/app/scheduler/start')
  startScheduler()
}

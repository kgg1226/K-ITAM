// Next.js 가 서버를 띄울 때 한 번 부른다. 스케줄러는 여기서 시작한다 —
// app 컨테이너 안에서 돈다(05-operations).

export async function register() {
  // 엣지 런타임에는 cron 도 DB 도 없다.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  // 시연 모드를 Vercel 밖에서 켰으면 서버를 띄우지 않고 이유를 말한다(05-operations "검증 환경 — 예외 시연 계정").
  // 스케줄러보다 먼저 본다. 여기서 던지기만 하면 Next 는 "Ready" 를 찍고 떠 있으면서 모든 요청에 500 을 낸다(실측) —
  // 그래서 이유를 로그에 남기고 프로세스를 끝낸다. 컨테이너의 헬스체크가 그대로 실패로 읽는다.
  const { DemoModeRefused, assertDemoPlace } = await import('@/core/infra/demo')
  try {
    assertDemoPlace()
  } catch (e) {
    if (!(e instanceof DemoModeRefused)) throw e
    const { log } = await import('@/core/infra/log')
    log.error({}, e.message)
    process.exit(1)
  }
  const { startScheduler } = await import('@/core/app/scheduler/start')
  startScheduler()
}

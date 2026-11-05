// Next.js 가 서버를 띄울 때 한 번 부른다. 스케줄러는 여기서 시작한다 —
// app 컨테이너 안에서 돈다(05-operations).

export async function register() {
  // 엣지 런타임에는 cron 도 DB 도 없다.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { startScheduler } = await import('@/core/app/scheduler/start')
  startScheduler()
}

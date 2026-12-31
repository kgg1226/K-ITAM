// 검증 환경의 시연 모드(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정"). **판정은 이 파일 한 곳**이다 —
// 서버 시작(instrumentation.ts) · 시드(prisma/seed.ts) · 로그인(lib/auth.ts)이 모두 여기를 부른다.
//
// 값(이메일 · 비밀번호)은 Vercel 환경변수로만 들어온다. 이 파일도, 부르는 쪽도 그 값을 로그 · 이력 · 오류 문구에 적지 않는다(절대 규칙 9).

type Env = Readonly<Record<string, string | undefined>>

/** 시연 모드를 Vercel 밖에서 켰거나 값을 잘못 적었다 — 서버 시작 · 시드가 멈춘다. 문구에 값은 넣지 않는다. */
export class DemoModeRefused extends Error {
  constructor(reason: string) {
    super(`시연 모드(DEMO_MODE)를 받아들이지 않습니다 — ${reason}`)
    this.name = 'DemoModeRefused'
  }
}

/** `DEMO_MODE` 를 읽는다 — `1` 은 켜짐, 비었거나 `0` 은 꺼짐, 그 밖은 잘못 적은 값. */
function modeOf(env: Env): 'on' | 'off' | 'invalid' {
  const v = (env.DEMO_MODE ?? '').trim()
  if (v === '' || v === '0') return 'off'
  return v === '1' ? 'on' : 'invalid'
}

/**
 * 시연 모드를 받아들일 수 있는지 본다. **Vercel(`VERCEL=1`)에서만** 켤 수 있다 — EC2 · 로컬 · CI 에서 켜져 있으면 멈춘다.
 * 값을 잘못 적었을 때(`true` 같은 것)도 멈춘다 — 켜진 줄 알고 넘어가거나 꺼진 줄 알고 넘어가는 일이 없게.
 */
export function assertDemoPlace(env: Env = process.env): void {
  const mode = modeOf(env)
  if (mode === 'off') return
  if (mode === 'invalid') throw new DemoModeRefused('DEMO_MODE 는 1(켜짐) 또는 0 · 빈 값(꺼짐)만 받습니다. 값을 수정한 뒤 다시 시작하십시오.')
  if (!onVercel(env)) {
    throw new DemoModeRefused('검증 환경(Vercel, VERCEL=1)에서만 켤 수 있습니다. 이 서버에서 DEMO_MODE 를 삭제하고 다시 시작하십시오.')
  }
}

/** 검증 환경(Vercel)에서 도는가 — Vercel 이 빌드 · 실행에 넣는 `VERCEL=1`. 시드의 검증 환경 전용 단계가 본다(03-decisions 13-79). */
export function onVercel(env: Env = process.env): boolean {
  return (env.VERCEL ?? '').trim() === '1'
}

/** 시연 모드가 켜져 있고 받아들일 수 있는 곳인가. 받아들일 수 없는 곳이면 거짓이다 — 그 경우는 시작에서 이미 멈춘다. */
export function demoOn(env: Env = process.env): boolean {
  return modeOf(env) === 'on' && onVercel(env)
}

/** 시연 계정 — 시연 모드이고 두 값이 모두 있을 때만. 하나라도 비면 `null`(시드는 시연 계정 단계만 건너뛴다). */
export function demoAccount(env: Env = process.env): { email: string; password: string } | null {
  if (!demoOn(env)) return null
  const email = (env.DEMO_ADMIN_EMAIL ?? '').trim().toLowerCase()
  const password = env.DEMO_ADMIN_PASSWORD ?? ''
  if (!email || !password) return null
  return { email, password }
}

/** 로그인 길이 검사를 건너뛸 이메일 — 시연 계정이 있을 때 그 이메일, 아니면 `null`(`core/domain/access/password.ts` `skipsLengthCheck`). */
export function demoEmail(env: Env = process.env): string | null {
  return demoAccount(env)?.email ?? null
}

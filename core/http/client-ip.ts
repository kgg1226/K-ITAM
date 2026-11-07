/**
 * 출처 IP 를 읽는 **유일한** 자리 — 절대 규칙 8.
 *
 * nginx 가 `proxy_set_header X-Real-IP $remote_addr` 로 덮어쓴 값만 읽는다. `X-Forwarded-For` 는
 * 클라이언트가 보낸 값이 그대로 앞에 붙어 오므로 헤더 한 줄로 위조된다.
 *
 * IP 를 스스로 읽는 라이브러리도 이 상수로 묶는다 — Better Auth 는 기본값이 `X-Forwarded-For`
 * 였다(07-pitfalls 53). `tests/arch/ip.test.ts` 가 이 파일 밖에서 두 헤더 이름을 쓰는 것을 막는다.
 */
export const CLIENT_IP_HEADER = 'x-real-ip'

type HeaderBag = { get(name: string): string | null }

export function clientIp(headers: HeaderBag): string | null {
  const v = headers.get(CLIENT_IP_HEADER)?.trim()
  return v ? v : null
}

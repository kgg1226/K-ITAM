import { isDbUp } from '@/core/app/health'

/**
 * 헬스체크(step-9). **공개 경로다** — `proxy.ts` 의 `PUBLIC` 에 있다. 배포 스크립트와
 * 컨테이너 healthcheck 가 로그인 없이 부른다.
 *
 * 본문은 한 마디뿐이다. 버전·커밋·오류 문구는 내보내지 않는다.
 */
export const dynamic = 'force-dynamic'

const TEXT = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }

export async function GET() {
  return (await isDbUp())
    ? new Response('ok', { status: 200, headers: TEXT })
    : new Response('down', { status: 503, headers: TEXT })
}

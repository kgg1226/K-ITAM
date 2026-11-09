// 헬스체크 — 배포가 새 컨테이너를 받아들일지 정하는 근거(step-9 "GitHub Actions").
//
// **무엇이 살아 있는지만 본다.** 버전·커밋·오류 문구를 돌려주지 않는다 — 공개 경로라
// 로그인 없이 누구나 부를 수 있다. 화면과 api 는 Prisma 를 직접 부르지 않으므로
// (절대 규칙 1) 확인은 여기서 한다.

import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'

/** DB 가 질의를 받는가. 실패 원인은 로그에만 남기고 부른 쪽에는 참·거짓만 준다. */
export async function isDbUp(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`
    return true
  } catch (e) {
    log.warn({ ...errFields(e) }, '헬스체크 — DB 에 닿지 못함')
    return false
  }
}

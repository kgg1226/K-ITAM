import type { ImportKindProps } from '@/core/slots'
import { AccessImportFlow } from './access-import-flow'
import { AccessCredit } from './access-rows'
import { findLastAccessSource } from '../service'

/**
 * 가져오기 종류 "원격 접속 기록"(03-flows 30 "가져오기" · flows/integrity 14-0, 리뷰 R-235 · R-322). 첫 단계에 출처 칸(VPN · 보안 접속 서비스).
 * 권한(로그인 이력 조회)과 접속 위치 기록 켜짐은 등록의 `can` · `enabled` 가 보고, api 가 다시 본다. 미리보기는 이 화면 안에서만 살고
 * 파일을 남기지 않는다. DB-IP 출처 줄은 라이선스 조건이라 둔다(screens/ip-guard).
 */
export default async function AccessImportKind({ ctx, locale }: ImportKindProps) {
  return (
    <div className="people-import access-import">
      <AccessImportFlow locale={locale} lastSource={await findLastAccessSource(ctx)} />
      <AccessCredit />
    </div>
  )
}

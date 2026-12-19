import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { cloudCheckHref } from '@/core/ui/links'
import { canSeeCloudCheck, canSeeCloudIntegration, cloudIntegration, countCloudTodo } from '@/core/app/cloud/read'
import { cloudText as t } from '@/core/locales/ko'

/**
 * 오늘 할 일 "클라우드 목록 확인 n건"(03-decisions 13-280 ④ · 리뷰 R-233) — 원장에 짝이 없는 자원(새로 생김, 아직 등록 안 함) + 목록에 없음
 * 자산. 무채색 원 · 숫자만 주황, 0 이면 그리지 않는다. 누르면 결과 화면. 대조 실패가 2일 넘게 이어지면 최고 관리자에게 무채색 원 하나 —
 * 누르면 일반 설정 › 외부 연동 줄(PC 보안 상태와 같은 꼴).
 */
export default async function TodayCloud({ ctx, locale }: PanelProps) {
  const see = canSeeCloudCheck(ctx)
  const integ = canSeeCloudIntegration(ctx) ? await cloudIntegration() : null
  if (!see && !integ) return null
  const n = see ? await countCloudTodo() : 0
  return (
    <>
      {n > 0 && <TodayCard tone={null} numWarn label={t.todayLabel} count={n} sub={t.todaySub} href={cloudCheckHref(locale)} />}
      {integ?.state === 'FAILING' && integ.warn && (
        <TodayCard tone={null} label={t.failTodayLabel} count={integ.days} sub={t.failTodaySub(integ.days)} href={`/${locale}/settings#integrations`} />
      )}
    </>
  )
}

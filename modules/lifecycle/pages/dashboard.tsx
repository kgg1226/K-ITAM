import { requireCtx } from '@/core/auth/require-ctx'
import { shouldSuggestIpGuard } from '@/core/app/access/notice'
import { IP_GUIDE, dismissedGuidesOf } from '@/core/app/settings/prefs'
import { START_ORDER_GUIDE } from '@/core/domain/start-order'
import { startOrderOf, tabsOf } from '@/core/slots'
import { IpNotice } from '@/core/ui/ip-notice'
import { PageHead } from '@/core/ui/page-head'
import { Panels } from '@/core/ui/panels'
import { TodayBoard } from '@/core/ui/today-board'
import { StartOrder } from './start-order'
import { ko } from '../locales/ko'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.dashTitle }

/**
 * 대시보드(screens.md "대시보드", 인포그래픽형 시안 13-226). 오늘 할 일 · 인포그래픽 카드(하드웨어 자산 · 월간 비용 · 시트 사용 · 내년 예상 비용 ·
 * 갱신 일정) · 곧 만료 · 최근 변경은 그 일을 가진 모듈의 조각이다(04-architecture, 단계 U-7 · U-7b) — 이 화면은 자리만 둔다.
 * 예전 맨 아래 "자산 상태" 막대는 하드웨어 자산 카드의 상태별 도넛으로 옮겼다(lifecycle `card-hardware`). 등록이 없으면 그 자리를 그리지 않는다.
 * IP 제한 안내 띠 아래에 시작 순서(13-396 · R-342) — 보이는 동안 각 카드 · 오늘 할 일은 빈 상태일 때 그리지 않는다(`starting` 만 넘기고 판정은 카드가 한다).
 * 머리 설명 문장은 두지 않는다(03-decisions 13-247, R-182). 머리 아래에 IP 제한 안내 띠(단계 U-12b) — 다른 화면에는 없다. 머리에 주 버튼은 없다 — 자산 등록은 자산 화면에서 한다(03-decisions 13-58, 리뷰 R-41).
 */
export default async function DashboardPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  // IP 제한 안내 띠는 대시보드에만(2026-11-25, 03-decisions ⑩ S-14). 설정 화면이 메뉴에 있을 때만 — 모듈을 지우면 띠도 사라진다.
  const ipHref = tabsOf(ctx, '/settings/ip').find((n) => n.href === '/settings/ip')?.href
  const [suggestIp, dismissed] = await Promise.all([ipHref ? shouldSuggestIpGuard(ctx) : false, dismissedGuidesOf(ctx)])
  // 시작 순서(flows/core-common 49) — 숨긴 사람 · 여섯 단계 권한이 없는 사람에게는 판정을 읽지 않는다
  const start = await startOrderOf(ctx, dismissed.includes(START_ORDER_GUIDE))
  const starting = start !== null

  return (
    <section className="dash">
      <PageHead title={ko.dashTitle} />

      {suggestIp && ipHref && <IpNotice href={`/${locale}${ipHref}`} guideKey={IP_GUIDE} />}

      {start && <StartOrder view={start} locale={locale} />}

      {/* 오늘 할 일 — 조치 필요 · 확인 필요 구역 둘과 외부 연동 오류 한 줄(13-376 · R-308). 항목은 각 모듈의 등록 */}
      <TodayBoard ctx={ctx} locale={locale} starting={starting} />

      {/* 인포그래픽 카드(13-226) — 예전 카드 줄 넷(13-102)을 대신한다. 볼 수 없는 카드는 조각이 그리지 않고, 남은 카드가 빈 칸 없이 줄을 채운다 */}
      <div className="dash__figures">
        <Panels ctx={ctx} place="dashboard.cards" locale={locale} starting={starting} />
      </div>

      <div className="dash__soon">
        <Panels ctx={ctx} place="dashboard.soon" locale={locale} starting={starting} />
      </div>

      <div className="dash__main">
        <Panels ctx={ctx} place="dashboard.main" locale={locale} />
      </div>

    </section>
  )
}

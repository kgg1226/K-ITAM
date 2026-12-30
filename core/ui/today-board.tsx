import Link from 'next/link'
import type { Ctx } from '@/core/domain/auth/ctx'
import { reasonsSub, todayWorthShowing, todayZones, zoneFold, type TodayLoaded } from '@/core/domain/today'
import { errFields, log } from '@/core/infra/log'
import { common } from '@/core/locales/ko'
import { todayOf } from '@/core/slots'
import { TodayZoneRow } from '@/core/ui/today-zone'

const t = common.today

/**
 * 대시보드 "오늘 할 일" 카드(screens.md "대시보드", 03-decisions 13-376 · 리뷰 R-308, 기준 그림 `mockup/today-tasks-1226/zones.png`).
 * 카드 하나 안에 위 구역 "조치 필요", 아래 구역 "확인 필요", 맨 아래 외부 연동 오류 한 줄. 항목은 각 모듈이 `Slot.today` 로 등록하고
 * 이 카드는 구역 이름 셋만 안다. 등록 하나를 불러오지 못하면 그 자리에 "불러오지 못했습니다." 한 칸 — 나머지는 그대로 보인다.
 * 보일 것이 없으면 카드를 그리지 않는다. 시작 순서가 보이는 동안(`starting`)은 건수가 있는 항목이나 오류 줄이 있을 때만 그린다(리뷰 R-342).
 */
export async function TodayBoard({ ctx, locale, starting = false }: { ctx: Ctx; locale: string; starting?: boolean }) {
  const entries = todayOf(ctx)
  const loaded = await Promise.all(
    entries.map(async (e): Promise<TodayLoaded> => {
      try {
        const { default: load } = await e.load()
        return { zone: e.zone, order: e.order, ok: true, items: await load({ ctx, locale }) }
      } catch (err) {
        log.warn({ zone: e.zone, order: e.order, ...errFields(err) }, '오늘 할 일 항목을 불러오지 못했다')
        return { zone: e.zone, order: e.order, ok: false }
      }
    }),
  )
  const view = todayZones(loaded)
  if (view.zones.length === 0 && view.errors.length === 0) return null
  if (starting && !todayWorthShowing(view)) return null
  return (
    <div className="today">
      {view.zones.map((z) => {
        const { more, zeroOnly } = zoneFold(z.cells)
        return (
          <TodayZoneRow key={z.zone} zone={z.zone} name={t.zone[z.zone]} cells={z.cells} failText={common.panelFailed}
            moreText={more === 0 ? null : zeroOnly ? t.foldZero(more) : t.fold(more)} />
        )
      })}
      {view.errors.length > 0 && (
        // 외부 연동 오류는 항목이 아니라 주황 글자 한 줄(13-376 ⑤) — 누르면 관리자 설정 › 외부 연동 탭
        <Link className="today__errors" href={`/${locale}/settings/admin/integrations`}>
          {t.errors(view.errors.length, reasonsSub(view.errors, t.more) ?? '')} →
        </Link>
      )}
    </div>
  )
}

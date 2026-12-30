import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { assetListHref } from '@/core/ui/links'
import { getDashboard, getHardwareCount } from '../service'
import type { OpStatus } from '../dto'
import { ko } from '../locales/ko'

/** 도넛에 그리는 보유 상태 — 가운데 숫자(보유 대수, 폐기 제외)와 합이 같다. 폐기는 범례 아래 한 줄로 따로 */
const HELD: OpStatus[] = ['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED', 'REPAIR']
// 상태별 도넛은 범주형 차트라 범주색 토큰을 쓴다(design-system "차트", U-15 — 청록 명도 단계로는 구분되지 않고, 의미색 amber 는 "주의" 로
// 읽힌다). 사용 중 c1 · 수리 중 c2 · 초기화 필요 c3 · 재고 cg(디자인 회신 2026/12/10, dataviz 검사기 결과에 따름). 폐기는 도넛 밖 범례 줄
const TONE: Record<OpStatus, string> = {
  IN_USE: 'var(--c1)', IN_STOCK: 'var(--cg)', WIPE_REQUIRED: 'var(--c3)', REPAIR: 'var(--c2)', DISPOSED: 'var(--bd2)',
}

/**
 * 대시보드 "하드웨어 자산" 카드 — 인포그래픽형(03-decisions 13-226, 기준 그림 `mockup/dashboard-info-1210/`). 예전 카드 줄의 "하드웨어 자산 n대"
 * (13-102)와 맨 아래 "자산 상태" 막대를 한 카드로 옮겼다 — 값은 그대로이고 형태만 바뀐다. 상태별 도넛(가운데 보유 대수), 범례마다 대수 · 비율과
 * 상태로 거른 자산 목록 링크, 범례 아래 구분선 한 줄에 대분류별 대수 상위 3 + 기타(디자인 회신 2026/12/10).
 * 도넛은 그림이라 같은 값을 `aria-label` 로 준다. 자산이 없으면 빈 도넛을 그리지 않고 안내 한 줄(시안 InfographicEmpty).
 */
export default async function CardHardware({ ctx, locale, starting }: PanelProps) {
  const [d, h] = await Promise.all([getDashboard(ctx), getHardwareCount(ctx)])
  const list = assetListHref(locale)
  const countOf = (s: OpStatus) => d.byStatus.find((x) => x.status === s)?.count ?? 0
  const held = HELD.reduce((sum, s) => sum + countOf(s), 0)
  const disposed = countOf('DISPOSED')
  // 시작 순서가 보이는 동안 빈 카드는 그리지 않는다(리뷰 R-342) — 도넛 대신 빈 상태 글이 보일 때
  if (starting && held === 0) return null
  const pct = (n: number) => (held > 0 ? Math.round((n / held) * 100) : 0)
  // conic-gradient 의 조각 — 0 인 상태는 건너뛴다. 조각이 둘 이상이면 조각 끝마다 카드 바탕색 틈(0.5%, 바깥 둘레 약 2px)을 둔다
  // (dataviz 안내 "2px surface gap between fills" — 이웃 조각이 색만으로 붙어 보이지 않게)
  const shown = HELD.filter((s) => countOf(s) > 0)
  const gap = shown.length > 1 ? 0.5 : 0
  let at = 0
  const stops = shown.map((s) => {
    const from = at
    at += (countOf(s) / held) * 100
    return gap > 0 ? `${TONE[s]} ${from}% ${at - gap}%, var(--bg) ${at - gap}% ${at}%` : `${TONE[s]} ${from}% ${at}%`
  })
  const groups = [...h.top.map((g) => `${g.name} ${g.count}`), ...(h.rest > 0 ? [ko.cardHardwareRest(h.rest)] : [])]

  return (
    <section className="info-card info-card--hardware" aria-labelledby="info-hardware">
      <header className="info-card__head">
        <h2 id="info-hardware" className="info-card__title">{ko.cardHardware}</h2>
        <p className="info-card__note">{ko.cardHardwareByStatus}</p>
      </header>
      {held === 0 ? (
        <p className="info-card__empty">{d.total === 0 ? ko.dashEmpty : ko.cardHardwareNone}</p>
      ) : (
        <div className="hw-donut">
          {/* 5대 미만이면 도넛 대신 숫자만(시안 InfographicEmpty) — 조각 하나뿐인 고리는 읽을 것이 없다 */}
          {held < 5 ? (
            <Link href={list} className="hw-donut__solo" aria-label={`${ko.cardHardware} ${ko.cardHardwareValue(held)}`}>
              <b className="hw-donut__num">{held}</b> <small className="hw-donut__unit">{ko.cardHardwareUnit}</small>
            </Link>
          ) : (
          <Link
            href={list}
            className="hw-donut__ring"
            style={{ background: `conic-gradient(${stops.join(', ')})` }}
            aria-label={`${ko.cardHardware} ${ko.cardHardwareValue(held)} — ${HELD.map((s) => `${ko.opStatus[s]} ${countOf(s)}`).join(', ')}`}
          >
            <span className="hw-donut__hole" aria-hidden>
              <b className="hw-donut__num">{held}</b>
              <small className="hw-donut__unit">{ko.cardHardwareUnit}</small>
            </span>
          </Link>
          )}
          <ul className="hw-donut__legend">
            {HELD.map((s) => (
              <li key={s}>
                <i className="hw-donut__dot" style={{ background: TONE[s] }} aria-hidden />
                <Link href={`${list}?status=${s}`}>{ko.opStatus[s]}</Link>
                <b className="tnum">{ko.cardHardwareValue(countOf(s))}</b>
                <span className="hw-donut__pct tnum">{pct(countOf(s))}%</span>
              </li>
            ))}
            {disposed > 0 && (
              <li className="hw-donut__disposed">
                <i className="hw-donut__dot" style={{ background: TONE.DISPOSED }} aria-hidden />
                <Link href={`${list}?status=DISPOSED`}>{ko.opStatus.DISPOSED}</Link>
                <b className="tnum">{ko.cardHardwareValue(disposed)}</b>
                <span className="hw-donut__pct" />
              </li>
            )}
          </ul>
        </div>
      )}
      {groups.length > 0 && <p className="info-card__foot">{ko.cardHardwareGroups(groups.join(' · '))}</p>}
    </section>
  )
}

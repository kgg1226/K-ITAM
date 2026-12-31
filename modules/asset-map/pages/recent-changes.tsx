import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { PersonSub } from '@/core/ui/person-sub'
import { listRecentChanges } from '../service'
import type { RecentChangeDto } from '../dto'
import { ko } from '../locales/ko'

/** 꼬리표 색 — 할당은 초록, 반납 · 해제는 회색, 분실 신고는 빨강(screens.md "대시보드") */
const TAG: Record<RecentChangeDto['kind'], string> = {
  ASSIGN: 'tag tag--ok', SEAT_ASSIGN: 'tag tag--ok', RETURN: 'tag', SEAT_RELEASE: 'tag', LOST_REPORT: 'tag tag--warn',
}

/** 대상 뒤에 붙는 사용자 — 할당은 "→ 이름", 그 밖은 "· 이름". 묶은 할당은 "· N명" */
function who(r: RecentChangeDto): string | null {
  if (r.count > 1) return ` · ${ko.recentPeople(r.count)}`
  if (!r.user) return null
  return r.kind === 'ASSIGN' || r.kind === 'SEAT_ASSIGN' ? ` → ${r.user}` : ` · ${r.user}`
}

/**
 * 대시보드 — 최근 변경(screens.md "대시보드", 단계 U-7b). 자산 할당 · 반납 · 분실 신고와 소프트웨어 할당 · 해제 최근 5건,
 * 꼬리표 · 대상 · 사용자 · 상대 시각. 같은 수행자가 같은 소프트웨어를 1분 안에 여러 명에게 할당했으면 "· N명" 한 줄이다.
 * 사용자 이름은 이력을 가진 모듈이 정보 공개 범위로 거른 값이다.
 */
export default async function RecentChanges({ ctx, locale, starting }: PanelProps) {
  const rows = await listRecentChanges(ctx)
  // 시작 순서가 보이는 동안 빈 카드는 그리지 않는다(리뷰 R-342)
  if (starting && rows.length === 0) return null
  return (
    <section className="soon-card" aria-labelledby="recent-changes-title">
      <h2 id="recent-changes-title">{ko.recentTitle}</h2>
      {rows.length === 0 ? (
        <p className="soon-card__empty">{ko.recentEmpty}</p>
      ) : (
        <ul className="recent-list">
          {rows.map((r) => (
            <li key={r.id}>
              {r.incident
                ? <span className={TAG[r.kind]} title={r.incident}>{ko.recentIncident}</span>
                : <span className={TAG[r.kind]}>{ko.recentKind[r.kind]}</span>}
              <span className="recent-list__what">
                {r.href ? <Link href={`/${locale}${r.href}`}>{r.target}</Link> : r.target}
                {who(r)}
                {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이름이 하나인 줄에만 서버가 실었다 */}
                {r.userSub && <PersonSub {...r.userSub} locale={locale} />}
              </span>
              <span className="recent-list__when">{showDate(r.when)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

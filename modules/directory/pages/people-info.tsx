import Link from 'next/link'
import { peopleHref } from '@/core/ui/links'
import type { PersonStatus } from '../dto'
import type { PeopleFigures } from '../rules'
import { ko } from '../locales/ko'

/** 재직 상태 색 — 범주색(값의 구분이지 상태 의미색이 아니다, 시안 README 공통 6). 대시보드 도넛처럼 c1 · c2 · cg */
const STATUS_TONE: Record<PersonStatus, string> = { ACTIVE: 'var(--c1)', ON_LEAVE: 'var(--c2)', LEFT: 'var(--cg)' }
const ORDER: PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']
/** 직무 막대 범주색 — 사람 수 순 앞 여섯(design-system "차트"), 그 외 · 직무 없음은 회색 */
const JOB_TONE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)']

/**
 * 임직원 목록 위 세 카드 — 인포그래픽형(03-decisions 13-234 · 리뷰 R-158, 기준 그림 `mockup/pages-info-1212/PeopleInfo.png`).
 * 재직 상태(사람 점 · 20명 넘으면 비율 막대) · 재직자 직무 막대 · 조직별 재직자 칩. 값은 필터와 무관하게 전체 임직원으로 센다.
 * 직무가 숨김이면 직무 카드를, 보유 자산이 숨김이면 아래 줄을 뺀다(07-permissions, 시안 README 공통 3 과 같은 처리).
 * 그림마다 같은 값을 `aria-label` 로 준다. 값이 없으면 빈 그림 대신 "아직 기록이 없습니다"(공통 2).
 */
export function PeopleInfoCards({ locale, f, orgNow }: { locale: string; f: PeopleFigures; orgNow?: string }) {
  return (
    <div className="people__figures" role="group" aria-label={ko.infoFigures}>
      <StatusCard f={f} />
      {f.jobs && <JobCard jobs={f.jobs} active={f.counts.ACTIVE} />}
      <OrgCard locale={locale} f={f} orgNow={orgNow} />
    </div>
  )
}

function StatusCard({ f }: { f: PeopleFigures }) {
  const parts = ORDER.map((s) => `${ko.personStatus[s]} ${f.counts[s]}`).join(', ')
  return (
    <section className="info-card people__card" aria-labelledby="people-info-status">
      <header className="info-card__head">
        <h2 id="people-info-status" className="info-card__title">{ko.peopleInfoStatus}</h2>
        {f.total > 0 && <p className="info-card__note">{ko.infoTotal(f.total)}</p>}
      </header>
      {f.total === 0 ? (
        <p className="info-card__empty info-card__empty--chart info-card__empty--short">{ko.peopleInfoEmpty}</p>
      ) : (
        <>
          <p className="people-fig__big">
            <b className="info-card__big">{f.counts.ACTIVE}</b> <span>{ko.infoActiveUnit}</span>
          </p>
          {f.dots ? (
            <ul className="people-fig__dots" role="img" aria-label={ko.peopleInfoStatusLabel(parts)}>
              {f.dots.map((s, i) => (
                <li key={i} className="people-fig__dot" style={{ background: STATUS_TONE[s] }} />
              ))}
            </ul>
          ) : (
            // 20명이 넘으면 점 대신 비율 막대 한 줄(시안 README 임직원). 조각 사이 2px 틈(dataviz)
            <div className="people-fig__ratio" role="img" aria-label={ko.peopleInfoStatusLabel(parts)}>
              {ORDER.filter((s) => f.counts[s] > 0).map((s) => (
                <span key={s} style={{ flexGrow: f.counts[s], background: STATUS_TONE[s] }} />
              ))}
            </div>
          )}
          <ul className="people-fig__legend">
            {ORDER.map((s) => (
              <li key={s}>
                <i style={{ background: STATUS_TONE[s] }} aria-hidden />
                {ko.personStatus[s]} <b>{ko.infoPeople(f.counts[s])}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function JobCard({ jobs, active }: { jobs: NonNullable<PeopleFigures['jobs']>; active: number }) {
  const max = Math.max(1, ...jobs.map((j) => j.n))
  const name = (j: (typeof jobs)[number]) =>
    j.kind === 'job' ? (j.name ?? '') : j.kind === 'other' ? ko.infoJobOther(j.folded ?? 0) : ko.personNoJob
  let rank = 0
  return (
    <section className="info-card people__card" aria-labelledby="people-info-job">
      <header className="info-card__head">
        <h2 id="people-info-job" className="info-card__title">{ko.infoJob}</h2>
        {active > 0 && <p className="info-card__note">{ko.infoJobNote(active)}</p>}
      </header>
      {active === 0 ? (
        <p className="info-card__empty info-card__empty--chart info-card__empty--short">{ko.peopleInfoEmpty}</p>
      ) : (
        <ul className="people-fig__jobs" role="img" aria-label={ko.infoJobLabel(jobs.map((j) => `${name(j)} ${ko.infoPeople(j.n)}`).join(', '))}>
          {jobs.map((j) => {
            const tone = j.kind === 'job' ? JOB_TONE[rank++] : 'var(--cg)'
            return (
              <li key={j.id ?? j.kind}>
                <span className="people-fig__job" title={name(j)}>{name(j)}</span>
                <span className="people-fig__track"><i style={{ width: `${(j.n / max) * 100}%`, background: tone }} /></span>
                <b>{ko.infoPeople(j.n)}</b>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function OrgCard({ locale, f, orgNow }: { locale: string; f: PeopleFigures; orgNow?: string }) {
  return (
    <section className="info-card people__card" aria-labelledby="people-info-org">
      <header className="info-card__head">
        <h2 id="people-info-org" className="info-card__title">{ko.infoOrg}</h2>
        {f.orgs.some((o) => o.id) && <p className="info-card__note">{ko.infoOrgNote}</p>}
      </header>
      {f.orgs.length === 0 ? (
        <p className="info-card__empty info-card__empty--chart info-card__empty--short">{ko.peopleInfoEmpty}</p>
      ) : (
        <ul className="people-fig__orgs">
          {f.orgs.map((o) => {
            const label = o.folded ? ko.infoOrgOther(o.folded) : (o.name ?? ko.personNoOrg)
            const body = <><span className="people-fig__org" title={label}>{label}</span>{o.n !== null && <> <b>{o.n}</b></>}</>
            return (
              <li key={o.id ?? (o.folded ? 'other' : 'none')}>
                {/* 조직 칩은 그 조직(하위 조직 포함)의 퇴사 제외 인원으로 목록을 거른다 — 칩 숫자와 같은 기준(13-235). 조직 없음 · 그 외는 링크 없음 */}
                {o.id ? (
                  <Link className="people-fig__chip" href={peopleHref(locale, { orgId: o.id, status: 'CURRENT' })}
                    aria-current={orgNow === o.id ? 'true' : undefined}>{body}</Link>
                ) : (
                  <span className="people-fig__chip people-fig__chip--plain">{body}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {f.assets && f.counts.ACTIVE > 0 && (
        <p className="info-card__foot people-fig__foot">
          {ko.infoHeld} <b>{ko.infoHeldValue(f.assets.held)}</b> · {ko.infoNoAsset}{' '}
          {/* 자산 없는 재직자는 지정 필요(주황 글자, 시안 README 공통 6) — 0 이면 무채색 */}
          <b className={f.assets.none > 0 ? 'is-warn' : undefined}>{ko.infoPeople(f.assets.none)}</b>
        </p>
      )}
    </section>
  )
}

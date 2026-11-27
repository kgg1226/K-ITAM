import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { getPersonLicenses } from '../service'
import type { GrantBasis, PersonLicensesDto } from '../dto'
import { ko } from '../locales/ko'
import { AssignToPersonBlock } from './assign-to-person'
import { ReleaseButton } from './release-button'

/** 부여 근거 꼬리표 — 직무 기본은 직무 이름(보이지 않으면 "직무 기본"), 전사 공통, 개별 부여(05-questions U8-1 (가)) */
function basisLabel(b: GrantBasis, job: PersonLicensesDto['job']): string {
  if (b === 'JOB') return job?.name ?? ko.basisJob
  return b === 'COMPANY' ? ko.basisCompany : ko.basisIndividual
}

/**
 * 임직원 상세 — 계정 · 라이선스(screens.md "임직원 상세", 시안 `EmployeeDetail.png`, 단계 U-8). 가진 계정과 부여 근거(계산), 직무 기본
 * 대기 요청, 부여 묶음(그 직무의 기본이 미리 골라져 있다). 라이선스 사용자가 보이지 않는 사람에게는 조각째 없다(05-questions U8-4 (가)).
 * 쓰기는 이 조각이 `account` 의 api 로 보낸다(04-architecture).
 */
export default async function PersonLicenses({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const d = await getPersonLicenses(ctx, subjectId)
  if (d === null) return null
  const jobLink = d.job ? `/${locale}/settings/job-roles?role=${d.job.id}#job-defaults` : null

  return (
    <div className="person-licenses">
      <section className="person-card" aria-labelledby="person-licenses-title">
        <h2 id="person-licenses-title">
          {ko.personLicensesTitle} <span className="person-card__count">{ko.personLicensesCount(d.rows.length)}</span>
        </h2>
        {d.rows.length === 0 ? (
          <p className="person-card__empty">{ko.personLicensesEmpty}</p>
        ) : (
          <div className="person-card__scroll">
            <table className="person-card__table">
              <thead>
                <tr>
                  <th scope="col">{ko.personColSoftware}</th><th scope="col">{ko.colPlan}</th>
                  <th scope="col">{ko.personColAssigned}</th><th scope="col">{ko.personColBasis}</th>
                  <th scope="col" aria-label={ko.release} />
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/${locale}/software/${r.softwareId}`}>{r.softwareName}</Link></td>
                    <td>{'planName' in r ? r.planName ?? '—' : '—'}</td>
                    <td className="person-card__mono">{showDate(r.assignedOn)}</td>
                    <td><span className={r.basis === 'INDIVIDUAL' ? 'tag' : 'tag tag--pending'}>{basisLabel(r.basis, d.job)}</span></td>
                    <td>{r.canRelease && <ReleaseButton id={r.id} version={r.version} label={`${r.softwareName} ${ko.release}`} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d.waiting.length > 0 && (
          <ul className="person-card__waiting" aria-label={ko.personWaiting}>
            {d.waiting.map((w) => (
              <li key={w.id}>
                <span className="tag tag--pending">{ko.personWaiting}</span> {w.softwareName}{'planName' in w && w.planName ? ` · ${w.planName}` : ''}
              </li>
            ))}
          </ul>
        )}
        <p className="person-card__note">{ko.personLicensesNote}</p>
      </section>

      {d.grant && (
        <section className="person-card person-card--grant" aria-labelledby="person-grant-title">
          <h2 id="person-grant-title">{ko.grantTitle} <span className="person-card__count">{ko.grantSub}</span></h2>
          <p className="person-grant__box">
            {!d.job ? ko.grantNoJob : d.jobHasDefaults ? ko.grantDefaults(d.job.name ?? ko.basisJob) : ko.grantNoDefaults(d.job.name ?? ko.basisJob)}
            {d.canEditDefaults && jobLink && (
              <Link className="person-grant__link" href={jobLink}>{d.jobHasDefaults ? ko.jobDefaultsEdit : ko.jobDefaultsCreate}</Link>
            )}
          </p>
          <AssignToPersonBlock
            person={{ id: d.personId, name: d.personName }}
            software={d.grant.software}
            hasAccountIn={d.grant.hasAccountIn}
            defaults={d.grant.defaults}
            embedded
          />
        </section>
      )}
    </div>
  )
}

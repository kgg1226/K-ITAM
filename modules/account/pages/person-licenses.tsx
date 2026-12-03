import Link from 'next/link'
import { canReadJobGrade } from '@/core/domain/auth/policy'
import type { PanelProps } from '@/core/slots'
import { getPersonLicenses } from '../service'
import type { GrantBasis, PersonLicensesDto } from '../dto'
import { ko } from '../locales/ko'
import { AssignToPersonBlock } from './assign-to-person'
import { PersonAccountRows } from './person-account-rows'
import { jobRoleHref, softwareHref } from '@/core/ui/links'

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
  const jobLink = d.job ? jobRoleHref(locale, d.job.id, 'job-defaults') : null
  const canReadJob = canReadJobGrade(ctx)

  return (
    <div className="person-licenses">
      <section className="person-card" aria-labelledby="person-licenses-title">
        <h2 id="person-licenses-title">
          {ko.personLicensesTitle} <span className="person-card__count">{ko.personLicensesCount(d.rows.length)}</span>
        </h2>
        {d.rows.length === 0 ? (
          <p className="person-card__empty">{ko.personLicensesEmpty}</p>
        ) : (
          // 체크칸 · 일괄 해제 · 플랜 링크는 화면 쪽 조각(03-decisions 13-23 (나))
          <PersonAccountRows
            locale={locale}
            rows={d.rows.map((r) => ({
              ...r, basisLabel: basisLabel(r.basis, d.job),
              // 부여 근거 직무 → 직무 화면(step-U 연결 이동 표) — 직무 이름이 보이고 직무 화면이 열릴 때만(`job_grade` 조회, 13-171 ①)
              basisHref: r.basis === 'JOB' && d.job?.name && canReadJob ? jobRoleHref(locale, d.job.id) : null,
            }))}
          />
        )}
        {d.waiting.length > 0 && (
          <ul className="person-card__waiting" aria-label={ko.personWaiting}>
            {d.waiting.map((w) => (
              <li key={w.id}>
                <span className="tag tag--pending">{ko.personWaiting}</span> <Link href={softwareHref(locale, w.softwareId)}>{w.softwareName}</Link>{'planName' in w && w.planName ? ` · ${w.planName}` : ''}
              </li>
            ))}
          </ul>
        )}
        <p className="person-card__note">{ko.personLicensesNote}{d.rows.length > 0 && <> {ko.personPlanNote}</>}</p>

        {/*
          라이선스 부여는 평소 접어 둔다(13-119, 리뷰 R-47 — 예전에는 늘 열린 상자 하나) — "라이선스 부여" 단추(<details>)를 누르면 그 자리에 펼친다.
          부여 묶음은 `software` 수정 권한이 있을 때만 온다 — 없으면 단추도 없다
        */}
        {d.grant && (
          <details className="person-grant">
            <summary className="btn">{ko.grantTitle}</summary>
            <section className="person-grant__body" aria-label={ko.grantTitle}>
              <p className="person-card__count">{ko.grantSub}</p>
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
                // 부여 묶음은 `software` 수정 권한이 있을 때만 온다 — 그 사람은 플랜도 고칠 수 있다(13-89)
                canEditPlan
              />
            </section>
          </details>
        )}
      </section>
    </div>
  )
}

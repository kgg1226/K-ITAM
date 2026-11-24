import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteJobRole, canManageJobGrade } from '@/core/domain/auth/policy'
import { GradeTag } from '@/core/ui/grade-tag'
import { Panels } from '@/core/ui/panels'
import { getCiaCriteria, listJobRoles } from '../service'
import { ko } from '../locales/ko'
import { CriteriaEditor } from './criteria-editor'
import { RoleEditor } from './role-editor'

/**
 * 직무 및 보안 등급(screens.md, 시안 `JobGrade.png`). 머리의 "보안 등급이란" 은 기준 문구(03-decisions 7-7 — `job_grade` 수정이면
 * "기준 편집"). 직무를 고르면(`?role=`) 그 직무의 기본 라이선스 조각이 아래에 온다 — `account` 의 조각(`job.detail`)이고 이 화면은
 * 자리만 둔다(04-architecture, 단계 U-8).
 */
export default async function RoleListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ role?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const [roles, about] = await Promise.all([listJobRoles(ctx), getCiaCriteria(ctx)])
  const picked = roles.find((r) => r.id === q.role) ?? null

  return (
    <section className="role">
      <header className="role__head">
        <h1>{ko.roleTitle}</h1>
        <p>{ko.roleHelp}</p>
      </header>

      <section className="role__about" aria-labelledby="role-about">
        <p className="role__about-head">
          <strong id="role-about">{ko.aboutTitle}</strong>
          <span>{ko.aboutHelp}</span>
        </p>
        <CriteriaEditor criteria={about.criteria} canEdit={canManageJobGrade(ctx)} />
        <p className="role__about-sum">
          <span>{ko.aboutSum}</span>
          {ko.aboutBands.map((b) => (
            <span key={b.grade} className="role__band">
              <GradeTag grade={b.grade} />
              <span className="role__band-range">{b.range}</span>
            </span>
          ))}
          <span className="role__about-note">{ko.criteriaNote}</span>
        </p>
      </section>

      <RoleEditor roles={roles} canManage={canManageJobGrade(ctx)} canDelete={canDeleteJobRole(ctx)} picked={picked?.id ?? null} />

      {picked && (
        // 조각이 제 이름("{직무} 기본 라이선스")을 단 구역을 그린다 — 여기는 자리만 둔다
        <div id="job-defaults" className="role__defaults">
          <Panels ctx={ctx} place="job.detail" locale={locale} subjectId={picked.id} />
          <p className="role__defaults-close"><Link href={`/${locale}/settings/job-roles`}>{ko.cancel}</Link></p>
        </div>
      )}
    </section>
  )
}

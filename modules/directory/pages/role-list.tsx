import { Fragment } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canDeleteJobRole, canManageJobGrade, canReadJobGrade } from '@/core/domain/auth/policy'
import { gradeOfSum, securityGrade } from '@/core/domain/security-grade'
import { GradeTag } from '@/core/ui/grade-tag'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { Panels } from '@/core/ui/panels'
import { getCiaCriteria, listJobRoles } from '../service'
import { ko } from '../locales/ko'
import { roleHintKeys } from '../rules'
import { CriteriaEditor } from './criteria-editor'
import { RoleAdd, RoleEdit } from './role-editor'
import { jobRoleHref, peopleHref } from '@/core/ui/links'
import { common } from '@/core/locales/ko'

const DIMS = ['c', 'i', 'a'] as const
/** 세 점수의 합 3~9 — 칸 색은 그 합의 등급 태그 색 */
const SCALE = [3, 4, 5, 6, 7, 8, 9] as const

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.roleTitle }

/**
 * 직무 및 보안 등급(screens.md, 정본 `mockup/u12/Ex09-JobGrade.png`) — **좌측 표 + 우측 수정 칸**(03-decisions ⑩ S-4, U-12e).
 * 머리의 "보안 등급이란" 은 기준 문구(03-decisions 7-7 — `job_grade` 수정이면 "기준 편집"). 표에서 직무를 고르면(`?role=`)
 * 오른쪽에 수정 칸과 그 직무의 기본 라이선스 조각이 온다 — 조각은 `account` 의 것(`job.detail`)이고 이 화면은 자리만 둔다
 * (04-architecture, 단계 U-8). 머리의 주 버튼 "직무 추가" 가 `?new=1` 로 오른쪽에 새 직무 칸을 연다(S-2).
 */
export default async function RoleListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ role?: string; new?: string }>
}) {
  const ctx = await requireCtx()
  // `job_grade` 조회가 없으면 화면 · `?role=` · `?new=1` 모두 없는 주소다(03-decisions 13-171 ①) — 탭 · 사이드바도 같은 판정으로 그리지 않는다
  if (!canReadJobGrade(ctx)) notFound()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const [roles, about] = await Promise.all([listJobRoles(ctx), getCiaCriteria(ctx)])
  const canManage = canManageJobGrade(ctx)
  const adding = canManage && q.new === '1'
  const hints = roleHintKeys(canManage, roles.length > 0)
  const picked = adding ? null : (roles.find((r) => r.id === q.role) ?? null)
  const base = jobRoleHref(locale)

  return (
    <section className="role">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/settings/job-roles')} current="/settings/job-roles" locale={locale} />
      <PageHead
        title={ko.roleTitle}
        primary={canManage ? <Link className="btn btn--primary" href={`${base}?new=1`}>{ko.roleAdd}</Link> : undefined}
      />

      {/* 설명 문단 대신 더하기 식 · 점수 띠 · 할당 한 줄, 기준 아홉 칸은 접음(13-374 ② · 리뷰 R-304, 기준 그림 mockup/infographic-1226/roles.png) */}
      <section className="role__about" aria-labelledby="role-about">
        <h2 id="role-about" className="role__about-head">{ko.aboutTitle}</h2>
        <div className="role__formula">
          {DIMS.map((d, i) => (
            <Fragment key={d}>
              {i > 0 && <span className="role__op" aria-hidden="true">+</span>}
              {/* C · I · A 뜻은 칸의 title — 기준 문구의 "뜻" 줄(설치처가 고친 값) */}
              <span className="role__fbox" title={about.criteria[d].meaning}>
                <b>{d.toUpperCase()}</b>
                <span>{ko.aboutRange(ko.aboutDim[d])}</span>
              </span>
            </Fragment>
          ))}
          <span className="role__op" aria-hidden="true">=</span>
          <span className="role__fbox"><b>{ko.aboutSumRange}</b><span>{ko.aboutSumLabel}</span></span>
        </div>
        <div className="role__scale" role="img" aria-label={ko.aboutScaleLabel}>
          {SCALE.map((n) => <span key={n} className={`role__scale-cell grade--${gradeOfSum(n)}`}>{n}</span>)}
          {([3, 2, 1] as const).map((g) => <span key={g} className={`role__scale-label role__scale-label--${g}`}>{common.securityGrade(g)}</span>)}
        </div>
        <p className="role__flow" role="img" aria-label={ko.aboutFlowLabel}>
          <span className="role__flow-box">{ko.aboutFlowRole} <GradeTag grade={2} /></span>
          <span className="role__flow-arrow">→ {ko.aboutFlowAssign} →</span>
          <span className="role__flow-box">{ko.aboutFlowAsset} <GradeTag grade={2} /></span>
        </p>
        <CriteriaEditor criteria={about.criteria} canEdit={canManage} />
      </section>

      <div className="split-pane">
        <div className="split-pane__main">
          {roles.length === 0 ? (
            // 수정 권한이 없으면 "직무 추가" 를 쓰라는 말 없이 한 줄(R-136) — 판정은 위의 서버 값 `canManage`
            <p className="role__empty">{ko[hints.empty]}</p>
          ) : (
            <div className="role__scroll" role="region" aria-label={ko.roleTitle} tabIndex={0}>
              <table className="role__table">
                <thead>
                  <tr>
                    <th scope="col">{ko.colRole}</th>
                    <th scope="col" className="num">{ko.colPeople}</th>
                    <th scope="col">{ko.colGrade}</th>
                    <th scope="col" className="num" title={ko.inheritedTitle}>{ko.colInherited}</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map((r) => (
                    <tr key={r.id} className={picked?.id === r.id ? 'is-picked' : undefined}>
                      <th scope="row">
                        {/* 고르면 오른쪽에 수정 칸 · 기본 라이선스 — 다시 누르면 닫는다 */}
                        <Link href={picked?.id === r.id ? base : jobRoleHref(locale, r.id)} scroll={false}
                          aria-current={picked?.id === r.id ? 'true' : undefined}>
                          {r.name}
                        </Link>
                      </th>
                      {/* 인원(퇴사 제외) → 그 직무로 거른 퇴사 제외 임직원 목록(03-decisions 13-53) */}
                      <td className="num">{r.peopleCount > 0 ? <Link href={peopleHref(locale, { jobRoleId: r.id, status: 'CURRENT' })}>{r.peopleCount}</Link> : 0}</td>
                      {/* 목록은 등급만 보인다 — 점수와 합계는 보이지 않는다(03-decisions 7-2) */}
                      <td><GradeTag grade={securityGrade(r.cia.c, r.cia.i, r.cia.a)} /></td>
                      <td className="num">{r.inheritedAssets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <aside className="split-pane__side" aria-label={ko.roleSideLabel}>
          {adding ? (
            // 직무 추가 칸 안에 위 층 모듈의 조각(기본 라이선스 고르기, 03-decisions 13-93) — 이 화면은 자리만 둔다
            <RoleAdd closeHref={base} criteria={about.criteria}>
              <Panels ctx={ctx} place="job.new" locale={locale} />
            </RoleAdd>
          ) : picked ? (
            <>
              {/* 다른 직무를 고르면 칸을 새로 그린다 — 앞 직무의 입력이 남지 않게. 저장으로 판만 바뀐 때는 그대로 둔다
                  (새로 그리면 "함께 바꿨습니다" 안내와 남은 건수가 사라진다) */}
              <RoleEdit key={picked.id} role={picked} canManage={canManage} criteria={about.criteria}
                canDelete={canDeleteJobRole(ctx)} closeHref={base} />
              {/* 조각이 제 이름("{직무} 기본 라이선스")을 단 구역을 그린다 — 여기는 자리만 둔다 */}
              <div id="job-defaults" className="role__defaults" title={ko.defaultsTitle}>
                <Panels ctx={ctx} place="job.detail" locale={locale} subjectId={picked.id} />
              </div>
            </>
          ) : hints.side ? (
            // 수정 권한이 없는 사람은 보기만 말하고, 직무가 없으면 오른쪽 안내를 그리지 않는다(R-136)
            <p className="split-pane__empty">{ko[hints.side]}</p>
          ) : null}
        </aside>
      </div>
    </section>
  )
}

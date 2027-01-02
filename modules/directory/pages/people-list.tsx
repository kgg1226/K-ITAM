import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import Link from 'next/link'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar } from '@/core/ui/filter-bar'
import { importHref, peopleHref } from '@/core/ui/links'
import { canManageDirectory, canMarkPersonLeft, canSeeField } from '@/core/domain/auth/policy'
import { isFeatureOn } from '@/core/domain/features'
import { canFilterGrade, listOrgTree, listPeople, listPeoplePage } from '../service'
import { Pager } from '@/core/ui/pager'
import { LIST_PAGE_SIZE, LIST_PAGE_SIZES, pageParam, sizeParam } from '@/core/domain/page-range'
import { listJobRoleNames } from '../reads'
import type { PersonStatus } from '../dto'
import { orgOptions } from './org-rows'
import { ko } from '../locales/ko'
import { PeopleEditor } from './people-editor'
import { PersonNew } from './person-new'
import { assetHolderRef, fields } from '../visibility'
import { gradeFilterOf, orgPeopleCounts, peopleFigures, peopleScopeText, securityFilterOf } from '../rules'
import { recordPiView } from '@/core/app/record/pi-access'
import { common } from '@/core/locales/ko'
import { PeopleInfoCards } from './people-info'

const STATUSES: PersonStatus[] = ['ACTIVE', 'ON_LEAVE', 'LEFT']

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.peopleTitle }

export default async function PeopleListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ status?: string; orgId?: string; jobRoleId?: string; grade?: string; security?: string; new?: string; page?: string; size?: string }>
}) {
  const ctx = await requireCtx()
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const status = STATUSES.includes(q.status as PersonStatus) ? (q.status as PersonStatus) : undefined
  // "퇴사 제외"(재직 + 휴직) — 소속 인원 숫자에서 오는 목록(03-decisions 13-53)
  const current = q.status === 'CURRENT'
  // 외부 인력 · 종료 지남(03-flows 39 · 리뷰 R-254) — 같은 상태 선택 칸의 값, 퇴사 제외
  const external = q.status === 'EXTERNAL' ? 'ALL' as const : q.status === 'EXTERNAL_ENDED' ? 'ENDED' as const : undefined
  // 확인 필요(03-flows 14-3 · 리뷰 R-300) — 같은 상태 선택 칸의 값. 기능 "임직원 자동 반영" 이 켜졌을 때만 값이 있다
  const syncOn = isFeatureOn(ctx.features, 'people-sync')
  const check = syncOn && q.status === 'CHECK'
  const statusValue = current ? 'CURRENT' as const : external === 'ALL' ? 'EXTERNAL' as const : external === 'ENDED' ? 'EXTERNAL_ENDED' as const : check ? 'CHECK' as const : status
  const showJob = canSeeField(ctx, fields.job)

  // 직무 이름만 — 직무 필터와 추가 칸의 직무 고르기는 `job_grade` 조회 없이도 쓴다(03-decisions 13-171 ①)
  const [orgTree, roles] = await Promise.all([listOrgTree(ctx), listJobRoleNames(ctx)])
  // 같은 이름이 둘 이상인 조직만 경로를 붙인다(03-decisions 13-178)
  const orgs = orgOptions(orgTree)
  // 조직 · 직무 필터(step-U U-12k) — 목록에 있는 값만 받는다. 조직은 하위 조직까지(13-44), 직무는 직무가 보일 때만
  const orgTreeId = orgs.some((o) => o.id === q.orgId) ? q.orgId : undefined
  const jobRoleId = showJob && roles.some((r) => r.id === q.jobRoleId) ? q.jobRoleId : undefined
  // 보안 등급 필터(03-flows 6 · 13-301 · 리뷰 R-255) — 직무가 보이고 기능 "주요 직무자" 가 켜졌을 때만 칸이 있고 값을 받는다
  const showGrade = canFilterGrade(ctx)
  const grade = showGrade ? gradeFilterOf(q.grade) : undefined
  // 보안 필터(03-flows 34 · 리뷰 R-238) — `directory` 수정일 때만 칸이 있고 값을 받는다
  const canManage = canManageDirectory(ctx)
  const security = canManage ? securityFilterOf(q.security) : undefined
  // 표는 한 쪽만 읽는다(13-329 ② · 리뷰 R-280, 자산 목록과 같은 쪽 나눔). 위 세 카드는 거르기 · 쪽과 무관하게 전체 임직원으로 센다(R-158)
  const [list, everyone] = await Promise.all([
    listPeoplePage(ctx, { status, current, external, orgTreeId, jobRoleId, grade, security, check }, pageParam(q.page), sizeParam(q.size, LIST_PAGE_SIZES, LIST_PAGE_SIZE)),
    listPeople(ctx),
  ])
  const people = list.rows
  // 개인정보 접속기록(03-flows 36, 13-289 · 리뷰 R-243) — 목록을 읽은 뒤 범위 한 줄. 실패해도 화면은 그린다
  await recordPiView(ctx, {
    kind: 'PEOPLE_LIST',
    scope: peopleScopeText({
      status: current ? ko.personStatusCurrent : external === 'ALL' ? ko.statusExternal : external === 'ENDED' ? ko.statusExternalEnded : check ? ko.peopleSync.statusCheck : status ? common.personStatus[status] : null,
      org: orgTreeId ? orgs.find((o) => o.id === orgTreeId)?.name : null,
      role: [jobRoleId ? roles.find((r) => r.id === jobRoleId)?.name : null, grade ? ko.gradeFilterValues[grade] : null].filter(Boolean).join(' · ') || null,
      security: security ? ko.securityFilterValues[security] : null,
    }),
  })
  const showAssets = canSeeField(ctx, assetHolderRef)
  // 조직 칩 숫자는 조직도와 같은 하위 조직 포함 인원(13-235) — 이름은 필터와 같은 표기(같은 이름이면 경로)
  const orgCount = orgPeopleCounts(orgTree)
  const figures = peopleFigures(everyone, { job: showJob, assets: showAssets },
    orgs.map((o) => ({ id: o.id, name: o.name, n: orgCount.get(o.id) ?? 0 })))
  // 임직원 추가(13-119) — 머리 주 단추와 추가 칸을 같은 판정으로 그린다. 권한 없이 `?new=1` 이면 칸을 그리지 않는다
  const filterNow = { status: statusValue, orgId: orgTreeId, jobRoleId, grade: grade ? String(grade) : undefined, security }
  const adding = canManage && q.new === '1'

  return (
    <section className="people">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴", 리뷰 R-50) */}
      <Tabs items={tabsOf(ctx, '/people')} current="/people" locale={locale} />
      <PageHead
        title={ko.peopleTitle}
        primary={canManage ? <Link className="btn btn--primary" href={peopleHref(locale, { ...filterNow, new: '1' })} scroll={false}>{ko.personAdd}</Link> : undefined}
        // 임직원 · 교육 이수 가져오기(03-flows 14-1 · 34) — 추가와 같은 `directory` 수정 판정. 없으면 ⋯ 자체를 그리지 않는다.
        // 화면은 자산 › CSV 가져오기 한 곳이다(flows/integrity 14-0 · 리뷰 R-322)
        more={canManage ? [
          { label: ko.peopleImport, href: importHref(locale, 'people') },
          { label: ko.trainingImport, href: importHref(locale, 'training') },
        ] : undefined}
      />

      {adding && (
        <PersonNew
          orgs={orgs} roles={roles}
          closeHref={peopleHref(locale, filterNow)}
        />
      )}

      <PeopleInfoCards locale={locale} f={figures} orgNow={orgTreeId} />

      {/* 필터 줄(13-118) — 상태 · 조직 · 직무를 고르면 곧바로 거른다("조회" 단추 없음, S-1). 720px 아래에서는 "거르기 n" 으로 접는다 */}

      {/* 칩 · 링크로 거르기가 바뀌면 고르기 칸을 새로 그린다 — defaultValue 는 처음 그릴 때만 읽힌다 */}
      <FilterBar key={`${filterNow.status ?? ''}|${orgTreeId ?? ''}|${jobRoleId ?? ''}|${grade ?? ''}|${security ?? ''}`} label={ko.peopleTitle} picked={[statusValue, orgTreeId, jobRoleId, grade, security].filter(Boolean).length}
        // 페이지당 건수는 선택 칸을 바꿔도 유지한다 — 숨은 칸이 없으면 50건으로 초기화되었다(filter-keep-0101 1절, 13-439 · 리뷰 R-400)
        keep={{ size: list.size !== LIST_PAGE_SIZE ? String(list.size) : undefined }}>
        <div>
          <label htmlFor="status">{ko.colStatus}</label>
          <select id="status" name="status" defaultValue={statusValue ?? ''}>
            <option value="">{ko.filterAll}</option>
            <option value="CURRENT">{ko.personStatusCurrent}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{ko.personStatus[s]}</option>
            ))}
            <option value="EXTERNAL">{ko.statusExternal}</option>
            <option value="EXTERNAL_ENDED">{ko.statusExternalEnded}</option>
            {syncOn && <option value="CHECK">{ko.peopleSync.statusCheck}</option>}
          </select>
        </div>
        <div>
          <label htmlFor="orgId">{ko.colOrg}</label>
          <select id="orgId" name="orgId" defaultValue={orgTreeId ?? ''}>
            <option value="">{ko.filterAll}</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>{' '.repeat(o.depth * 2)}{o.name}</option>
            ))}
          </select>
        </div>
        {showJob && (
          <div>
            <label htmlFor="jobRoleId">{ko.colRole}</label>
            <select id="jobRoleId" name="jobRoleId" defaultValue={jobRoleId ?? ''}>
              <option value="">{ko.filterAll}</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
        )}
        {showGrade && (
          <div>
            <label htmlFor="grade">{ko.gradeFilter}</label>
            <select id="grade" name="grade" defaultValue={grade ? String(grade) : ''}>
              <option value="">{ko.filterAll}</option>
              {([1, 2, 3] as const).map((g) => <option key={g} value={g}>{ko.gradeFilterValues[g]}</option>)}
            </select>
          </div>
        )}
        {canManage && (
          <div>
            <label htmlFor="security">{ko.securityFilter}</label>
            <select id="security" name="security" defaultValue={security ?? ''}>
              <option value="">{ko.filterAll}</option>
              <option value="pledge">{ko.securityFilterValues.pledge}</option>
              <option value="training">{ko.securityFilterValues.training}</option>
            </select>
          </div>
        )}
      </FilterBar>

      {/* 목록은 카드 하나에(시안 PeopleInfo) — 열 · 줄 단추는 screens 그대로 */}
      <section className="info-card people__list" aria-labelledby="people-list-title">
        <header className="info-card__head">
          <h2 id="people-list-title" className="info-card__title">{ko.peopleListTitle}</h2>
        </header>
        <PeopleEditor
          locale={locale}
          people={people}
          canManage={canManage}
          canMarkLeft={canMarkPersonLeft(ctx)}
          // 숨긴 열은 머리째 그리지 않는다 — 값은 service 가 이미 뺐다(07-permissions, 단계 U-4)
          showEmail={canSeeField(ctx, fields.email)}
          showJob={showJob}
          showGrade={showGrade}
          showAssets={showAssets}
          checkView={check}
        />
        {/* 쪽 이동 · 쪽 크기(13-329 ② — 자산 목록과 같은 꼴 "1–50 / n건"). 예전 "n명" 한 줄은 쪽 표시가 대신한다 */}
        <Pager
          path={peopleHref(locale)} range={list.range} total={list.total}
          keep={{ ...filterNow, size: list.size !== LIST_PAGE_SIZE ? String(list.size) : undefined }}
          sizes={LIST_PAGE_SIZES} size={list.size} defaultSize={LIST_PAGE_SIZE}
        />
      </section>
    </section>
  )
}

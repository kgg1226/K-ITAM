import { deviceAdminUserOf } from '@/core/app/access/multi-device'
import { deviceListText } from '@/core/locales/ko'
import Link from 'next/link'
import { recordPiView } from '@/core/app/record/pi-access'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { canManageDirectory, canMarkPersonLeft, canReadChangeLog, canReadJobGrade } from '@/core/domain/auth/policy'
import { GradeTag } from '@/core/ui/grade-tag'
import type { MoreItem } from '@/core/ui/more-menu'
import { PageHead } from '@/core/ui/page-head'
import { Panels, PanelTabs } from '@/core/ui/panels'
import { countLeaveBlockingAssets, getPendingHolderRegrade, getPersonDetail, listOrgTree, listWorkLocationOptions } from '../service'
import { listJobRoleNames } from '../reads'
import type { PersonDetailDto } from '../dto'
import { orgOptions } from './org-rows'
import { ko } from '../locales/ko'
import { PersonAction, RegradeLine, type PersonActionKind } from './person-action'
import { EXTERNAL_SOON_DAYS, showRegradeLine } from '../rules'
import { daysRemainText } from '@/core/domain/day'
import { assetListHref, jobRoleHref, orgHref, peopleHref, personHref, softwareListHref } from '@/core/ui/links'
import { managedByOf } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { originTitle } from './origin'

/** 관리 책임자 자산 목록의 상태 — 폐기를 뺀 넷(맡은 자산 수가 폐기를 빼고 세므로 목록 건수를 맞춘다) */
const MANAGED_ASSET_STATUSES = ['IN_USE', 'IN_STOCK', 'WIPE_REQUIRED', 'REPAIR'] as const

const KINDS: PersonActionKind[] = ['on-leave', 'active', 'leave', 'revert', 'dispose']

/**
 * 머리의 더 보기(⋯) 안 — 할 수 있는 일만(03-decisions ⑩ S-2 "퇴사 처리 등은 더 보기 안"). 임직원 목록 줄과 같은 조건이다:
 * 재직이면 휴직 처리, 휴직이면 재직 복귀(`directory` 수정), 퇴사 처리(최고 관리자), 퇴사했으면 되돌리기 · 파기(최고 관리자, 파기 전 · 보유기간 지남).
 * 맨 아래 "변경 이력 보기" — 변경 이력을 그 사람 줄의 기록만 걸러 연다(03-decisions 13-24, 변경 이력 조회 권한이 있을 때).
 */
function moreOf(p: PersonDetailDto, base: string, canManage: boolean, canLeft: boolean, changes: string | null, devices: string | null = null, checkList: string | null = null): MoreItem[] {
  const out: MoreItem[] = []
  if (p.status !== 'LEFT') {
    if (canManage) out.push(p.status === 'ACTIVE'
      ? { label: ko.personToLeave, href: `${base}?do=on-leave` }
      : { label: ko.personToActive, href: `${base}?do=active` })
    // 퇴사 처리는 정리 상자가 있는 칸(`?do=leave`, 03-decisions 13-161 · 리뷰 R-68) — 임직원 목록 줄의 "퇴사 처리" 도 여기로 온다
    if (canLeft) out.push({ label: ko.markLeft, href: `${base}?do=leave`, danger: true })
  } else if (canLeft && !p.disposed) {
    out.push({ label: ko.revertLeft, href: `${base}?do=revert` })
    if (p.disposable) out.push({ label: ko.dispose, href: `${base}?do=dispose`, danger: true })
  }
  // [대상 아님](13-357 ⑦) — 확인 필요 줄이 있는 사람만. 확인 창 없이 바로 처리하고 확인 필요 목록으로 간다
  if (canManage && p.syncCheck && checkList) out.push({ label: ko.peopleSync.exclude, post: '/api/directory/people-sync/exclude', body: { id: p.id }, then: checkList })
  if (changes) out.push({ label: ko.personChanges, href: changes })
  // 등록 기기(13-348 ⑤) — 사용자별 권한의 그 사람으로. 관리 권한이 없는 사람은 그 화면 왼쪽 목록에 없어서 여기서 간다
  if (devices) out.push({ label: deviceListText.listMenu, href: devices })
  return out
}

/** 주소가 여는 칸 — 그 일을 할 수 있을 때만(링크를 손으로 쳐도 칸이 열리지 않게). 권한은 api 가 다시 막는다 */
function openKind(q: { edit?: string; do?: string }, p: PersonDetailDto, canManage: boolean, more: MoreItem[]): PersonActionKind | null {
  if (q.edit === '1') return canManage && p.status !== 'LEFT' ? 'edit' : null
  const k = KINDS.find((x) => x === q.do)
  return k && more.some((m) => 'href' in m && m.href.endsWith(`?do=${k}`)) ? k : null
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.personDetailTitle }

/**
 * 임직원 상세(screens.md "임직원 상세", 정본 `mockup/u12/Ex06-EmployeeDetail.png`, 단계 U-8 · U-12f). `directory`(층 0)의 화면이다 —
 * 보유 자산 · 라이선스는 위 층의 조각(`person.detail`)으로 받는다(04-architecture). **누구나 연다** — 조각마다 정보 공개 범위로 판정해
 * 보이지 않으면 그 조각이 그려지지 않는다(05-questions U8-4 (가)). 이메일 · 직무 · 보안 등급도 정보 공개 범위를 따른다.
 *
 * 머리는 주 버튼 "정보 수정" + 더 보기(⋯)(03-decisions ⑩ S-2). 누르면 머리 아래에 그 일의 칸이 열린다(`?edit=1` · `?do=`).
 * 조직 · 직무 이름은 그 화면으로 가는 링크다(step-U U-12k 연결 이동 표).
 */
export default async function PersonDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
  searchParams: Promise<{ edit?: string; do?: string; tab?: string }>
}) {
  const ctx = await requireCtx()
  const id = uuidOr404((await props.params).id)
  const [{ locale }, q] = await Promise.all([props.params, props.searchParams])
  const p = await orNotFound(getPersonDetail(ctx, id))
  // 개인정보 접속기록(03-flows 36, 13-289 · 리뷰 R-243) — 상세를 읽은 뒤(404 는 남기지 않는다) 사람 하나. 실패해도 화면은 그린다
  await recordPiView(ctx, { kind: 'PERSON_DETAIL', personId: p.id })
  // 관리하는 자산 · 소프트웨어(step-U U-12k) — 모듈마다 맡은 것을 core 가 모아 준다. 가려진 맡음은 모듈이 이미 뺐다
  const managed = (await managedByOf(ctx, [p.id])).get(p.id) ?? []
  const managedAssets = managed.filter((m) => m.kind === 'asset').length
  const managedSoftware = managed.filter((m) => m.kind === 'software').length
  const base = personHref(locale, p.id)
  const canManage = canManageDirectory(ctx)
  const changes = canReadChangeLog(ctx) ? `/${locale}/settings/changes?entity=person&id=${p.id}` : null
  const deviceUser = await deviceAdminUserOf(ctx, p.id)
  const more = moreOf(p, base, canManage, canMarkPersonLeft(ctx), changes, deviceUser ? `/${locale}/admin/users?user=${deviceUser}` : null, peopleHref(locale, { status: 'CHECK' }))
  const kind = openKind(q, p, canManage, more)
  // 끊긴 사람 등급 갱신의 남은 수(03-decisions 13-158) — 이어 갱신할 수 있는 사람(`directory` 수정)에게만 센다
  const pending = canManage ? (await getPendingHolderRegrade(ctx, p.id)).affected : 0
  // 퇴사 칸의 "퇴사 확정" 을 켤지 — 퇴사를 막는 자산 수(13-155 · 13-161). 칸을 열 때만 센다(`leave` 는 퇴사 처리 권한이 있을 때만 열린다)
  const blocking = kind === 'leave' ? await countLeaveBlockingAssets(ctx, p.id) : 0
  // 정보 수정 칸의 고르기 목록 — 칸을 열 때만 읽는다. 직무가 보이지 않으면 직무 목록도 싣지 않는다
  const [orgs, roles, places] = kind === 'edit'
    ? await Promise.all([
      listOrgTree(ctx).then((t) => orgOptions(t)),
      // 직무 이름만 — 직무 고르기는 `job_grade` 조회 없이도 쓴다(03-decisions 13-171 ①)
      p.job !== undefined ? listJobRoleNames(ctx) : Promise.resolve([]),
      // 근무지(13-257) — 칸이 있을 때만(켜져 있고 로그인 이력 조회 권한)
      p.workLocation !== undefined ? listWorkLocationOptions(ctx) : Promise.resolve([]),
    ])
    : [[], [], []]

  return (
    <section className="person">
      <nav className="person__crumb" aria-label={ko.personBack}>
        <Link href={peopleHref(locale)}>{ko.personBack}</Link>
      </nav>
      {/* 머리 왼쪽의 이름 첫 글자(시안 EmployeeDetail) — 머리 조각 밖에 두고 나란히 놓는다 */}
      <div className="person__head">
        <span className="person__avatar" aria-hidden>{p.name.slice(0, 1)}</span>
        <PageHead
          title={
            <>
              {p.name}
              <span className={p.status === 'ACTIVE' ? 'tag tag--ok' : 'tag'}>{ko.personStatus[p.status]}</span>
              {p.disposed && <span className="tag">{ko.disposed}</span>}
              {/* 외부 인력(03-flows 39 · 리뷰 R-254) — 이름 옆 무채색 "외부" */}
              {p.employment === 'EXTERNAL' && <span className="tag tag--quiet">{ko.externalTag}</span>}
              {/* 자동으로 등록한 사람(03-flows 14-3 · 리뷰 R-300) — 회색 "자동", 처음 등록한 날은 title. 기능이 꺼지면 값이 없다 */}
              {p.syncCreatedDay && <span className="tag tag--quiet" title={ko.peopleSync.autoTitle(showDate(p.syncCreatedDay))}>{ko.peopleSync.autoTag}</span>}
            </>
          }
          desc={
            <span className="person__meta">
              {p.orgId ? <Link href={orgHref(locale, p.orgId)}>{p.orgName}</Link> : <span>{ko.personNoOrg}</span>}
              {/* 직책(03-decisions 13-99 · 리뷰 R-54) — 머리에는 늘 붙인다. 비면 빠진다 */}
              {p.title && <span className="person__title">{p.title}</span>}
              {p.job !== undefined && (
                p.job ? (
                  <span>
                    {/* 직무 화면은 `job_grade` 조회가 있어야 열린다(13-171 ①) — 없으면 누르면 404 인 링크 대신 이름만 */}
                    {canReadJobGrade(ctx) ? <Link href={jobRoleHref(locale, p.job.id)}>{p.job.name}</Link> : p.job.name} <GradeTag grade={p.job.grade} />
                  </span>
                ) : <span>{ko.personNoJob}</span>
              )}
              {p.email !== undefined && <span className="person__email">{p.email}</span>}
              {/* 고용 형태 · 종료 예정(screens 임직원 상세, 리뷰 R-254) — 종료 예정은 외부 인력이고 날짜가 있을 때만. 뒤 글은 13-224 꼴:
                  30일 안 무채색 "n일 남음" · 오늘 "오늘" · 지나면 주황 "n일 지남" */}
              <span className="person__emp">
                {ko.employmentLabel} {ko.employment[p.employment]}{p.employment === 'EXTERNAL' && p.vendor ? ` · ${p.vendor}` : ''}
              </span>
              {p.endsOn && p.endsDays !== null && (
                <span className="person__ends">
                  {ko.endsLabel} <span className="tnum">{showDate(p.endsOn)}</span>
                  {p.endsDays <= EXTERNAL_SOON_DAYS && (
                    <> {p.endsDays < 0 ? <span className="person__warn">{daysRemainText(p.endsDays)}</span> : <span className="person__soon">{daysRemainText(p.endsDays)}</span>}</>
                  )}
                </span>
              )}
              {/* 근무지(screens "접속 위치", 13-257 ④) — 비면 "근무지 없음" 꼬리표. 칸이 없으면(꺼짐 · 권한 없음) 그리지 않는다 */}
              {p.workLocation !== undefined && (
                p.workLocation
                  ? <span className="person__place">{ko.colWorkLocation} {p.workLocation.name}</span>
                  : <span className="tag person__place">{ko.noWorkLocation}</span>
              )}
              {/* 보안 서약 · 교육(03-flows 34, 13-284 · 리뷰 R-238) — `directory` 수정일 때만 실린다. 빠진 것만 주황 */}
              {p.security && (
                <>
                  <span className="person__sec">
                    {ko.pledgeLabel}{' '}
                    {p.security.pledge
                      ? p.security.pledge.hasFile
                        ? <a href={`/api/directory/people/${p.id}/pledges/${p.security.pledge.id}`} title={originTitle(p.security.pledge.origin) ?? ko.pledgeFileTitle(showDate(p.security.pledge.day))}>{showDate(p.security.pledge.day)}</a>
                        : <span title={originTitle(p.security.pledge.origin)}>{showDate(p.security.pledge.day)}</span>
                      : <span className="person__warn">{ko.pledgeNone}</span>}
                  </span>
                  <span className="person__sec">
                    {ko.trainingLabel}
                    {p.security.trainedOn && <> <span title={originTitle(p.security.trainedOrigin)}>{showDate(p.security.trainedOn)}</span></>}
                    {!p.security.trainedThisYear && <> <span className="person__warn">{ko.trainingMissing}</span></>}
                  </span>
                </>
              )}
              <span className="person__managed">
                {ko.managedLabel}{' '}
                {managedAssets > 0
                  ? <Link href={assetListHref(locale, { managerId: p.id, status: MANAGED_ASSET_STATUSES })}>{ko.managedAssets(managedAssets)}</Link>
                  : ko.managedAssets(0)}
                {' · '}
                {managedSoftware > 0
                  ? <Link href={softwareListHref(locale, { managerId: p.id })}>{ko.managedSoftware(managedSoftware)}</Link>
                  : ko.managedSoftware(0)}
              </span>
            </span>
          }
          primary={canManage && p.status !== 'LEFT'
            // 머리의 주 동작 하나 — 주 단추 모양(04-ui "주 버튼 1개" · 리뷰 R-65 사)
            ? <Link className="btn btn--primary" href={`${base}?edit=1`} scroll={false}>{ko.personEdit}</Link>
            : undefined}
          more={more}
        />
      </div>

      {/* 남은 건 이어 갱신 — 정보 수정 칸이 열려 있으면 그 안에, 아니면 머리 아래에(13-158, 03-flows 166) */}
      {kind !== 'edit' && showRegradeLine(canManage, pending) && <RegradeLine personId={p.id} count={pending} />}
      {/*
        퇴사 정리 상자(screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68) — 퇴사 칸 위. 회수할 자산 · 해제할 계정 · 맡은 것은 위 층의 것이라
        이 화면(층 0)은 자리(`person.leave`)만 두고 조각이 그린다(04-architecture "임직원 상세"). 줄의 단추는 그 모듈의 api 를 그대로 부르고
        처리하면 다시 그린다. 모두 비면 "정리할 것이 없습니다." 한 줄 — 상자 제목은 처리 뒤 초점이 돌아올 자리다(`tabIndex=-1`)
      */}
      {kind === 'leave' && (
        <section className="offboard" aria-labelledby="offboard-title" data-focus-region>
          <h2 id="offboard-title" className="offboard__title" tabIndex={-1} data-focus-title>{ko.offboardTitle}</h2>
          <Panels ctx={ctx} place="person.leave" locale={locale} subjectId={p.id} empty={ko.offboardEmpty} />
        </section>
      )}
      {kind && (
        <PersonAction key={kind} kind={kind} person={p} orgs={orgs} roles={roles} places={places} base={base}
          pending={kind === 'edit' ? pending : 0} blocking={blocking} />
      )}

      {/* 보유 자산 · 계정 · 라이선스는 건수 붙은 탭(03-decisions 13-22) — 고른 탭의 조각만 그린다(`?tab=`) */}
      <div className="person__panels">
        <PanelTabs ctx={ctx} place="person.detail" locale={locale} subjectId={p.id} current={q.tab} href={base} label={ko.personTabs} />
        <Panels ctx={ctx} place="person.detail" locale={locale} subjectId={p.id} />
      </div>
    </section>
  )
}

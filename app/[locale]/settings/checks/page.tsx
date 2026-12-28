// 정기 점검(screens "정기 점검", 03-flows 26, 03-decisions 13-249, 리뷰 R-188, 기준 그림 `docs/design/mockup/periodic-checks-1216/`).
// 기록 묶음의 탭이다. 업무마다 오늘의 줄 하나 — 업무 · 대상 기간 · 상태 · 줄 끝(앱 안 업무의 링크 · "완료 기록").
// 구획 안은 기한 지남 → 미완료, 완료한 줄은 "완료 n건" · 대상이 없는 업무는 "대상 없음 n건" 접힌 한 줄로(13-326 · 리뷰 R-278).
// 화면 글은 13-247 — 머리 설명 · 업무 설명 문장을 두지 않는다. 볼 줄이 없으면 404(`listPeriodicChecks`).
import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { orNotFound } from '@/core/http/page-guard'
import { listPeriodicChecks, type PeriodicCheckRowDto } from '@/core/app/record/periodic-check'
import { myAccount } from '@/core/app/account/names'
import { CHECK_CYCLES, checkRowRank, elapsedMinutes, elapsedText, type CheckTask } from '@/core/domain/periodic-check'
import { CHANGE_ENUM_WORDS } from '@/core/domain/change-words'
import { kstToday } from '@/core/domain/day'
import { common } from '@/core/locales/ko'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { CheckRecord } from '@/core/ui/check-dialog'
import { CHANGE_WORKS, SEG_KINDS, halfDays, type SegKind } from '@/core/domain/segregation'
import { showDate } from '@/core/ui/date'
import { SHARED_HOLDER, accountListHref, assetListHref, contractListHref, locationsHref, peopleHref, personHref, softwareListHref } from '@/core/ui/links'
import { isWidePort, portsText } from '@/core/domain/cloud/exposure'
import { publicText } from '@/core/locales/ko'
import { PICK_ASSIGNABLE } from '@/modules/directory/reads'

const t = common.checks

/** 앱 안 업무의 줄 끝 링크(screens "정기 점검" 업무(고정)) — 그 화면을 볼 수 있는 사람만 이 줄을 본다(같은 권한) */
const LINK: Partial<Record<CheckTask, string>> = {
  LOG_REVIEW: '/settings/login-log',
  MONTHLY_EXPORT: '/exports',
  ASSET_AUDIT: '/audit',
  PERMISSION_REVIEW: '/admin/log',
  // 운영 권한 목록 확인(13-274) — 권한 검토 줄과 같은 "실제 권한 내보내기". AWS · GitHub · 서버 접속은 앱 밖이라 완료 기록 메모로
  OPS_ACCESS_REVIEW: '/admin/log',
  NETWORK_MAP_REVIEW: '/network-map',
}

/** 보조저장매체 실태 점검(13-255) — 보조저장매체 표시 분류로 거른 자산 목록(관리대장) */
const hrefOf = (locale: string, task: CheckTask, period: string): string | null =>
  // 보호구역 작업 기록 검토(13-324 · 리뷰 R-276) — 변경 이력 "작업 기록" 그 분기
  task === 'SITE_WORK_REVIEW' ? siteWorkHref(locale, period)
  // 보안 위반 조치 검토(13-325 ② · 리뷰 R-277) — 조치 필요 탭
  : task === 'VIOLATION_REVIEW' ? violationHref(locale)
  // 사고 대응 모의훈련(13-343 ④ · 리뷰 R-289) — 보안 사고 탭
  : task === 'INCIDENT_DRILL_REVIEW' ? `/${locale}/incidents`
  : task === 'REMOVABLE_MEDIA_REVIEW' ? assetListHref(locale, { media: '1' })
    : task === 'CARRY_REVIEW' ? assetListHref(locale, { carry: '1' })
    // 계정 검토(13-259 ①) — 개인 계정 탭에 "관리 전용 + 확인 필요" 두 필터를 건 주소(필터 버튼으로 보이므로 안내 문구 없음)
    : task === 'ACCOUNT_REVIEW' ? accountListHref(locale, { view: ['check', 'admin'] })
    // 교육 이수 확인(13-284 · 리뷰 R-238) — 임직원 목록 "보안: 올해 교육 미이수"
    : task === 'TRAINING_REVIEW' ? peopleHref(locale, { security: 'training' })
    // 도입 소프트웨어 재검토(13-285 ④ · 리뷰 R-239) — 소프트웨어 목록 "보안 검토: 검토 없음"
    : task === 'SOFTWARE_REVIEW' ? softwareListHref(locale, { review: 'none' })
    // 주요 직무자 재검토(13-301 · 리뷰 R-255) — 임직원 목록 "퇴사 제외 · 보안 등급: 주요 직무자(1등급)"
    : task === 'KEY_ROLE_REVIEW' ? peopleHref(locale, { status: 'CURRENT', grade: '1' })
    // 재해 복구 테스트(13-302 · 리뷰 R-256) — 자산 목록 "복구 계획: 핵심 자산"
    : task === 'DR_TEST' ? assetListHref(locale, { recovery: 'core' })
    // 공개 서버 점검(13-319 ④ · 리뷰 R-271) — 자산 목록 "표시: 외부 공개"
    : task === 'PUBLIC_SERVER_REVIEW' ? assetListHref(locale, { mark: 'public' })
    // 외부자 보안 이행 점검(13-323 · 리뷰 R-275) — 계약 목록 "보안 조항 확인 필요"
    : task === 'VENDOR_SECURITY_REVIEW' ? contractListHref(locale, { state: 'security' })
    // 인터넷 접속 통제 확인(13-322 · 리뷰 R-274) — 자산 목록 "표시: 인터넷 통제"
    : task === 'INTERNET_CONTROL_REVIEW' ? assetListHref(locale, { mark: 'internet' })
    // 보안시스템 정책 검토(13-314 · 리뷰 R-266) — 자산 목록(분류 필터로 거른다)
    : task === 'SECURITY_SYSTEM_REVIEW' || task === 'PROTECTIVE_EQUIPMENT_REVIEW' ? assetListHref(locale)
    // 설치 위치 현행화(13-316 · 리뷰 R-268) — 설정 "설치 위치"
    : task === 'INSTALL_LOCATION_REVIEW' ? locationsHref(locale)
    : LINK[task] ? `/${locale}${LINK[task]}` : null

/**
 * 완료 상태 뒤 한 줄 — 무채색 13px. 계정 검토(13-259 ②)는 확인 필요가 0 이 아니면 그 숫자만 주황(13-222),
 * 교육 이수 확인(13-284 · 리뷰 R-238)은 이수 · 미이수 수(기준 그림 `pledge-training-1217` — 주황 없음),
 * 도입 소프트웨어 재검토(13-285 ④ · 리뷰 R-239)는 검토 없음이 0 이 아니면 그 숫자만 주황(기준 그림 `saas-review-1218`)
 */
function Counts({ c }: { c: NonNullable<PeriodicCheckRowDto['counts']> }) {
  // 비인가 무선 점검(13-320 · 리뷰 R-272, 기준 그림 wireless-1222) — "AP n · 약한 설정 n", 뒤 숫자가 0 이 아니면 주황
  // 업무환경 보안 점검(13-321 · 리뷰 R-273, 기준 그림 shared-devices-1222) — "공용 기기 n", 연동이 있으면 " · 미수집 n · 미준수 n"(0 이 아니면 주황)
  // 외부자 보안 이행 점검(03-flows 26 "완료 줄" · R-275) — "계약 n · 없음 n · 기록 없음 n · 1년 지남 n", 뒤 셋은 0 이 아니면 숫자만 주황
  // 보호구역 작업 기록 검토(03-flows 26 "완료 줄" · R-276) — "작업 n · 외부 업체 m", 주황 없음
  // 보안 위반 조치 검토(03-flows 26 "완료 줄" · R-277) — "탐지 n · 미조치 m", 주황 없음(완료 줄은 무채색)
  // 사고 대응 모의훈련(03-flows 26 "사고 대응 모의훈련 줄" · R-289) — "훈련 n건", 주황 없음
  if ('drills' in c) return <span className="checks__counts num">{t.drillCounts(c.drills)}</span>
  if ('violations' in c) {
    const w = t.violationCounts
    const all = Object.values(c.violations)
    const detected = all.reduce((s, x) => s + x.detected, 0)
    const open = all.reduce((s, x) => s + x.detected - x.acted, 0)
    return <span className="checks__counts num">{w.detected} {detected} · {w.open} {open}</span>
  }
  if ('byKind' in c) {
    const w = t.siteWorkCounts
    return <span className="checks__counts num">{w.works} {c.works} · {w.vendor} {c.vendor}</span>
  }
  if ('unrecorded' in c) {
    const w = t.vendorCounts
    const warn = (n: number) => <span className={n > 0 ? 'checks__counts-warn' : undefined}>{n}</span>
    return (
      <span className="checks__counts num">
        {w.contracts} {c.contracts} · {w.none} {warn(c.none)} · {w.unrecorded} {warn(c.unrecorded)} · {w.stale} {warn(c.stale)}
      </span>
    )
  }
  if ('printers' in c) {
    const w = t.workplaceCounts
    const warn = (n: number) => <span className={n > 0 ? 'checks__counts-warn' : undefined}>{n}</span>
    return (
      <span className="checks__counts num">
        {w.devices} {c.devices}
        {c.uncollected !== null && c.noncompliant !== null && <> · {w.uncollected} {warn(c.uncollected)} · {w.noncompliant} {warn(c.noncompliant)}</>}
      </span>
    )
  }
  if ('guestAps' in c) {
    const w = t.wirelessCounts
    return (
      <span className="checks__counts num">
        {w.aps} {c.aps} · {w.weak} <span className={c.weak > 0 ? 'checks__counts-warn' : undefined}>{c.weak}</span>
      </span>
    )
  }
  // 설치 위치 현행화(13-316 · 리뷰 R-268, 기준 그림 system-location-1222) — "위치 n · 위치 미지정 n", 뒤 숫자가 0 이 아니면 주황
  if ('unassigned' in c) {
    const w = t.locationCounts
    return (
      <span className="checks__counts num">
        {w.locations} {c.locations.length} · {w.unassigned} <span className={c.unassigned > 0 ? 'checks__counts-warn' : undefined}>{c.unassigned}</span>
      </span>
    )
  }
  // 주요 직무자 재검토(13-301 · 리뷰 R-255, 기준 그림 key-roles-1222) — "주요 직무자 n명 · 직무 n개 · 명단 내려받기", 주황 없음
  // 재해 복구 테스트(13-302 · 리뷰 R-256, 기준 그림 recovery-plan-1220) — 뒤 넷은 0 이 아니면 숫자만 주황
  // 공개 서버 점검(13-319 ④ · 리뷰 R-271, 기준 그림 public-servers-1222) — 관리 포트 열림이 0 이 아니면 숫자만 주황
  if ('servers' in c) {
    const w = t.publicCounts
    return (
      <span className="checks__counts num">
        {w.servers} {c.servers} · {w.wide} <span className={c.wide > 0 ? 'checks__counts-warn' : undefined}>{c.wide}</span>
      </span>
    )
  }
  if ('core' in c) {
    const w = t.drCounts
    const warn = (n: number) => <span className={n > 0 ? 'checks__counts-warn' : undefined}>{n}</span>
    return (
      <span className="checks__counts num">
        {w.core} {c.core} · {w.none} {warn(c.none)} · {w.untested} {warn(c.untested)} · {w.stale} {warn(c.stale)} · {w.over} {warn(c.over)}
      </span>
    )
  }
  if ('noDevice' in c) {
    // 인터넷 접속 통제 확인(03-flows 26 · R-274) — "단말 n · 단말 없음 k", 뒤 숫자가 0 이 아니면 주황
    const w = t.internetCounts
    return (
      <span className="checks__counts num">
        {w.devices} {c.devices} · {w.noDevice} <span className={c.noDevice > 0 ? 'checks__counts-warn' : undefined}>{c.noDevice}</span>
      </span>
    )
  }
  if ('people' in c) {
    const w = t.keyRoleCounts
    return (
      <span className="checks__counts num">
        {w.people(c.people)} · {w.roles(c.roles)} · <a href={KEY_ROLE_FILE} download>{w.download}</a>
      </span>
    )
  }
  if ('noReview' in c) {
    const w = t.softwareCounts
    return (
      <span className="checks__counts num">
        {w.software} {c.software} · {w.noReview}{' '}
        <span className={c.noReview > 0 ? 'checks__counts-warn' : undefined}>{c.noReview}</span> · {w.conditional} {c.conditional}
        {/* 원장에 없는 앱(03-flows 26 · 47 · R-301) — 기능이 켜졌던 해만. 판정 안 함만 주황 */}
        {c.apps !== undefined && c.undecided !== undefined && (
          <> · {w.apps} {c.apps} · {w.undecided} <span className={c.undecided > 0 ? 'checks__counts-warn' : undefined}>{c.undecided}</span></>
        )}
      </span>
    )
  }
  if ('completed' in c) {
    const w = t.trainingCounts
    return <span className="checks__counts num">{w.completed} {c.completed} · {w.missing} {c.missing}</span>
  }
  const w = t.accountCounts
  return (
    <span className="checks__counts num">
      {w.accounts} {c.accounts} · {w.adminOnly} {c.adminOnly} · {w.needsCheck}{' '}
      <span className={c.needsCheck > 0 ? 'checks__counts-warn' : undefined}>{c.needsCheck}</span>
    </span>
  )
}

/** 주요 직무자 명단 CSV(03-flows 26 "명단", 07-permissions "내려받기 지점") — 이 줄을 보는 사람과 같은 판정 */
const KEY_ROLE_FILE = '/api/directory/key-roles'

/** 대상 자산 줄을 채우는 업무인데 줄이 0개 — "대상 없음"(13-317 ③ · 리뷰 R-269) */
const nothingDue = (r: PeriodicCheckRowDto) => !r.done && r.items !== null && r.items.length === 0

/** 서버 OS 업데이트 줄(13-312 · 리뷰 R-264)인데 그 달 적용 기록이 없다 — 미완료일 때만 주황 "적용 기록 없음" */
const osMissing = (r: PeriodicCheckRowDto) => r.task === 'SERVER_OS_UPDATE' && !r.osUpdate && !r.done

/** 상태 뒤 지금의 건수(13-290 ④ · 리뷰 R-244) — 로그 점검 "원장에 없는 이메일 n", 숫자만 주황 */
function Note({ r, locale }: { r: PeriodicCheckRowDto; locale: string }) {
  if (!r.note) return null
  // 도입 소프트웨어 재검토(03-flows 47 · 13-359 ④ · R-301) — "원장에 없는 앱 n" 링크, 소프트웨어 목록 구획이 펼친 채 열린다
  if ('unlistedApps' in r.note) {
    return (
      <span className="checks__counts num">
        <Link href={softwareListHref(locale, { apps: 'open' })} className="checks__note-link">{t.notes.unlistedApps} {r.note.unlistedApps}</Link>
      </span>
    )
  }
  return <span className="checks__counts num">{t.notes.unknownEmails} <span className="checks__counts-warn">{r.note.unknownEmails}</span></span>
}

function State({ r, locale }: { r: PeriodicCheckRowDto; locale: string }) {
  return <><StateText r={r} /><Note r={r} locale={locale} /></>
}

function StateText({ r }: { r: PeriodicCheckRowDto }) {
  if (r.done) {
    // 보안시스템 정책 검토(13-314 · 리뷰 R-266) — "자산 n · 이상 있음 n", 뒤 숫자가 0 이 아니면 주황
    // 인터넷 접속 통제 확인(R-274)은 건수 줄 "단말 n · 단말 없음 k" 하나만(03-flows 26 "완료 줄")
    const ic = r.task === 'INTERNET_CONTROL_REVIEW' ? null : r.itemCounts
    return (
      <>
        {t.done(showDate(r.done.day), r.done.checker)}
        {r.done.via && <> <span className="tag tag--quiet" title={t.auto.title[r.done.via](showDate(r.done.day))}>{t.auto.tag}</span></>}
        {r.counts && <Counts c={r.counts} />}
        {ic && (
          <span className="checks__counts num">
            {t.securityCounts.assets} {ic.assets} · {t.securityCounts.issues} <span className={ic.issues > 0 ? 'checks__counts-warn' : undefined}>{ic.issues}</span>
          </span>
        )}
      </>
    )
  }
  // 보호설비 점검(13-317 ③) — 이번 분기에 주기가 돌아온 설비가 없음. 무채색, 완료 기록 없음
  if (nothingDue(r)) return <>{t.nothingDue}</>
  if (r.overdue) return <span className="checks__overdue">{t.overdue(showDate(r.deadline))}{osMissing(r) && ` · ${t.osUpdate.missing}`}</span>
  if (osMissing(r)) return <span className="checks__overdue">{t.osUpdate.missing}</span>
  return <>{common.reviewPending}</>
}

/** 완료 창의 자동 줄 — "적용 결과(자동) 이전 판 → 새 판 · 성공"(03-flows 26). 서버 OS 업데이트 줄만 */
function osLine(r: PeriodicCheckRowDto) {
  if (r.task !== 'SERVER_OS_UPDATE') return undefined
  const os = r.osUpdate
  return os
    ? { label: t.osUpdate.autoLabel, value: `${os.from} → ${os.to} · ${t.osUpdate.result[os.ok ? 'OK' : 'FAIL']}` }
    : { label: t.osUpdate.autoLabel, value: t.osUpdate.missing, warn: true }
}

/**
 * 인터넷 접속 통제 확인 완료 창의 자동 줄(03-flows 26 · R-274) — "대상 n명 · 단말 m대 · 단말 없음 k명". k ≥ 1 이면 k 만 주황이고 누르면 그 인원 목록이 펼쳐진다,
 * k = 0 이면 무채색 · 누를 수 없음(13-358 ③)
 */
function internetLine(r: PeriodicCheckRowDto, locale: string) {
  const c = r.internetLine
  if (!c) return undefined
  const w = t.internetLine
  const people = c.noDevice > 0 && c.missing.length > 0
    ? {
      caption: w.peopleCaption, head: w.peopleHead,
      rows: c.missing.map((p) => ({ key: p.personId, name: p.name, href: personHref(locale, p.personId), org: p.org ?? w.noOrg, reason: p.reason })),
    }
    : undefined
  return { value: w.head(c.people, c.devices), tail: { label: w.noDevice, value: w.people(c.noDevice), warn: c.noDevice > 0, ...(people ? { people } : {}) } }
}

/**
 * 외부자 보안 이행 점검 완료 창의 자동 줄(03-flows 26 · R-275) — "유효 계약 n건 · 일회 구매 m건 제외"(제외 기준은 title),
 * 확인일이 1년을 넘긴 계약이 있으면 " · 확인 1년 지남 k건"(k 만 주황)
 */
function vendorLine(r: PeriodicCheckRowDto) {
  const c = r.vendorTable
  if (!c) return undefined
  const w = t.vendorLine
  return {
    value: w.head(c.contracts, c.onetime), title: w.headTitle,
    ...(c.stale > 0 ? { tail: { label: w.stale, value: w.count(c.stale), warn: true } } : {}),
  }
}

/**
 * 외부자 보안 이행 점검 완료 창 표(03-flows 26 · R-275) — 결과 · 계약 수 · 목록, 줄 포함 · 일반 조항만 · 해당 없음 · 없음 · 기록 없음 · 합계.
 * "없음" · "기록 없음" 은 1 이상이면 숫자만 주황. 목록 칸은 결과마다 "보기 →"(새 창, 그 결과로 거른 계약 목록), 합계 줄은 비운다
 */
function vendorTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.vendorTable
  if (!c) return undefined
  const w = t.vendorTable
  const lines: [string, number, boolean][] = [
    ['INCLUDED', c.included, false], ['GENERAL', c.general, false], ['NOT_NEEDED', c.notNeeded, false],
    ['NONE', c.none, true], ['UNRECORDED', c.unrecorded, true],
  ]
  return {
    caption: w.caption,
    head: [w.result, w.count, w.list],
    rows: [
      ...lines.map(([k, n, warnable]) => ({ cells: [
        { parts: [{ text: w.rows[k]! }] },
        { parts: [{ text: String(n), warn: warnable && n > 0 }], mono: true },
        { parts: [{ text: w.view, href: contractListHref(locale, { security: k }), newTab: true }] },
      ] })),
      { cells: [{ parts: [{ text: w.total }] }, { parts: [{ text: String(c.contracts) }], mono: true }, { parts: [{ text: '' }] }] },
    ],
  }
}

/** 변경 이력 "작업 기록" — 그 분기, 작업 종류를 주면 그 종류만(03-flows 45 "변경 이력") */
function siteWorkHref(locale: string, period: string, kind?: string): string {
  // 기간은 작업일로 거른다(`quarter`) — 기록한 시각(시작일 · 종료일 칸)이 아니라 분기 검토가 센 것과 같은 기준
  const q = new URLSearchParams({ entity: 'site_work', quarter: period })
  if (kind) q.set('siteKind', kind)
  return `/${locale}/settings/changes?${q.toString()}`
}

/**
 * 보호구역 작업 기록 검토 완료 창 표(03-flows 26 · R-276) — 작업 종류 · 건수 · 외부 업체 · 목록, 줄 점검 · 부품 교체 · 설정 변경 · 설치 · 기타 · 합계.
 * 0건도 줄은 그대로, 주황 없음. 목록 칸은 종류마다 "보기 →"(새 창, 그 분기 · 그 종류의 변경 이력), 합계 줄은 비운다
 */
function siteWorkTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.siteWorkTable
  if (!c) return undefined
  const w = t.siteWorkTable
  return {
    caption: w.caption,
    head: [w.kind, w.count, w.vendor, w.list],
    rows: [
      ...SITE_WORK_KIND_ORDER.map((k) => ({ cells: [
        { parts: [{ text: CHANGE_ENUM_WORDS.SiteWorkKind![k]! }] },
        { parts: [{ text: String(c.byKind[k].count) }], mono: true },
        { parts: [{ text: String(c.byKind[k].vendor) }], mono: true },
        { parts: [{ text: w.view, href: siteWorkHref(locale, r.period, k), newTab: true }] },
      ] })),
      { cells: [
        { parts: [{ text: w.total }] }, { parts: [{ text: String(c.works) }], mono: true },
        { parts: [{ text: String(c.vendor) }], mono: true }, { parts: [{ text: '' }] },
      ] },
    ],
  }
}

/** 보호구역 작업 기록 검토 완료 창 자동 줄 "분기 작업 n건 · 외부 업체 m건"(무채색) */
function siteWorkLine(r: PeriodicCheckRowDto) {
  const c = r.siteWorkTable
  return c ? { value: t.siteWorkLine(c.works, c.vendor) } : undefined
}

const SITE_WORK_KIND_ORDER = ['INSPECT', 'PART', 'CONFIG', 'INSTALL', 'OTHER'] as const

/** 조치 필요 탭 — 종류를 주면 그 종류만(03-flows 46 "탭") */
/** 조치 필요 탭 주소(13-360 ④) — 종류별 "보기 →" 는 종류 + 그 반기의 탐지일 범위를 주소 조건으로 건다 */
function violationHref(locale: string, kind?: string, period?: string): string {
  const half = kind && period ? halfDays(period) : null
  return `/${locale}/violations${kind ? `?kind=${kind}${half ? `&from=${half.from}&to=${half.to}` : ''}` : ''}`
}

const VIOLATION_KIND_ORDER = ['ENDPOINT', 'CARRY_OVERDUE', 'LOAN_OVERDUE', 'PLEDGE_TRAINING'] as const

/**
 * 보안 위반 조치 검토 완료 창 표(03-flows 26 "보안 위반 조치 검토 줄" · R-277) — 종류 · 탐지 · 조치 · 미조치 · 목록, 줄 넷 · 합계.
 * 0건도 줄은 그대로, 미조치가 1 이상이면 숫자만 주황. 목록 칸은 종류마다 "보기 →"(새 창, 그 종류의 조치 필요 탭), 합계 줄은 비운다
 */
function violationTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.violationTable
  if (!c) return undefined
  const w = t.violationTable
  const num = (n: number, warn = false) => ({ parts: [{ text: String(n), ...(warn && n > 0 ? { warn: true } : {}) }], mono: true })
  const sum = (f: (x: { detected: number; acted: number }) => number) => Object.values(c.violations).reduce((s, x) => s + f(x), 0)
  return {
    caption: w.caption,
    head: [w.kind, w.detected, w.acted, w.open, w.list],
    rows: [
      ...VIOLATION_KIND_ORDER.map((k) => {
        const x = c.violations[k]
        return { cells: [
          { parts: [{ text: w.kinds[k]! }] }, num(x.detected), num(x.acted), num(x.detected - x.acted, true),
          { parts: [{ text: w.view, href: violationHref(locale, k, r.period), newTab: true }] },
        ] }
      }),
      { cells: [
        { parts: [{ text: w.total }] }, num(sum((x) => x.detected)), num(sum((x) => x.acted)), num(sum((x) => x.detected - x.acted), true), { parts: [{ text: '' }] },
      ] },
    ],
  }
}

/** 보안 위반 조치 검토 완료 창 자동 줄 "반기 탐지 n건 · 미조치 m건"(무채색) */
function violationLine(r: PeriodicCheckRowDto) {
  const c = r.violationTable
  if (!c) return undefined
  const all = Object.values(c.violations)
  return { value: t.violationLine(all.reduce((s, x) => s + x.detected, 0), all.reduce((s, x) => s + x.detected - x.acted, 0)) }
}

/**
 * 사고 대응 모의훈련 완료 창 표(03-flows 26 "사고 대응 모의훈련 줄" · R-289) — 종류 · 신고 시각 · 판정 시각 · 걸린 시간 · 확인 항목 n / m, 신고 순.
 * 판정 전이면 판정 칸 셋 "—". 확인 항목이 덜 끝난 줄은 n / m 만 주황. 0건이면 표 대신 주황 한 줄(`drillLine`)
 */
function drillTable(r: PeriodicCheckRowDto) {
  const c = r.drillTable
  if (!c || c.drills === 0) return undefined
  const w = t.drillTable
  // 날짜 · 시각은 본문 글꼴(고정폭은 식별자 전용, design-system)
  const at = (v: string) => ({ parts: [{ text: showDate(v, { time: true }) }] })
  const none = { parts: [{ text: '—' }] }
  return {
    caption: w.caption,
    head: [w.kind, w.reported, w.judged, w.took, w.checks],
    rows: c.rows.map((x) => ({ cells: [
      { parts: [{ text: common.incidentKind[x.kind] ?? x.kind }] },
      at(x.reportedAt),
      x.judgedAt ? at(x.judgedAt) : none,
      x.judgedAt ? { parts: [{ text: elapsedText(elapsedMinutes(new Date(x.reportedAt), new Date(x.judgedAt))) }] } : none,
      x.checksDone !== null && x.checksTotal !== null
        ? { parts: [{ text: `${x.checksDone} / ${x.checksTotal}`, ...(x.checksDone < x.checksTotal ? { warn: true } : {}) }], mono: true }
        : none,
    ] })),
  }
}

/** 사고 대응 모의훈련 0건 — 표 대신 주황 한 줄 "올해 훈련 기록 없음"(03-flows 26) */
function drillLine(r: PeriodicCheckRowDto) {
  const c = r.drillTable
  return c && c.drills === 0 ? { value: t.drillTable.none, warn: true } : undefined
}

/** 완료 창의 자동 표 — 공개 서버 점검 줄만(03-flows 26 "공개 서버 점검 줄"). 관리 · DB 포트 칸만 주황 */
/** 설치 위치 현행화 완료 창 표(03-flows 26, 13-316 · 리뷰 R-268) — 위치 · 보호구역 · 대수, 마지막 줄 "위치 미지정 n"(n ≥ 1 이면 주황) */
function locationTable(r: PeriodicCheckRowDto, locale: string) {
  const l = r.locationTable
  if (!l) return undefined
  const w = t.locationTable
  const zone = (z: boolean | null) => (z === null ? w.needsCheck : z ? w.zoneTag : '—')
  return {
    caption: w.caption,
    head: [w.location, w.zone, w.count],
    rows: [
      ...l.locations.map((x) => ({ cells: [{ parts: [{ text: x.name }] }, { parts: [{ text: zone(x.protectedZone) }] }, { parts: [{ text: String(x.count) }], mono: true }] })),
      // n ≥ 1 이면 위치 미지정으로 거른 자산 목록 링크(03-flows 26 · 디자인 합의 6절 3)
      { cells: [
        { parts: [{ text: w.unassigned, warn: l.unassigned > 0, ...(l.unassigned > 0 ? { href: assetListHref(locale, { location: 'none' }) } : {}) }] },
        { parts: [{ text: '' }] },
        { parts: [{ text: String(l.unassigned), warn: l.unassigned > 0 }], mono: true },
      ] },
    ],
  }
}

/**
 * 비인가 무선 점검 완료 창 표(03-flows 26 "무선 AP · 비인가 무선 점검 줄", 13-320 · 리뷰 R-272) — 구분 · 등록 AP · 약한 설정, 줄 업무 · 외부인 · 합계.
 * 약한 설정이 1 이상이면 숫자만 주황이고 "표시: 약한 설정" 으로 거른 자산 목록(새 창)
 */
function wirelessTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.wirelessTable
  if (!c) return undefined
  const w = t.wirelessTable
  const weakHref = assetListHref(locale, { mark: 'weak' })
  const row = (name: string, aps: number, weak: number) => ({ cells: [
    { parts: [{ text: name }] },
    { parts: [{ text: String(aps) }], mono: true },
    { parts: [{ text: String(weak), ...(weak > 0 ? { warn: true, href: weakHref, newTab: true } : {}) }], mono: true },
  ] })
  return {
    caption: w.caption,
    head: [w.kind, w.aps, w.weak],
    rows: [row(w.work, c.workAps, c.workWeak), row(w.guest, c.guestAps, c.guestWeak), row(w.total, c.aps, c.weak)],
  }
}

/**
 * 업무환경 보안 점검 완료 창 표(03-flows 26 "업무환경 보안 점검 줄" · 13-321 · R-273) — 공용 PC · 복합기 · 그 밖 · 합계 × 대수(· 미수집 · 미준수).
 * 미수집 · 미준수는 PC 관리 프로그램 연동 설치처만 열을 그리고 PC · 합계 줄에만 값. 미준수 1 이상은 "공용 · 보안 미준수" 목록(새 창),
 * 미수집은 거를 필터 값이 없어 주황 숫자만
 */
function workplaceTable(r: PeriodicCheckRowDto, locale: string) {
  const c = r.workplaceTable
  if (!c) return undefined
  const w = t.workplaceTable
  const secured = c.uncollected !== null && c.noncompliant !== null
  const failHref = assetListHref(locale, { holderId: SHARED_HOLDER, security: 'fail' })
  const num = (n: number) => ({ parts: [{ text: String(n) }], mono: true })
  const dash = { parts: [{ text: '—' }] }
  const sec = (uncollected: number, noncompliant: number) => [
    { parts: [{ text: String(uncollected), ...(uncollected > 0 ? { warn: true } : {}) }], mono: true },
    { parts: [{ text: String(noncompliant), ...(noncompliant > 0 ? { warn: true, href: failHref, newTab: true } : {}) }], mono: true },
  ]
  const row = (name: string, n: number, pcRow: boolean) => ({ cells: [
    { parts: [{ text: name }] }, num(n),
    ...(secured ? (pcRow ? sec(c.uncollected!, c.noncompliant!) : [dash, dash]) : []),
  ] })
  return {
    caption: w.caption,
    head: [w.kind, w.count, ...(secured ? [w.uncollected, w.noncompliant] : [])],
    rows: [row(w.pc, c.pcs, true), row(w.printer, c.printers, false), row(w.other, c.others, false), row(w.total, c.devices, true)],
  }
}

function publicTable(r: PeriodicCheckRowDto) {
  const p = r.publicServers
  if (!p) return undefined
  const w = t.publicTable
  return {
    caption: w.caption,
    head: [w.asset, w.address, w.ports, w.at],
    rows: p.rows.map((x) => ({
      cells: [
        { parts: [{ text: x.asset }] },
        { parts: [{ text: x.address ?? '—' }], mono: true },
        x.ports.length > 0
          ? { parts: x.ports.map((port) => ({ text: portsText([port], publicText.allPorts), warn: isWidePort(port) })), sep: ', ' }
          : { parts: [{ text: publicText.noPorts }] },
        { parts: [{ text: showDate(x.at, { time: false }) }], mono: true },
      ],
    })),
    more: p.more > 0 ? w.more(p.more) : undefined,
  }
}

/**
 * 직무 분리 보완 검토 완료 창(03-flows 26 "직무 분리 보완 검토 줄", 13-318 · 리뷰 R-270) — 동작 종류 · 건수, 자기 요청 처리 1건 이상이면 숫자만 주황.
 * 최고 관리자가 둘 이상이면 처리자 열 — 처리자마다 한 줄, 0건 종류는 "—" 한 줄. "보기 →" 링크는 질문 R270-1 답 뒤(05-questions 46)
 */
function segTable(r: PeriodicCheckRowDto, locale: string) {
  const s = r.segregation
  if (!s) return undefined
  const w = t.segregation
  const many = s.counts.superadmins >= 2
  const warnOf = (kind: string, n: number) => kind === 'SELF_REQUEST' && n > 0
  const days = halfDays(r.period)
  // "보기 →"(13-356 ①) — 종류마다 그 기록이 남는 화면을 새 창으로. 종류의 첫 줄에만
  const link = (kind: SegKind) => ({ parts: [{ text: `${w.view} →`, href: segregationHref(locale, kind, days), newTab: true }] })
  const rows = SEG_KINDS.flatMap((kind) => {
    const n = s.counts.kinds[kind]
    if (!many) return [{ cells: [{ parts: [{ text: w.kind[kind] }] }, { parts: [{ text: String(n), warn: warnOf(kind, n) }], mono: true }, link(kind)] }]
    const mine = s.counts.byActor.filter((a) => a.kind === kind)
    if (mine.length === 0) return [{ cells: [{ parts: [{ text: w.kind[kind] }] }, { parts: [{ text: '—' }] }, { parts: [{ text: '0' }], mono: true }, link(kind)] }]
    return mine.map((a, i) => ({ cells: [
      { parts: [{ text: w.kind[kind] }] },
      { parts: [{ text: s.actors[a.actor ?? ''] ?? '—' }] },
      { parts: [{ text: String(a.count), warn: warnOf(kind, a.count) }], mono: true },
      i === 0 ? link(kind) : { parts: [{ text: '' }] },
    ] }))
  })
  return { caption: w.caption, head: many ? [w.kindHead, w.actorHead, w.countHead, w.listHead] : [w.kindHead, w.countHead, w.listHead], rows }
}

/**
 * 직무 분리 보완 검토 "보기 →" 가 갈 곳(13-356 ①) — 폐기 → 폐기 목록(기간 필터), 권한 변경 → 권한 변경 기록(주소의 기간 · 작업 조건),
 * 나머지 → 변경 이력(대상 종류 · 기간 필터 + 주소의 작업 조건)
 */
function segregationHref(locale: string, kind: SegKind, days: { from: string; to: string } | null): string {
  const range: Record<string, string> = days ? { from: days.from, to: days.to } : {}
  const qs = (o: Record<string, string>) => new URLSearchParams(o).toString()
  if (kind === 'DISPOSE') return `/${locale}/disposed?${qs(range)}`
  if (kind === 'PERMISSION') return `/${locale}/admin/log?${qs({ work: 'PERMISSION', ...range })}`
  const work = CHANGE_WORKS[kind]
  const entity: Record<string, string> = work.entity ? { entity: work.entity } : {}
  return `/${locale}/settings/changes?${qs({ ...entity, ...range, work: kind })}`
}

/** 업무 줄 하나 — 위 표와 "완료 n건" 안의 표가 같이 쓴다 */
function Row({ r, locale, today, me }: { r: PeriodicCheckRowDto; locale: string; today: string; me: string }) {
  const name = t.task[r.task]
  const link = hrefOf(locale, r.task, r.period)
  return (
    <tr className="checks__row" data-task={r.task}>
      <th scope="row" className="checks__task" title={t.taskTitle[r.task]}>{name}</th>
      <td className="checks__period num">{r.periodLabel}</td>
      <td className="checks__state"><State r={r} locale={locale} /></td>
      <td className="checks__act">
        {link && (
          <Link href={link} className="checks__link">{t.link[r.task as keyof typeof t.link]} →</Link>
        )}
        {!r.done && !nothingDue(r) && (
          <CheckRecord
            label={t.open} buttonClass="btn btn--sm checks__open"
            title={t.dialogTitle(name, r.periodLabel)} today={today} me={me}
            url={r.task === 'LOG_REVIEW' ? '/api/ip-guard/log-review' : '/api/settings/checks'}
            body={r.task === 'LOG_REVIEW' ? undefined : { task: r.task, period: r.period }}
            autoLine={osLine(r) ?? internetLine(r, locale) ?? vendorLine(r) ?? siteWorkLine(r) ?? violationLine(r) ?? drillLine(r)}
            autoText={r.segregation?.line}
            autoTable={publicTable(r) ?? locationTable(r, locale) ?? wirelessTable(r, locale) ?? workplaceTable(r, locale) ?? vendorTable(r, locale) ?? siteWorkTable(r, locale) ?? violationTable(r, locale) ?? drillTable(r) ?? segTable(r, locale)}
            lockIssue={drillLine(r) ? t.drillTable.locked : undefined}
            memoLabel={r.task === 'INCIDENT_DRILL_REVIEW' ? t.drillMemoLabel : undefined}
            resultWords={r.task === 'WORKPLACE_REVIEW' ? t.workplaceResult : r.task === 'SITE_WORK_REVIEW' ? t.siteWorkResult : undefined}
            reviewer={r.segregation ? {
              source: PICK_ASSIGNABLE,
              value: r.segregation.reviewer && { id: r.segregation.reviewer.id, name: r.segregation.reviewer.name, orgName: r.segregation.reviewer.org, status: r.segregation.reviewer.status },
              me: r.segregation.me,
            } : undefined}
            itemTable={r.items ? {
              rows: r.items,
              ...(r.task === 'PROTECTIVE_EQUIPMENT_REVIEW' ? { caption: t.protectiveTable.caption } : {}),
              ...(r.task === 'INTERNET_CONTROL_REVIEW' ? { caption: t.internetTable.caption, nameHead: t.internetTable.asset, kindHead: t.internetTable.reason } : {}),
            } : undefined}
            fileLink={r.task === 'KEY_ROLE_REVIEW' ? { label: t.keyRoleCounts.download, href: KEY_ROLE_FILE } : undefined}
          />
        )}
      </td>
    </tr>
  )
}

export default async function PeriodicChecksPage(props: { params: Promise<{ locale: string }> }) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const [{ rows, noTarget }, me] = await Promise.all([orNotFound(listPeriodicChecks(ctx)), myAccount(ctx.userId)])
  const today = kstToday()
  const who = me?.name || '—'
  // 기한 지남 → 미완료 → 완료(안정 정렬 — 같은 무리 안은 업무 순서 그대로)
  const groups = CHECK_CYCLES.map((c) => {
    const mine = rows.filter((r) => r.cycle === c).sort((a, b) => checkRowRank(a) - checkRowRank(b))
    return { cycle: c, open: mine.filter((r) => !r.done), done: mine.filter((r) => r.done), none: noTarget.filter((n) => n.cycle === c) }
  }).filter((g) => g.open.length + g.done.length + g.none.length > 0)

  return (
    <section className="checks">
      {/* 묶음 메뉴의 탭 줄 — 목록은 core 가 번호대로 모은다(rulebook 04-ui "묶음 메뉴") */}
      <Tabs items={tabsOf(ctx, '/settings/checks')} current="/settings/checks" locale={locale} />
      <PageHead title={t.title} />
      <table className="checks__table">
        {/* 칸 폭은 colgroup 하나로 — "완료 n건" 안의 표가 같은 폭을 써서 칸이 줄을 맞춘다 */}
        <colgroup><col /><col className="checks__c2" /><col className="checks__c3" /><col className="checks__c4" /></colgroup>
        <thead>
          <tr>
            <th scope="col">{t.colTask}</th>
            <th scope="col">{t.colPeriod}</th>
            <th scope="col">{t.colState}</th>
            <th scope="col"><span className="sr-only">{t.colAction}</span></th>
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.cycle} data-cycle={g.cycle}>
            <tr className="checks__group"><th scope="colgroup" colSpan={4}>{t.cycle[g.cycle]}</th></tr>
            {g.open.map((r) => <Row key={r.task} r={r} locale={locale} today={today} me={who} />)}
            {/* 완료한 줄은 접는다(13-326 ②) — 펼치면 같은 꼴의 줄. details 라 접힌 채로도 페이지 찾기에 걸린다 */}
            {g.done.length > 0 && (
              <tr className="checks__fold checks__fold--done">
                <td colSpan={4}>
                  <details>
                    <summary>{t.foldDone(g.done.length)}</summary>
                    <table className="checks__table checks__table--inner">
                      <colgroup><col /><col className="checks__c2" /><col className="checks__c3" /><col className="checks__c4" /></colgroup>
                      <tbody>{g.done.map((r) => <Row key={r.task} r={r} locale={locale} today={today} me={who} />)}</tbody>
                    </table>
                  </details>
                </td>
              </tr>
            )}
            {/* 대상이 없는 업무(13-326 ①) — 줄 없이 이름 · 사유만. 버튼 · 링크 없음 */}
            {g.none.length > 0 && (
              <tr className="checks__fold checks__fold--none">
                <td colSpan={4}>
                  <details>
                    <summary>{t.foldNoTarget(g.none.length)}</summary>
                    <ul className="checks__none">
                      {g.none.map((n) => <li key={n.task} data-task={n.task}>{t.task[n.task]} · {n.reason === 'NEXT_PERIOD' ? t.noTargetNext : t.noTarget[n.task]}</li>)}
                    </ul>
                  </details>
                </td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
    </section>
  )
}

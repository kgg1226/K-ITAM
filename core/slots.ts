// 코어가 모듈을 아는 유일한 지점. 다른 core 파일은 modules 를 import 하지 않는다.
import type { ReactNode } from 'react'
import type { Prisma } from '@prisma/client'
import { slots } from '@/modules'
import type { Ctx } from '@/core/domain/auth/ctx'
import { sortFields, type FieldSpec } from '@/core/domain/auth/visibility'
import {
  canAssignNotification, canEditCompany, canManagePermissions, canOpenAdminSettings, canReadChangeLog, canReadCompany, canSeeLoginLog, canSeePeriodicChecks, canReadAsset, isSuperadmin,
  canReadNotifySettings,
} from '@/core/domain/auth/policy'
import type { NavIcon, NavMatch } from '@/core/domain/nav'
import { SEARCH_LIMIT, normalizeSearch } from '@/core/domain/search'
import { errFields, log } from '@/core/infra/log'
import { Invalid } from '@/core/domain/errors'
import { isFeatureOn, type FeatureId } from '@/core/domain/features'
import { CHECK_TASKS, type CheckTask } from '@/core/domain/periodic-check'
import {
  checkDefOf, checkFeatureOf, type CheckCounts, type CheckSlot, type CountedCheck, type DoneCheck, type ItemizedCheck, type NotedCheck,
  type PeopleCheck, type TargetedCheck,
} from '@/core/domain/check-defs'
import type { TodayItem, TodayZone } from '@/core/domain/today'
import type { IntegrationStatus } from '@/core/domain/integration'
import { START_ORDER, nextStartStep } from '@/core/domain/start-order'
import { buildTasks, type TaskStepView, type TaskView } from '@/core/domain/task-guide'
import { cloudText, endpointText, releaseText, settingsText, taskGuideText } from '@/core/locales/ko'

/** 업무 정의(`core/domain/check-defs.ts`)에서 그 갈래를 쓰는 업무 — 순서는 `CHECK_TASKS` 순 */
const tasksWithSlot = <T extends CheckTask>(slot: CheckSlot) => CHECK_TASKS.filter((t): t is T => checkDefOf(t).slots.includes(slot))

export type { CheckCounts, CountedCheck, DoneCheck, ItemizedCheck, NotedCheck, PeopleCheck, TargetedCheck }

export type NavItem = {
  label: string
  href: string
  order: number
  /**
   * 이 메뉴를 볼 수 있는지. 비우면 전사 공개다.
   * **`policy.ts` 의 `can*` 함수를 그대로 꽂는다** — 역할을 여기서 읽지 않는다.
   * 나중에 커스텀 권한으로 가도 이 줄은 그대로다(07-permissions "앞으로").
   */
  can?: (ctx: Ctx) => boolean
  /**
   * 상위 메뉴의 `href`. 적으면 **사이드바에 올라가지 않고 그 화면의 탭이 된다.**
   * 같은 테이블을 보거나 한 흐름에서 이어지는 화면을 묶는다(rulebook 04-ui).
   * URL 은 그대로 둔다 — 북마크·공유·알림 본문의 링크가 살아 있어야 한다.
   */
  group?: string
  /** 탭으로 보일 때의 이름. 비우면 `label` — 사이드바 이름과 탭 이름이 다를 때만 적는다(비용·계약 → 월별 비용). */
  tab?: string
  /** 사이드바 · 프로필 메뉴의 그림(화면 시안 v1.6). 그림은 core 가 그린다 — 모듈은 이름만 고른다. */
  icon?: NavIcon
  /**
   * 그 탭에서 저장할 수 있는가. 볼 수는 있으나(`can`) 이것이 거짓이면 탭에 **"조회" 꼬리표**를 단다(screens.md "관리자 설정",
   * 단계 U-6). 비우면 꼬리표를 달지 않는다. `policy.ts` 의 `can*` 을 꽂는다.
   */
  edit?: (ctx: Ctx) => boolean
  /**
   * 이 메뉴 아래에 있으나 **화면 제목이 메뉴 이름과 다른 화면**(분실 처리 아래 분실 신고). 상단 경로의 끝을 이 이름으로
   * 바꾼다(rulebook 04-ui "지금 위치"). 사이드바 · 탭에는 올라가지 않는다. 볼 수 있는지는 메뉴의 `can` 이 아니라
   * 그 화면이 정한다 — 메뉴를 못 봐도 화면에 들어올 수 있으면(자기 자산 신고) 경로는 보여야 한다.
   */
  pages?: readonly { href: string; label: string }[]
  /**
   * 이 줄이 속한 **기능**(03-flows 37, 04-architecture `feature`). 비우면 모듈의 `slot.feature`, core 의 줄은 기본 묶음이다.
   * 꺼진 기능의 줄은 모음 함수가 뺀다
   */
  feature?: FeatureId
}

/**
 * 스케줄 작업. **모듈이 자기 작업을 선언한다** — core 가 모듈을 import 할 수는
 * 없으므로(규칙 4) navs 와 같은 방식으로 여기 모은다.
 */
export type Job = {
  /** 잠금 열쇠이자 로그에 남는 이름. */
  name: string
  /** 5칸 cron. 한국 시각으로 읽는다. */
  cron: string
  run: () => Promise<unknown>
  /**
   * **보관 기간 정리 작업**(05-operations "보관 기간 정리 작업" 표). 기능이 꺼져 있어도 돈다(03-decisions 13-345) — 꺼진 동안
   * 보관 기간을 넘긴 데이터가 남지 않게. `tests/arch/jobs.test.ts` 가 그 표와 맞댄다
   */
  purge?: true
  /**
   * 이 줄이 속한 **기능**(03-flows 37, 04-architecture `feature`). 비우면 모듈의 `slot.feature`, core 의 줄은 기본 묶음이다.
   * 꺼진 기능의 줄은 모음 함수가 뺀다
   */
  feature?: FeatureId
}

export type Slot = {
  id: string
  layer: 0 | 1 | 2 | 3
  /**
   * 이 모듈의 등록이 속한 **기능**(03-flows 37, 03-decisions 13-339 · 13-341 · 리뷰 R-287, 04-architecture `feature`).
   * 메뉴 · 작업 · 조각 · 자산 동작 · 설정 검색 · 전체 검색 줄의 기본값이고, 줄마다 `feature` 로 바꿀 수 있다
   */
  feature: FeatureId
  /** 화면이 여러 개인 모듈은 여기에 여러 줄을 적는다. */
  navs?: NavItem[]
  /** 날마다 도는 일이 있는 모듈은 여기에 적는다. */
  jobs?: Job[]
  /**
   * 자산 상세에 둘 동작. 위 층 모듈의 동작(분실 신고 등)을 자산 화면(lifecycle, 층 1)에 두려면
   * 자산 화면이 그 모듈을 알아야 해서 규칙 3 에 걸린다. 탭처럼 core 가 모아 준다(rulebook 04-ui).
   */
  assetActions?: AssetAction[]
  /**
   * 자산 상세 "라이프사이클" 축에 올릴 이 모듈의 날(04-architecture `assetDays`, 03-decisions 13-252). 자산 화면(lifecycle, 층 1)은
   * core 의 `assetDaysOf` 만 부르고 이 모듈을 모른다 — 동작(`assetActions`)과 같은 방식
   */
  assetDays?: AssetDaysLoader
  /**
   * 다른 모듈 화면에 끼울 **화면 조각**(04-architecture "모듈이 core 에 맡기는 것"). 아래 층 화면이 위 층 모듈을
   * import 하지 않고 core 의 `panelsOf` 로 받는다 — 탭 · 자산 동작과 같은 방식이다.
   */
  panels?: Panel[]
  /**
   * 대시보드 "오늘 할 일" 항목(03-decisions 13-376 · 리뷰 R-308). 구역 · 순서 · 권한 · 기능 · 지연 로더로 등록하고, core 가 구역 둘
   * (조치 필요 · 확인 필요)과 카드 맨 아래 외부 연동 오류 한 줄로 모아 그린다 — 모듈은 값만 돌려준다
   */
  today?: TodayEntry[]
  /**
   * 외부 연동 상태 읽기(03-decisions 13-383 ⑤ · 리뷰 R-314, 04-architecture `integrations`). 연결마다 읽기 함수 하나를 등록하고,
   * 설정 화면과 대시보드 외부 연동 오류 표시가 같은 값(`IntegrationStatus`)을 읽는다. 모음 함수는 `integrationsOf`
   */
  integrations?: IntegrationEntry[]
  /**
   * CSV 가져오기 종류(03-decisions 13-387 · 리뷰 R-322, flows/integrity 14-0). 가져오기 화면(`/import`, integrity)이 모음 함수 `importsOf` 로
   * 받아 종류 선택과 종류 화면을 그린다 — 가져오기 화면은 다른 모듈을 import 하지 않는다
   */
  imports?: ImportEntry[]
  /**
   * 시작 순서 · 업무 안내의 단계(04-architecture-slots `guideSteps`, 03-decisions 13-396 · 리뷰 R-342). 순서는 core 의 목록
   * (`core/domain/start-order.ts`)이 정하고, 모듈은 자기 화면의 단계만 등록한다. 모음 함수는 `startOrderOf`
   */
  guideSteps?: GuideStep[]
  /** 설정 검색에 오를 항목. 권한이 없으면 `can` 이 걸러 목록에도 결과에도 없다 */
  settings?: SettingItem[]
  /** 이 모듈이 가진 정보의 공개 범위 선언(`modules/<이름>/visibility.ts`). 열쇠는 모듈끼리 겹치지 않는다 */
  visibility?: FieldSpec[]
  /** 사람들이 관리 책임자로 맡은 객체. **여러 사람 단위로** 받는다(05-questions U2-2) */
  managedBy?: ManagedByLoader
  /**
   * 업체 이름 제안(04-architecture `vendorNames`, 03-flows 45 · 리뷰 R-276) — 계약에 등록된 업체 이름. 그 계약을 볼 수 없는 사람에게는 빈 목록.
   * 값은 지연 로더 — `slot.ts` 가 service 를 정적으로 들이지 않게. 한 모듈(cost)만
   */
  vendorNames?: () => Promise<(ctx: Ctx) => Promise<string[]>>
  /** 전체 검색에 오를 객체 찾기(04-architecture `search`, 단계 U-10). 자기 목록 화면과 같은 조회 권한 · 공개 범위로 거른다 */
  search?: SearchSource[]
  /**
   * **만든 뒤 같은 트랜잭션에서 잇는 일**(04-architecture `onCreate`, 03-decisions 13-93). 아래 층 모듈이 그 표에 한 줄을 만들 때
   * 이 모듈이 같은 트랜잭션에서 자기 표에 이어 쓴다. 값은 **지연 로더** — `slot.ts` 가 service 를 정적으로 들이지 않게
   * (`onCreate: { job_role: async () => (await import('./hooks')).onJobRoleCreate }`).
   */
  onCreate?: Partial<Record<CreateTable, () => Promise<CreateHook>>>
  /**
   * **정기 점검 완료 때 함께 남길 건수**(04-architecture `checkCounts`, 03-flows 26, 03-decisions 13-259). 정기 점검(core)이 저장
   * 트랜잭션 안에서 부른다 — 건수와 완료 기록이 한 경계다. 값은 **지연 로더**(`onCreate` 와 같은 방식). 한 업무에 한 모듈만 건다.
   */
  checkCounts?: Partial<Record<CountedCheck, () => Promise<CheckCounter>>>
  /**
   * **정기 점검 업무의 대상이 있는가**(04-architecture `checkTargets`, 03-flows 26 "대상 없음", 03-decisions 13-326 ① · 리뷰 R-278).
   * 없으면 정기 점검(core)이 그 줄을 그리지 않고 "대상 없음 n건" 에 모은다. 값은 **지연 로더**. 한 업무에 한 모듈만 건다.
   */
  checkTargets?: Partial<Record<TargetedCheck, () => Promise<CheckTargetProbe>>>
  /**
   * **정기 점검 줄 상태 뒤에 붙일 건수**(04-architecture `checkNotes`, 03-decisions 13-290 ④ · 리뷰 R-244). 등록의 기능이 꺼져 있으면 부르지 않는다.
   * 값은 **지연 로더**. 한 업무에 한 모듈만 건다.
   */
  checkNotes?: Partial<Record<NotedCheck, () => Promise<CheckNoteProbe>>>
  /**
   * **정기 점검 완료 창에 미리 채울 대상 자산 줄**(04-architecture `checkItems`, 03-decisions 13-314 · 리뷰 R-266). 정기 점검(core)이
   * 화면 표와 저장 때 맞춤에 쓴다. 값은 **지연 로더**. 한 업무에 한 모듈만 건다.
   */
  checkItems?: Partial<Record<ItemizedCheck, () => Promise<CheckItemLoader>>>
  /**
   * **정기 점검 완료 기록과 같은 트랜잭션에서 잇는 일**(04-architecture `checkDone`, 03-decisions 13-317 · 리뷰 R-269). 정기 점검(core)이
   * `periodic_check` 한 줄을 만든 뒤 같은 `tx` 로 부른다. 값은 **지연 로더**. 한 업무에 한 모듈까지.
   */
  checkDone?: Partial<Record<DoneCheck, () => Promise<CheckDoneHook>>>
  /**
   * **정기 점검 완료 창에 펼칠 사람 줄**(04-architecture `checkPeople`, 03-decisions 13-358 · 리뷰 R-274). 화면용이라 기록에 남기지 않는다.
   * 값은 **지연 로더**. 한 업무에 한 모듈까지.
   */
  checkPeople?: Partial<Record<PeopleCheck, () => Promise<CheckPeopleLoader>>>
}

/** 상태 뒤에 건수를 붙이는 정기 점검 업무 — **core 가 정한 이름만**(13-290 ④). 늘릴 때 업무 정의의 `slots` · 04-architecture · locales `checks.notes` 에 먼저 적는다 */
export const NOTED_CHECKS: readonly NotedCheck[] = tasksWithSlot<NotedCheck>('notes')
/** 업무마다 붙이는 건수의 모양 */
export type CheckNotes = {
  /** 로그 점검 — 자동 수집에서 처음 보인 지 30일 넘은 원장에 없는 이메일 수(13-290 ④) */
  LOG_REVIEW: { unknownEmails: number }
  /** 도입 소프트웨어 재검토 — 판정 안 한 원장에 없는 앱 수(03-flows 47 · 13-359 ④). 화면은 소프트웨어 목록 구획으로 가는 링크 */
  SOFTWARE_REVIEW: { unlistedApps: number }
}
/** 보일 것이 없으면 null. 모듈 안 기능(`slot.feature` 와 다를 때)이 꺼졌는지는 받은 `ctx.features` 로 모듈이 본다 */
export type CheckNoteProbe = (ctx: Ctx) => Promise<CheckNotes[NotedCheck] | null>

/** 대상이 없으면 줄을 숨기는 정기 점검 업무 — **core 가 정한 이름만**(13-326 ①). 늘릴 때 업무 정의의 `target` · 04-architecture · locales `checks.noTarget` 에 먼저 적는다 */
export const TARGETED_CHECKS: readonly TargetedCheck[] = CHECK_TASKS.filter((t): t is TargetedCheck => checkDefOf(t).target)

/** 대상이 있는가 — 있고 없음만 돌려준다(건수 · 이름은 싣지 않는다) */
export type CheckTargetProbe = () => Promise<boolean>

/** 완료 창에 대상 자산 줄을 미리 채우고 자산마다의 결과를 남기는 정기 점검 업무(04-architecture `checkItems`, 13-314 · 리뷰 R-266) */
export const ITEMIZED_CHECKS: readonly ItemizedCheck[] = tasksWithSlot<ItemizedCheck>('items')

/**
 * 대상 자산 한 줄 — 자산번호 · 이름은 그 시점 값. `kind` · `kindTitle` 은 완료 창 종류 칸과 그 title(보호설비 점검의 종류 · 인터넷 접속 통제 확인의 대상 이유, 13-317 · 13-322).
 * `user` 는 완료 창 사용자 칸(인터넷 접속 통제 확인만, 13-322 · 리뷰 R-274) — 화면용이라 기록에 남기지 않는다.
 * 줄이 0개면 화면이 "대상 없음" 으로 두고 완료 기록을 받지 않는다(03-flows 26 "보호설비 점검 줄")
 */
export type CheckItem = { assetId: string; assetNo: string; name: string; kind?: string; kindTitle?: string; user?: string }

/**
 * 대상 자산 줄 읽기 — **받은 `tx` 로만 읽는다**(저장 때 같은 트랜잭션에서 다시 읽는다). `today` 는 한국 날짜(주기가 돌아온 설비를 가르는 기준).
 * 권한 판정은 정기 점검이 먼저 한다(최고 관리자)
 */
export type CheckItemLoader = (tx: Prisma.TransactionClient, today: string) => Promise<CheckItem[]>

/** 완료 창에 사람 줄을 펼치는 정기 점검 업무(04-architecture `checkPeople`, 13-358) — **core 가 정한 이름만**. 늘릴 때 업무 정의의 `slots` 와 04-architecture 에 먼저 적는다 */
export const PEOPLE_CHECKS: readonly PeopleCheck[] = tasksWithSlot<PeopleCheck>('people')
/** 펼침 목록 한 줄 — 이름 · 조직은 그 시점 값, `reason` 은 대상 이유 글(회색 태그). 조직 순 → 이름 순으로 돌려준다 */
export type CheckPerson = { personId: string; name: string; org: string | null; reason: string }
/** 사람 줄 읽기 — **받은 `tx` 로만 읽는다**. 권한 판정은 정기 점검이 먼저 한다(최고 관리자) */
export type CheckPeopleLoader = (tx: Prisma.TransactionClient) => Promise<CheckPerson[]>

/** 완료 기록과 같은 트랜잭션에서 모듈이 잇는 일이 있는 업무(04-architecture `checkDone`) — **core 가 정한 이름만**. 늘릴 때 업무 정의의 `slots` 와 04-architecture 에 먼저 적는다 */
export const DONE_CHECKS: readonly DoneCheck[] = tasksWithSlot<DoneCheck>('done')

/** 완료 뒤 잇는 일 — **받은 `tx` 로만 쓴다**(`tests/arch/hooks.test.ts`). `items` 는 저장한 대상 자산 줄, `day` 는 완료일(한국 날짜). 던지면 완료 기록도 되돌아간다 */
export type CheckDoneHook = (tx: Prisma.TransactionClient, items: readonly CheckItem[], day: string) => Promise<void>

/**
 * 완료 때 건수를 남기는 정기 점검 업무 — **core 가 정한 이름만**(13-259 "이 줄만"). 늘릴 때 업무 정의의 `counts` 와 04-architecture 에 먼저 적는다.
 * 남기는 건수의 모양(02-data-model `periodic_check.counts`)은 업무 정의의 `counts` 에서 이끌어 낸 `CheckCounts` 다
 */
export const COUNTED_CHECKS: readonly CountedCheck[] = CHECK_TASKS.filter((t): t is CountedCheck => checkDefOf(t).counts !== undefined)

/** 건수 세기 — **받은 `tx` 로만 읽는다**(`tests/arch/hooks.test.ts`). 권한 판정은 정기 점검이 먼저 한다(최고 관리자) */
export type CheckCounter = (tx: Prisma.TransactionClient, period: string) => Promise<CheckCounts[CountedCheck]>

/** `onCreate` 를 걸 수 있는 표 — **core 가 정한 이름만**. 늘릴 때 여기와 04-architecture 에 먼저 적는다 */
export const CREATE_TABLES = ['job_role', 'asset'] as const
export type CreateTable = (typeof CREATE_TABLES)[number]

/**
 * 갈고리 하나(03-service "만든 뒤 같은 트랜잭션에서 잇는 일"). **받은 `tx` 로만 쓴다**(`tests/arch/hooks.test.ts`).
 * `id` 는 방금 만든 줄, `extra` 는 이 모듈 몫으로 화면이 보낸 값이다 — 모양 · 권한 검사는 갈고리가 한다. 던지면 만든 줄도 되돌아간다.
 */
export type CreateHook = (tx: Prisma.TransactionClient, ctx: Ctx, id: string, extra: unknown) => Promise<void>

/** 전체 검색 묶음의 종류. **core 가 정한 것만** — 순서와 이름도 여기서 정한다(screens "전체 검색"). */
export const SEARCH_KINDS = { asset: '자산', person: '사람', software: '소프트웨어' } as const
export type SearchKind = keyof typeof SEARCH_KINDS

/** 결과 한 줄. `href` 는 locale 을 뺀 경로(`/assets/…`) — 화면이 앞에 붙인다. `tag` 는 "폐기" · "퇴사" 같은 꼬리표 */
export type SearchHit = { kind: SearchKind; id: string; label: string; sub?: string; tag?: string; href: string }

export type SearchSource = {
  kind: SearchKind
  order: number
  /** `policy.ts` 의 `can*`. 그 목록을 볼 수 없으면 묶음이 오지 않는다 */
  can?: (ctx: Ctx) => boolean
  /**
   * **지연 로더** — 조각 · 스케줄 작업과 같은 방식(slot.ts 가 service 를 정적으로 import 하지 않는다). 받은 `q` 는 다듬은
   * 검색어이고 `limit` 건까지 돌려준다. **검색어를 로그에 남기지 않는다**(절대 규칙 9 — 이름이 들어갈 수 있다).
   */
  load: (ctx: Ctx, q: string, limit: number) => Promise<SearchHit[]>
  /**
   * 이 줄이 속한 **기능**(03-flows 37, 04-architecture `feature`). 비우면 모듈의 `slot.feature`, core 의 줄은 기본 묶음이다.
   * 꺼진 기능의 줄은 모음 함수가 뺀다
   */
  feature?: FeatureId
}

export type SearchGroup = { kind: SearchKind; label: string; hits: SearchHit[] }

/**
 * 조각의 자리. **core 가 정한 이름만 쓴다** — 자리를 늘릴 때 여기 먼저 적는다(04-architecture).
 * `tests/arch/panels.test.ts` 가 목록 밖의 자리를 막는다.
 */
export const PANEL_PLACES = [
  // dashboard.cards — 오늘 할 일 아래 카드 줄 넷(03-decisions 13-102). 한 조각이 카드 여럿을 그려도 된다 — 상자가 칸을 만들지 않는다
  // 오늘 할 일은 조각이 아니라 `Slot.today` 등록이다(13-376 · R-308) — 구역 · 순서를 core 가 정한다
  'dashboard.cards', 'dashboard.soon', 'dashboard.main', 'person.detail', 'job.detail', 'org.summary', 'class.detail', 'asset.detail',
  // top.actions — 머리 오른쪽 위, 알림 종 버튼과 프로필 사이(리뷰 R-46 — 의견 보내기). 레이아웃이 그려 머리(클라이언트)에 넘긴다
  'top.actions',
  // 직무 추가 칸 안(03-decisions 13-93) — 폼 안에 그려지고, 고른 값을 `extra.<모듈 id>` 이름의 숨은 칸으로 폼에 싣는다
  'job.new',
  // 자산 등록 칸 안(03-decisions 13-198 · 리뷰 R-112) — `cost` 의 "취득일" 칸. 적은 날을 `extra.cost` 숨은 칸으로 폼에 싣고,
  // 내용연수 만료 미리 채움에 쓰도록 `AcquiredOnBridge`(core/ui/asset-new-bridge.tsx)로 등록 칸에 알린다
  'asset.new',
  // person.leave — 임직원 상세 "퇴사 처리" 칸 위의 퇴사 정리 상자(03-decisions 13-161 · 리뷰 R-68). 회수할 자산(lifecycle) ·
  // 해제할 계정(cost — 줄마다 월 비용, 13-179 · 리뷰 R-94) · 맡은 것(account)을 그린다. 정리할 것이 없는 조각은 아무것도 그리지 않는다 — 모두 비면 화면이 `Panels` 의 `empty` 한 줄
  'person.leave',
] as const
export type PanelPlace = (typeof PANEL_PLACES)[number]

/**
 * `dl` 안의 자리 — 조각 하나가 한 줄(`dt` · `dd`)이고 조각 상자 `div` 가 그 줄의 묶음이다(HTML 의 `dl` 은 `div` 묶음 안에 `dt` · `dd` 만 둔다).
 * 그래서 조각을 불러오지 못했을 때도 상자가 `dt` · `dd` 로 그린다(`core/ui/panels.tsx`). 지금은 없다 — 자산 상세 "끝나는 날" 의
 * `asset.endDates` 는 라이프사이클 축(`assetDays`)으로 바뀌었다(03-decisions 13-252 · 리뷰 R-190)
 */
export const PANEL_ROW_PLACES: readonly PanelPlace[] = []

/** 조각이 받는 값. 대상이 있는 자리(임직원 상세 · 자산 상세 …)는 그 id 를 함께 받는다. */
/** `locale` 은 조각 안의 링크(`/${locale}/assets` …)를 만들 때 쓴다 — 조각은 화면의 params 를 모른다(단계 U-7). */
/**
 * 조각이 받는 값. `starting` 은 대시보드 시작 순서가 보이는 동안 참 — 그동안 카드는 빈 상태 글을 그릴 때 그리지 않는다
 * (screens/lifecycle-dashboard "시작 순서", 03-decisions 13-396 · 리뷰 R-342). 판정은 각 카드가 한다
 */
export type PanelProps = { ctx: Ctx; locale: string; subjectId?: string; starting?: boolean }
/** 조각 — 서버 컴포넌트. 자기 모듈의 service 만 부른다. */
export type PanelRender = (props: PanelProps) => ReactNode | Promise<ReactNode>

/**
 * 조각을 탭으로 보일 때(04-architecture "조각을 탭으로", 03-decisions 13-22). 아래 층 화면은 탭 이름도 건수도 모르고
 * core 의 `PanelTabs` 만 부른다.
 */
export type PanelTab = {
  /** 주소 `?tab=` 의 값 — 영문 소문자 · 하이픈. 한 자리 안에서 겹치지 않는다 */
  key: string
  /** 탭 이름(화면의 말) */
  label: string
  /**
   * 탭 옆 건수 — **지연 로더**(`load` 와 같은 방식, service 를 그때 불러온다). 조각과 같은 조회 권한 · 정보 공개 범위를 지나고,
   * 조각이 그려지지 않을 사람에게는 `null` — 그 탭은 없다(숨긴 것의 건수가 새지 않는다).
   */
  count: (props: PanelProps) => Promise<number | null>
}

export type Panel = {
  place: PanelPlace
  order: number
  /** 이 조각을 탭으로 보일 때만 적는다. 없으면 `Panels` 가 위아래로 그린다 */
  tab?: PanelTab
  /** `policy.ts` 의 `can*` 을 꽂는다. 비우면 그 자리를 보는 누구에게나 */
  can?: (ctx: Ctx) => boolean
  /**
   * **지연 로더**(05-questions U2-1). 조각 파일은 그때 불러온다 — `slot.ts` 가 조각을 정적으로 import 하면
   * 조각 → service → db 로 끌려 들어가 DB 없는 아키텍처 검사가 깨진다. 스케줄 작업과 같은 방식이다.
   */
  load: () => Promise<{ default: PanelRender }>
  /**
   * 이 줄이 속한 **기능**(03-flows 37, 04-architecture `feature`). 비우면 모듈의 `slot.feature`, core 의 줄은 기본 묶음이다.
   * 꺼진 기능의 줄은 모음 함수가 뺀다
   */
  feature?: FeatureId
}

/** 오늘 할 일 등록이 돌려주는 값 — `core/domain/today.ts` */
export type TodayLoad = (props: PanelProps) => Promise<readonly TodayItem[]>

/** 오늘 할 일 등록 하나(13-376 ⑦). 로더는 배열을 돌려준다 — 0건이어도 항목을 돌려주고(13-377 — 접는 것은 `zoneFold` 가 한다, 13-378), 빈 배열은 권한 없음 · 기능 꺼짐일 때만 */
export type TodayEntry = {
  zone: TodayZone
  order: number
  /** `policy.ts` 의 `can*`. 비우면 대시보드를 보는 누구에게나 — 권한 · 공개 범위는 로더가 부르는 service 가 다시 본다 */
  can?: (ctx: Ctx) => boolean
  /** **지연 로더** — 조각과 같은 이유(slot.ts 가 service 를 정적으로 import 하지 않는다) */
  load: () => Promise<{ default: TodayLoad }>
  /** 이 항목이 속한 **기능** — 비우면 모듈의 `slot.feature`. 꺼진 기능의 항목은 모음 함수가 뺀다 */
  feature?: FeatureId
}

/** 외부 연동 상태 읽기 하나 — 연결 하나의 상태. 이 사람이 볼 수 없거나(최고 관리자만) 기능이 꺼졌으면 null */
export type IntegrationProbe = (ctx: Ctx) => Promise<IntegrationStatus | null>

/** 외부 연동 등록 하나(13-383 ⑤). `name` 은 대시보드 외부 연동 오류 표시의 짧은 이름(예: "PC 보안") */
export type IntegrationEntry = {
  key: string
  order: number
  name: string
  /** **지연 로더** — `slot.ts` 가 service 를 정적으로 import 하지 않게 */
  load: () => Promise<IntegrationProbe>
  /** 이 연결이 속한 **기능** — 비우면 모듈의 `slot.feature`. 꺼진 기능의 연결은 모음 함수가 뺀다 */
  feature?: FeatureId
}

/** 가져오기 종류 화면이 받는 값 — 주소의 질의는 종류 화면이 자기 것만 읽는다(자산의 `?class=`) */
export type ImportKindProps = { ctx: Ctx; locale: string; searchParams: Record<string, string | string[] | undefined> }
/** 가져오기 종류 화면 — 서버 컴포넌트. 자기 모듈의 service 만 부른다 */
export type ImportKindRender = (props: ImportKindProps) => ReactNode | Promise<ReactNode>

/** 가져오기 종류 등록 하나(flows/integrity 14-0) */
export type ImportEntry = {
  /** 주소 `?kind=` 의 값 — 영문 소문자. 모듈끼리 겹치지 않는다 */
  kind: string
  order: number
  /** 종류 선택의 이름(화면의 말) */
  label: string
  /** 기존 화면과 같은 `policy.ts` 의 `can*` — api 의 권한 검사는 api 가 따로 한다 */
  can: (ctx: Ctx) => boolean
  /** 권한 밖의 추가 조건(접속 위치 기록 켜짐 등). 비우면 늘 참 */
  enabled?: () => Promise<boolean>
  /** **지연 로더** — 조각과 같은 이유(slot.ts 가 화면 · service 를 정적으로 import 하지 않는다) */
  load: () => Promise<{ default: ImportKindRender }>
  /** 이 종류가 속한 **기능** — 비우면 모듈의 `slot.feature`. 꺼진 기능의 종류는 모음 함수가 뺀다 */
  feature?: FeatureId
}

/** 단계의 지금 상태 — `action` 은 등록의 버튼 대신 보일 버튼(조직은 있고 직무가 없을 때 "직무 추가")  */
export type GuideStepState = { done: boolean; action?: { button: string; href: string } }
/** 완료 판정 — **있는지만** 읽는다(전체 건수를 세지 않는다, flows/core-common 49) */
export type GuideDoneProbe = (ctx: Ctx) => Promise<GuideStepState>

/** 시작 순서 · 업무 안내의 단계 하나(04-architecture-slots `guideSteps`) — 시작 순서의 단계(`StartStep`)와 업무 안내의 단계(`TaskStep`) */
export type GuideStep = StartStep | TaskStep

type GuideStepBase = {
  /** `core/domain/start-order.ts` · `core/domain/task-guide.ts` 목록의 이름 */
  id: string
  /** 단계 이름(화면의 말) */
  label: string
  /** `policy.ts` 의 `can*` — 화면을 여는 권한과 같다 */
  can: (ctx: Ctx) => boolean
  feature?: FeatureId
}

/** 대시보드 시작 순서의 단계 */
export type StartStep = GuideStepBase & {
  task?: never
  /** 이름 아래 보조 글자 — 720px 이하에서는 숨긴다 */
  sub: string
  /** 버튼 글 */
  button: string
  /** 같은 글의 버튼이 둘일 때 구분하는 접근성 이름("임직원 CSV 가져오기") */
  buttonName?: string
  /** 앞에 `/{locale}` 을 붙일 주소 */
  href: string
  /** **지연 로더** — `slot.ts` 가 service · reads 를 정적으로 import 하지 않게 */
  done: () => Promise<GuideDoneProbe>
}

/**
 * 업무 안내의 단계(flows/core-common 49 "업무 안내", 리뷰 R-343). 갈 곳은 둘 중 하나 —
 * `href`: 앞에 `/{locale}` 을 붙일 주소. 본인 화면처럼 사람마다 다르면 `(ctx) => 주소 | null`(null 이면 이 사람에게 보이지 않는다).
 * `open`: 화면을 옮기지 않고 여는 창의 이름. 화면은 `window` 에 `GUIDE_OPEN_EVENT`(detail = 이름, core/domain/task-guide.ts)를 보내고, 그 창을 가진 모듈의 조각이
 * 듣고 연다 — core 는 그 모듈을 import 하지 않는다(의견 보내기)
 */
export type TaskStep = GuideStepBase & {
  task: true
  href?: string | ((ctx: Ctx) => string | null)
  open?: string
}

export function isTaskStep(g: GuideStep): g is TaskStep {
  return g.task === true
}

/** 시작 순서 카드가 받는 값 — 단계는 목록 순서, `next` 는 주 버튼인 단계의 자리 */
export type StartOrderView = {
  steps: { id: string; label: string; sub: string; button: string; buttonName?: string; href: string; done: boolean }[]
  done: number
  next: number
}

/** 모음 함수가 돌려주는 줄 — 등록 순서 */
export type IntegrationLine = { key: string; name: string; status: IntegrationStatus }

export type SettingItem = {
  label: string
  /** 어느 설정 › 어느 탭 — 검색 결과에 위치로 보인다(예: "관리자 설정 › 알림 · 메신저"). 첫 칸이 설정 이름이다 */
  path: string
  /** 한 줄 설명 — 검색 결과에서 설정 이름 옆에 보인다(screens.md "설정 검색", 2026-11-24 U-6) */
  description: string
  href: string
  /** 이름 말고도 찾힐 말(예: "Slack" 과 "슬랙") */
  keywords: string[]
  can?: (ctx: Ctx) => boolean
  /**
   * 이 줄이 속한 **기능**(03-flows 37, 04-architecture `feature`). 비우면 모듈의 `slot.feature`, core 의 줄은 기본 묶음이다.
   * 꺼진 기능의 줄은 모음 함수가 뺀다
   */
  feature?: FeatureId
}

/** 관리 책임자가 맡은 객체 하나(04-architecture). */
export type ManagedItem = { kind: 'asset' | 'software' | 'shared'; id: string; label: string; href: string }
/** 사람 id 여럿 → 그 사람이 맡은 객체들. 맡은 것이 없는 사람은 지도에 넣지 않아도 된다 */
export type ManagedByLoader = (ctx: Ctx, personIds: string[]) => Promise<Map<string, ManagedItem[]>>

/** 자산 상세가 동작을 가릴 때 보는 최소한의 자산 모양. 모듈이 lifecycle 의 dto 를 모르게. */
export type AssetBrief = {
  id: string
  holderId: string | null
  opStatus: string
  incidentStatus: string
}

/**
 * 자산 상세 "라이프사이클" 축에 올릴 위 층 모듈의 날(04-architecture `assetDays`, 03-decisions 13-252 · 리뷰 R-190).
 * 자산 원장(lifecycle, 층 1)은 취득일(cost, 층 2) · 보안 지원 종료(eol, 층 2)를 읽을 수 없다 — 그 모듈이 자기 권한 · 공개 범위로 골라 돌려준다.
 * - `role`: `start` 는 축의 왼쪽 끝(취득일), `end` 는 축 위 ◆ 표시(끝나는 날)
 * - `help`: 이름의 정의 한 줄 — 화면 글이 아니라 이름의 `title`(13-247)
 * - `day`: 'YYYY-MM-DD'. **보이지만 비어 있으면 null**(머리의 "미입력"), 이 사람에게 숨김이면 그 날을 아예 돌려주지 않는다 — 없는 것과 숨긴 것을 가른다
 */
export type AssetDay = { key: string; role: 'start' | 'end'; label: string; day: string | null; help?: string }

/** 자산 하나의 위 층 날 — `slot.ts` 가 service 를 정적으로 들이지 않게 안에서 `import()` 한다(`managedBy` 와 같은 방식) */
export type AssetDaysLoader = (ctx: Ctx, assetId: string) => Promise<AssetDay[]>

export type AssetAction = {
  label: string
  /** 그 모듈의 화면으로 가는 링크. 동작은 링크다 — 확인은 그 화면이 한다. */
  href: (assetId: string) => string
  order: number
  /** `policy.ts` 의 함수와 자산 상태로 보일지를 가린다. */
  can: (ctx: Ctx, asset: AssetBrief) => boolean
  /**
   * 이 줄이 속한 **기능**(03-flows 37, 04-architecture `feature`). 비우면 모듈의 `slot.feature`, core 의 줄은 기본 묶음이다.
   * 꺼진 기능의 줄은 모음 함수가 뺀다
   */
  feature?: FeatureId
  /**
   * 본인 임직원 상세의 보유 자산 줄에도 표시한다(04-architecture-slots `assetActions`, 03-decisions 13-408 · 리뷰 R-361).
   * 그 줄에서는 `can` 에 더해 자산의 사용자가 보는 사람 본인이어야 한다 — `personAssetActionsOf`
   */
  onPerson?: true
}

/**
 * 모듈에 속하지 않는 코어 화면. 모듈 화면과 같은 목록에 섞여 order 로 정렬된다.
 * 알림함은 번호를 버리고 우상단 종 버튼이 연다(rulebook 04-ui "단계 U 뒤의 번호대") — 여기 없다.
 */
const coreNavs: NavItem[] = [
  // 사용자 계정(screens "사용자 계정", 03-flows 22) — 이 시스템에 로그인하는 계정. 최고 관리자만. 소프트웨어 계정(`/accounts`)은 소프트웨어의 탭이다
  { label: '계정', href: '/admin/users', order: 21, can: canManagePermissions, icon: 'account' },
  { label: '변경 이력', href: '/settings/changes', order: 95, can: canReadChangeLog, icon: 'history' },
  // 개인정보 접속기록(screens "개인정보 접속기록", 03-flows 36 · 13-289 · 리뷰 R-243) — 기록 묶음, 로그인 이력(96) 바로 뒤
  { label: '개인정보 접속기록', href: '/settings/pi-access', order: 96.2, can: canSeeLoginLog, icon: 'history' },
  // 정기 점검(screens "정기 점검", 03-decisions 13-249 · 리뷰 R-188) — 기록 묶음의 넷째 탭. 볼 줄이 하나도 없으면 탭이 없다
  { label: '정기 점검', href: '/settings/checks', order: 98, can: canSeePeriodicChecks, icon: 'history' },
  // 100 이상은 사이드바가 아니라 프로필 메뉴에 든다. 화면 테마는 개인 설정이라 누구나 연다.
  { label: '일반 설정', href: '/settings', order: 100, icon: 'settings' },
  // 관리자 설정(screens.md, 단계 U-6) — 탭이 하나라도 열릴 때만 프로필 메뉴에 오른다. 머리(/settings/admin)는 볼 수 있는 첫 탭으로
  // 보낼 뿐이라 탭 줄에는 그리지 않는다. 접속 보안(110.3)은 ip-guard 가 group 으로 끼운다(rulebook 04-ui).
  { label: '관리자 설정', href: '/settings/admin', order: 110, can: canOpenAdminSettings, icon: 'settings' },
  { label: '회사 정보', href: '/settings/admin/company', order: 110.1, group: '/settings/admin', can: canReadCompany, edit: canEditCompany },
  // 기능(screens "관리자 설정", 03-decisions 13-341 ① ⑤ · 리뷰 R-287) — 회사 정보 다음, 최고 관리자만(권한 항목 없음)
  { label: '기능', href: '/settings/admin/features', order: 110.15, group: '/settings/admin', can: isSuperadmin },
  // 외부 연동(13-383 ① · 리뷰 R-315) — "기능" 탭 바로 뒤, 최고 관리자만. 일반 설정 카드 · 머리 업데이트 확인 줄 · 메신저 연결을 모은다
  { label: '외부 연동', href: '/settings/admin/integrations', order: 110.16, group: '/settings/admin', can: isSuperadmin },
  { label: '알림 · 메신저', href: '/settings/admin/notify', order: 110.2, group: '/settings/admin', can: canReadNotifySettings, edit: canAssignNotification },
  // 최고 관리자 설정(screens.md, 03-flows 22) — 권한 관리 한 흐름이라 탭으로 묶는다. 최고 관리자만 본다.
  // 정보 공개 범위 탭은 그 화면을 만드는 U-4 가 더한다 — 열 수 없는 탭은 올리지 않는다(05-questions U1-C3).
  // 사람마다의 권한은 왼쪽 메뉴의 계정(위 21)이 한다
  { label: '최고 관리자 설정', tab: '권한 그룹', href: '/admin/groups', order: 120, can: canManagePermissions, icon: 'login' },
  { label: '정보 공개 범위', href: '/admin/visibility', order: 120.2, group: '/admin/groups', can: canManagePermissions },
  { label: '권한 변경 기록', href: '/admin/log', order: 120.3, group: '/admin/groups', can: canManagePermissions },
]

/**
 * 메뉴에 없는 코어 화면의 이름 — 상단의 지금 위치(경로)에만 쓴다. 종 버튼 · 프로필 메뉴가 여는 화면이다.
 */
const corePages: { label: string; href: string }[] = [
  { label: '알림함', href: '/notifications' },
  { label: '비밀번호 변경', href: '/password' },
]

/** 모듈의 줄에 기능을 채운다 — 줄에 적은 것이 먼저, 없으면 모듈의 것. core 의 줄은 비워 둔다(기본 묶음) */
function stamped<T extends { feature?: FeatureId }>(s: Pick<Slot, 'feature'>, items: readonly T[] | undefined): T[] {
  return (items ?? []).map((x) => ({ ...x, feature: x.feature ?? s.feature }))
}

/** 이 사람의 요청에서 그 줄의 기능이 켜져 있는가. 기능이 없는 줄(core)은 기본 묶음이라 늘 켜짐 */
const featureOn = (ctx: Ctx) => (x: { feature?: FeatureId }) => !x.feature || isFeatureOn(ctx.features, x.feature)

/**
 * 사이드바에 올릴 메뉴. **열 수 없는 화면은 올리지 않는다** —
 * 누르면 404 가 나는 줄을 보여 주면 쓸 수 없는 메뉴를 찾아다니게 된다.
 */
export function allNavs(): NavItem[] {
  return [...coreNavs, ...slots.flatMap((s) => stamped(s, s.navs))]
}

/** 켠 기능의 메뉴만(03-flows 37) — 꺼진 기능의 메뉴는 사이드바 · 탭 · 지금 위치 어디에도 없다 */
function navsOn(ctx: Ctx): NavItem[] {
  return allNavs().filter(featureOn(ctx))
}

export function navItems(ctx: Ctx): NavItem[] {
  return navsOn(ctx)
    // `group` 이 있는 것은 탭이다. 사이드바에 올리면 같은 줄이 두 번 보인다.
    .filter((n) => !n.group)
    .filter((n) => !n.can || n.can(ctx))
    .sort((a, b) => a.order - b.order)
}

/**
 * 사이드바 묶음. **번호대로 정한다** — `rulebook/04-ui.md` 번호대 표의 "사이드바 묶음" 칸이 정본이고
 * `tests/arch/layer.test.ts` 가 맞댄다. 모듈의 `slot.ts` 는 묶음을 고르지 않는다(`NavItem` 에 칸이 없다) —
 * 모듈이 고르면 모듈 하나를 뺄 때 묶음이 비거나 남의 묶음에 끼어든다(04-usage-feedback 3 · 5).
 *
 * `from` 이상 `to` 미만. 0~9 는 머리 없이 맨 위에 놓는다(`label: null`). 100 이상은 사이드바에 오르지 않고
 * 프로필 메뉴에 든다(`PROFILE_MENU_FROM`).
 */
export const NAV_SECTIONS = [
  { label: null, from: 0, to: 10 },
  { label: '자산 관리', from: 10, to: 40 },
  // 조직 · 분류 · 기록은 머리 없이 아래 칸에 놓는다(2026-12-01, 03-decisions 13-73, 리뷰 R-50)
  { label: null, from: 40, to: 100 },
] as const

/**
 * **묶음 메뉴** — 번호대 하나를 사이드바 한 줄 + 탭 줄로 그린다(03-decisions 13-73, 리뷰 R-50). `rulebook/04-ui.md` 번호대 표의
 * "묶음 메뉴" 칸이 정본이고 `tests/arch/layer.test.ts` 가 맞댄다. 사이드바 묶음과 같은 까닭으로 **모듈은 고르지 않는다** — 번호로
 * 든다. 탭은 기존 화면 주소로 가는 링크이고, 사이드바 줄은 볼 수 있는 첫 탭으로 간다. 여러 모듈(기록 — core · ip-guard · evidence)에
 * 걸쳐도 모듈끼리 import 하지 않는다 — 여기서 모은다(절대 규칙 3 · 4).
 *
 * `from` 이상 `to` 미만. 이 번호대의 메뉴는 `group` 탭을 두지 않는다(탭 줄이 두 겹이 된다 — 가드가 막는다).
 */
export const NAV_GROUPS: readonly { label: string; from: number; to: number; icon: NavIcon }[] = [
  { label: '조직', from: 40, to: 90, icon: 'org' },
  { label: '분류', from: 90, to: 95, icon: 'class' },
  { label: '기록', from: 95, to: 100, icon: 'history' },
]

/** 그 번호가 드는 묶음 메뉴. 없으면 null */
export function navGroupOf(order: number): (typeof NAV_GROUPS)[number] | null {
  return NAV_GROUPS.find((g) => order >= g.from && order < g.to) ?? null
}

/** 그 묶음 메뉴에서 볼 수 있는 메뉴(탭) — 번호 순. `navItems` 가 이미 권한으로 거른 목록을 받는다 */
function groupMembers(items: readonly NavItem[], group: (typeof NAV_GROUPS)[number]): NavItem[] {
  return items.filter((n) => n.order >= group.from && n.order < group.to)
}

/** 이 번호부터는 사이드바가 아니라 우상단 프로필 메뉴에 든다(rulebook 04-ui "사이드바 묶음"). */
export const PROFILE_MENU_FROM = 100

export type NavLink = { label: string; href: string; icon?: NavIcon }

export type NavSection = {
  /** 묶음 머리. 머리 없는 맨 위 묶음(대시보드)은 null. */
  label: string | null
  items: NavLink[]
}

/**
 * 그 번호가 드는 사이드바 묶음의 머리. 머리 없는 묶음이면 null,
 * **사이드바에 오르지 않는 번호(100 이상, 프로필 메뉴)면 undefined.**
 */
export function sectionOf(order: number): string | null | undefined {
  const s = NAV_SECTIONS.find((x) => order >= x.from && order < x.to)
  return s ? s.label : undefined
}

const toLink = ({ label, href, icon }: NavItem): NavLink => ({ label, href, ...(icon ? { icon } : {}) })

/**
 * 사이드바에 그릴 묶음. 빈 묶음은 그리지 않는다 — 권한 없는 사람에게 머리만 남지 않게.
 * 묶음 메뉴(`NAV_GROUPS`)의 번호대는 **한 줄로 모은다** — 이름은 묶음 이름, 주소는 볼 수 있는 첫 탭. 볼 수 있는 탭이 없으면 줄도 없다.
 * 머리 없는 묶음이 둘이라(맨 위 · 아래 칸) 이름이 아니라 번호대로 가른다.
 */
export function navSections(ctx: Ctx): NavSection[] {
  const items = navItems(ctx)
  return NAV_SECTIONS.map((s) => {
    const links: NavLink[] = []
    const done = new Set<string>()
    for (const n of items.filter((x) => x.order >= s.from && x.order < s.to)) {
      const g = navGroupOf(n.order)
      if (!g) { links.push(toLink(n)); continue }
      if (done.has(g.label)) continue
      done.add(g.label)
      links.push({ label: g.label, href: groupMembers(items, g)[0]!.href, icon: g.icon })
    }
    return { label: s.label, items: links }
  }).filter((s) => s.items.length > 0)
}

/**
 * 프로필 메뉴에 그릴 메뉴 — `order` 100 이상(rulebook 04-ui "사이드바 묶음"). 열 수 없는 메뉴는 올리지 않는다.
 * 지금은 core 의 메뉴(일반 설정)뿐이고, 관리자 설정 · 최고 관리자 설정은 그 화면을 만드는 작업이 더한다(05-questions U1-3).
 */
export function profileMenuOf(ctx: Ctx): NavLink[] {
  return navItems(ctx)
    .filter((n) => n.order >= PROFILE_MENU_FROM)
    .map(toLink)
}

/**
 * 지금 위치를 고르는 표 — 볼 수 있는 화면마다 "이 경로면 어느 사이드바 항목을 표시하나" 와
 * "상단에 어떤 경로를 적나". 탭으로 든 화면은 묶음의 상위 항목을 표시한다(`/contracts` → `/costs`).
 * 경로를 고르는 것은 클라이언트(`core/ui/sidebar-nav.tsx` · `core/ui/top-bar.tsx`)지만
 * **무엇을 볼 수 있는지는 여기서 정한다.**
 *
 * `trail` 은 상단의 경로다 — 묶음 머리 › 메뉴 › 탭(rulebook 04-ui "지금 위치"). 묶음 머리가 없으면(대시보드 ·
 * 프로필 메뉴) 메뉴 이름부터 적는다.
 */
export function navMatches(ctx: Ctx): NavMatch[] {
  const all = navsOn(ctx)
  const visible = all.filter((n) => !n.can || n.can(ctx))
  const byHref = new Map(all.filter((n) => !n.group).map((n) => [n.href, n]))
  const top = navItems(ctx)
  const matchOf = (n: NavItem): NavMatch => {
    // 묶음 메뉴의 화면 — 사이드바는 묶음 줄(주소는 볼 수 있는 첫 탭), 경로는 "묶음 메뉴 › 탭"(rulebook 04-ui "지금 위치")
    const band = n.group ? null : navGroupOf(n.order)
    if (band) return { href: n.href, root: groupMembers(top, band)[0]?.href ?? n.href, trail: [band.label, n.label] }
    const root = n.group ?? n.href
    const head = byHref.get(root)
    const section = head ? sectionOf(head.order) : undefined
    const trail = [
      ...(typeof section === 'string' ? [section] : []),
      head?.label ?? n.label,
      ...(n.group ? [n.tab ?? n.label] : []),
    ]
    return { href: n.href, root, trail }
  }
  const fromNavs = visible.map(matchOf)
  // 메뉴 아래 이름이 다른 화면 — 경로 끝만 그 화면 제목으로 바꾼다. 더 긴 주소라 메뉴보다 먼저 맞는다.
  const fromSubPages = all.flatMap((n) => {
    if (!n.pages?.length) return []
    const m = matchOf(n)
    const head = (m.trail ?? []).slice(0, -1)
    return n.pages.map((p) => ({ href: p.href, root: m.root, trail: [...head, p.label] }))
  })
  // 메뉴에 없는 코어 화면은 사이드바 항목을 표시하지 않는다(root 가 사이드바에 없다).
  const fromPages = corePages.map((p) => ({ href: p.href, root: p.href, trail: [p.label] }))
  return [...fromNavs, ...fromSubPages, ...fromPages]
}

/**
 * 그 화면이 속한 묶음의 탭. 묶음의 **상위 화면 자신도 첫 탭으로** 들어간다 —
 * 탭에서 돌아올 길이 없으면 막다른 길이 된다.
 *
 * `href` 는 묶음의 상위 href(`/costs`) 또는 그 묶음에 속한 href(`/contracts`)
 * 둘 다 받는다. 화면이 자기 경로만 알고 부를 수 있어야 한다.
 */
export function tabsOf(ctx: Ctx, href: string): NavItem[] {
  const all = navsOn(ctx)
  const self = all.find((n) => n.href === href)
  // 묶음 메뉴의 화면이면 그 번호대의 볼 수 있는 메뉴가 탭이다(rulebook 04-ui "묶음 메뉴")
  const band = self && !self.group ? navGroupOf(self.order) : null
  if (band) return groupMembers(navItems(ctx), band)
  const root = self?.group ?? href
  const members = all.filter((n) => n.group === root)
  if (members.length === 0) return []
  const head = all.find((n) => n.href === root && !n.group)
  return [...(head ? [head] : []), ...members]
    .filter((n) => !n.can || n.can(ctx))
    .sort((a, b) => a.order - b.order)
}

/**
 * 관리자 설정의 탭(screens.md "관리자 설정", 단계 U-6). 머리(`/settings/admin`)는 볼 수 있는 첫 탭으로 보낼 뿐이라 빼고,
 * 저장할 수 없는 탭에는 `readOnly` 를 단다 — 화면이 "조회" 꼬리표를 붙인다.
 */
export function adminSettingsTabs(ctx: Ctx): { href: string; label: string; readOnly: boolean }[] {
  return tabsOf(ctx, '/settings/admin')
    .filter((n) => n.href !== '/settings/admin')
    .map((n) => ({ href: n.href, label: n.tab ?? n.label, readOnly: n.edit ? !n.edit(ctx) : false }))
}

/**
 * 모듈에 속하지 않는 작업. 환율 수집과 알림 발송·알림 기록 정리는 어느 모듈의 것도 아니다.
 * 함수는 호출 시점에 가져온다 — 여기서 미리 import 하면 스케줄러를 쓰지 않는
 * 요청 경로까지 그 코드를 끌고 간다.
 */
const coreJobs: Job[] = [
  {
    name: 'fx-collect',
    // 매일 11:00 — 고시가 오전에 갱신되므로 그 뒤에 긁는다. 오늘만이 아니라 지난 7일의 빈 날을 함께 채운다(05-operations, 13-248)
    cron: '0 11 * * *',
    run: async () => (await import('@/core/app/fx/koreaexim')).fillFxRates(),
  },
  {
    name: 'os-eol-collect',
    // 매월 1일 03:00 — 종료일은 몇 년 단위라 자주 긁을 이유가 없다(05-operations)
    cron: '0 3 1 * *',
    run: async () => (await import('@/core/app/eol')).collectOsEol(),
  },
  {
    name: 'endpoint-collect',
    // 매일 06:00 — PC 관리 프로그램에서 보안 상태를 받는다(13-278 · R-231). 공급자가 없으면 아무것도 하지 않는다
    cron: '0 6 * * *',
    run: async () => (await import('@/core/app/endpoint')).collectEndpoints(),
  },
  {
    name: 'endpoint-run-cleanup',
    purge: true,
    // 매일 02:00 — 수집 실행 기록 1년(05-operations "보관 기간 정리 작업"). core 의 표라 core 가 지운다
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/endpoint')).purgeEndpointRuns(),
  },
  {
    name: 'domain-check',
    // 매일 06:30 — 도메인 · 인증서 만료일을 공개 조회(DNS · TLS · RDAP)로 확인한다(03-flows 33 · R-237). 대상 분류가 없으면 아무것도 하지 않는다
    cron: '30 6 * * *',
    run: async () => (await import('@/core/app/domain-check')).checkDomains(),
  },
  {
    name: 'cloud-sync',
    // 매일 06:00 — 클라우드 자원 목록을 읽기 전용 권한으로 받아 원장과 대조한다(13-280 · R-233). 공급자가 없으면 아무것도 하지 않는다
    cron: '0 6 * * *',
    run: async () => (await import('@/core/app/cloud')).syncCloud(),
  },
  {
    name: 'cloud-backup',
    // 매일 06:20 — 자원 대조 뒤, 그날 자원 목록의 리전마다 AWS Backup 의 마지막 백업 시각을 받는다(03-flows 40 · R-291). 공급자가 없으면 아무것도 하지 않는다
    cron: '20 6 * * *',
    run: async () => (await import('@/core/app/cloud/backup')).collectCloudBackups(),
  },
  {
    name: 'cloud-exposure',
    // 매일 06:40 — 자원 대조 · 백업 수집 뒤, 그날 자원 목록의 리전마다 EC2 · 보안그룹 · 로드 밸런서 · RDS 설정으로 외부 공개를 판정한다
    // (03-flows 42 · R-271). 기능 `public-servers` 가 꺼져 있거나 공급자가 없으면 아무것도 하지 않는다
    cron: '40 6 * * *',
    run: async () => (await import('@/core/app/cloud/exposure')).collectCloudExposure(),
  },
  {
    name: 'cloud-map',
    feature: 'cloud-map',
    // 매일 06:50 — 외부 공개 판정 뒤, 그날 자원 목록의 리전마다 VPC · 서브넷 · 서버 · 보안 그룹 · 로드 밸런서 · DB 설정을 읽어 구성도 재료를
    // 바꿔 쓴다(03-flows 43 · R-294). 기능 `cloud-map` 이 꺼져 있거나 공급자가 없으면 아무것도 하지 않는다
    cron: '50 6 * * *',
    run: async () => (await import('@/core/app/cloud/map')).collectCloudMap(),
  },
  {
    name: 'cloud-run-cleanup',
    purge: true,
    // 매일 02:00 — 대조 실행 기록 1년(05-operations "보관 기간 정리 작업"). core 의 표라 core 가 지운다
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/cloud')).purgeCloudRuns(),
  },
  {
    name: 'check-targets',
    // 매일 00:05 — 정기 점검 대상이 없는 업무를 기록한다(13-346 ② · R-278). 대상이 이번 기간 안에 생기면 다음 기간부터 줄이 보이게
    cron: '5 0 * * *',
    run: async () => (await import('@/core/app/record/periodic-check')).recordCheckTargets(),
  },
  {
    name: 'release-check',
    // 매일 08:30 — 공개 버전 목록만 읽는다(13-315 ④ · R-267). 보내는 값이 없다. UPDATE_CHECK=off 면 아무것도 하지 않는다
    cron: '30 8 * * *',
    run: async () => (await import('@/core/app/release')).checkReleases(),
  },
  {
    name: 'notify-flush',
    // 1분마다 보낼 것을 집는다
    cron: '* * * * *',
    run: async () => (await import('@/core/app/notify')).flushNotifications(),
  },
  {
    name: 'notification-cleanup',
    purge: true,
    // 매일 02:00 — notification_log 1년(05-operations "보관 기간 정리 작업"). 이 표는 core 의 것이라
    // 모듈이 지울 수 없다. 다른 표의 정리는 각자 주인 모듈의 slot.ts 에 있다.
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/notify')).purgeNotifications(),
  },
  {
    name: 'pi-access-cleanup',
    purge: true,
    // 매일 02:00 — 개인정보 접속기록 1년(05-operations "보관 기간 정리 작업", 13-289 ④ · 리뷰 R-243). core 의 표라 core 가 지운다
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/record/pi-access')).purgePiAccess(),
  },
  {
    name: 'change-log-cleanup',
    purge: true,
    // 매일 02:00 — change_log 3년, 정리 기록(*_PURGE)은 남긴다(05-operations "보관 기간 정리 작업",
    // 03-decisions 5-4 (다)). 이 표도 core 의 것이다.
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/record/change-log')).purgeChangeLog(),
  },
  {
    name: 'session-cleanup',
    purge: true,
    // 매일 02:00 — 만료가 지난 세션 줄(03-decisions 13-275 ①, 리뷰 R-225). 세션 표는 Better Auth(core)의 것이다.
    cron: '0 2 * * *',
    run: async () => (await import('@/core/app/access/session')).runSessionCleanup(),
  },
]

/**
 * 도는 작업 전부. 이름과 시각은 05-operations 의 "스케줄 작업"·"보관 기간 정리 작업" 표를 따른다 —
 * `tests/arch/jobs.test.ts` 가 그 표와 이 목록을 맞댄다(리뷰 01 R-14).
 */
export function allJobs(): Job[] {
  return [...coreJobs, ...slots.flatMap((s) => stamped(s, s.jobs))]
}

export function layerOf(id: string): number | null {
  return slots.find((s) => s.id === id)?.layer ?? null
}

/**
 * 전체 검색(screens "전체 검색", 04-architecture `search`, 단계 U-10). 검색어를 다듬어 두 글자에 못 미치면 찾지 않는다.
 * 볼 수 있는 묶음마다 `SEARCH_LIMIT` 건까지, 묶음 순서대로. **한 묶음이 실패하면 그 묶음만 비운다** — `panelsOf` 와 같다.
 * 로그에는 묶음 종류와 오류 이름 · 코드만 남긴다 — 검색어 · 오류 본문(질의 값이 들어갈 수 있다)은 남기지 않는다.
 */
export async function searchOf(ctx: Ctx, raw: string | null | undefined): Promise<SearchGroup[]> {
  const q = normalizeSearch(raw)
  if (!q) return []
  const sources = slots
    .flatMap((s) => stamped(s, s.search))
    .filter(featureOn(ctx))
    .filter((x) => !x.can || x.can(ctx))
    .sort((a, b) => a.order - b.order)
  const groups = await Promise.all(sources.map(async (s): Promise<SearchGroup | null> => {
    try {
      const hits = (await s.load(ctx, q, SEARCH_LIMIT)).slice(0, SEARCH_LIMIT)
      return hits.length > 0 ? { kind: s.kind, label: SEARCH_KINDS[s.kind], hits } : null
    } catch (e) {
      log.warn({ kind: s.kind, ...errFields(e) }, '전체 검색 묶음을 찾지 못했다')
      return null
    }
  }))
  return groups.filter((g): g is SearchGroup => g !== null)
}

/** 그 자리에 끼울 조각 — 볼 수 있는 것만, 순서대로. 화면은 `core/ui/panels.tsx` 의 `Panels` 로 그린다. */
/**
 * 만든 뒤 잇는 갈고리를 부른다(04-architecture `onCreate`, 03-decisions 13-93). **만드는 모듈의 service 가 자기 트랜잭션 안에서**
 * 줄과 이력을 쓴 뒤 부른다 — 갈고리가 던지면 모두 되돌아간다. core 는 등록과 부르기만 한다.
 *
 * `extra` 는 `{ <모듈 id>: 값 }` 이다(화면이 `extra.<모듈 id>` 이름의 칸으로 보낸 것). 만드는 모듈은 열어 보지 않고 넘기고,
 * core 는 모듈마다 제 몫만 넘긴다. **갈고리가 없는 모듈 id 가 오면 막는다** — 모르는 값을 말없이 버리지 않는다.
 */
export async function runCreateHooks(
  table: CreateTable, tx: Prisma.TransactionClient, ctx: Ctx, id: string, extra: unknown,
): Promise<void> {
  return runHooksOf(slots, table, tx, ctx, id, extra)
}

/** `runCreateHooks` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function runHooksOf(
  all: readonly Pick<Slot, 'id' | 'onCreate'>[], table: CreateTable, tx: Prisma.TransactionClient, ctx: Ctx, id: string, extra: unknown,
): Promise<void> {
  const given = extra ?? {}
  if (typeof given !== 'object' || Array.isArray(given)) throw new Invalid('함께 보낸 값의 모양이 맞지 않습니다.')
  const hooks = all.flatMap((s) => {
    const load = s.onCreate?.[table]
    return load ? [{ id: s.id, load }] : []
  })
  const known = new Set(hooks.map((h) => h.id))
  if (Object.keys(given).some((k) => !known.has(k))) throw new Invalid('함께 보낸 값을 받을 곳이 없습니다.')
  for (const h of hooks) await (await h.load())(tx, ctx, id, (given as Record<string, unknown>)[h.id])
}

/**
 * 정기 점검 완료 때 함께 남길 건수(04-architecture `checkCounts`, 13-259). 건수를 남기는 업무가 아니면 null. 그 업무에 건 모듈이
 * 하나가 아니면 막는다 — 건수가 비거나 두 벌이 되지 않게.
 */
export async function runCheckCounts(task: string, tx: Prisma.TransactionClient, period: string): Promise<CheckCounts[CountedCheck] | null> {
  return runCheckCountsOf(slots, task, tx, period)
}

/** `runCheckCounts` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function runCheckCountsOf(
  all: readonly Pick<Slot, 'id' | 'checkCounts'>[], task: string, tx: Prisma.TransactionClient, period = '',
): Promise<CheckCounts[CountedCheck] | null> {
  if (!(COUNTED_CHECKS as readonly string[]).includes(task)) return null
  const loaders = all.flatMap((s) => {
    const load = s.checkCounts?.[task as CountedCheck]
    return load ? [load] : []
  })
  if (loaders.length !== 1) throw new Error(`정기 점검 ${task} 의 건수를 세는 모듈이 ${loaders.length}개다 — 하나여야 한다`)
  return (await loaders[0]!())(tx, period)
}

/**
 * 정기 점검 완료 창의 대상 자산 줄(04-architecture `checkItems`, 13-314). 줄을 채우는 업무가 아니면 null. 그 업무에 건 모듈이
 * 하나가 아니면 막는다.
 */
export async function checkItemsOf(task: string, tx: Prisma.TransactionClient, today: string): Promise<CheckItem[] | null> {
  return checkItemsFrom(slots, task, tx, today)
}

/** `checkItemsOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function checkItemsFrom(
  all: readonly Pick<Slot, 'id' | 'checkItems'>[], task: string, tx: Prisma.TransactionClient, today: string,
): Promise<CheckItem[] | null> {
  if (!(ITEMIZED_CHECKS as readonly string[]).includes(task)) return null
  const loaders = all.flatMap((s) => {
    const load = s.checkItems?.[task as ItemizedCheck]
    return load ? [load] : []
  })
  if (loaders.length !== 1) throw new Error(`정기 점검 ${task} 의 대상 자산을 읽는 모듈이 ${loaders.length}개다 — 하나여야 한다`)
  return (await loaders[0]!())(tx, today)
}

/** 정기 점검 완료 창에 펼칠 사람 줄(04-architecture `checkPeople`, 13-358). 그 업무가 아니거나 건 모듈이 없으면 빈 목록, 둘 이상이면 막는다 */
export async function checkPeopleOf(task: string, tx: Prisma.TransactionClient): Promise<CheckPerson[]> {
  return checkPeopleFrom(slots, task, tx)
}

/** `checkPeopleOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function checkPeopleFrom(
  all: readonly Pick<Slot, 'id' | 'checkPeople'>[], task: string, tx: Prisma.TransactionClient,
): Promise<CheckPerson[]> {
  if (!(PEOPLE_CHECKS as readonly string[]).includes(task)) return []
  const loaders = all.flatMap((s) => {
    const load = s.checkPeople?.[task as PeopleCheck]
    return load ? [load] : []
  })
  if (loaders.length > 1) throw new Error(`정기 점검 ${task} 의 사람 줄을 읽는 모듈이 ${loaders.length}개다 — 하나까지다`)
  return loaders[0] ? (await loaders[0]())(tx) : []
}

/**
 * 정기 점검 완료 기록과 같은 트랜잭션에서 잇는 일(04-architecture `checkDone`, 13-317 · 리뷰 R-269). `DONE_CHECKS` 가 아닌 업무 · 건 모듈이 없으면
 * 아무것도 하지 않는다. 둘 이상이면 막는다.
 */
export async function runCheckDone(task: string, tx: Prisma.TransactionClient, items: readonly CheckItem[], day: string): Promise<void> {
  return runCheckDoneOf(slots, task, tx, items, day)
}

/** `runCheckDone` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function runCheckDoneOf(
  all: readonly Pick<Slot, 'id' | 'checkDone'>[], task: string, tx: Prisma.TransactionClient, items: readonly CheckItem[], day: string,
): Promise<void> {
  if (!(DONE_CHECKS as readonly string[]).includes(task)) return
  const hooks = all.flatMap((s) => {
    const load = s.checkDone?.[task as DoneCheck]
    return load ? [load] : []
  })
  if (hooks.length > 1) throw new Error(`정기 점검 ${task} 의 완료 뒤 일을 하는 모듈이 ${hooks.length}개다 — 하나까지다`)
  if (hooks.length === 0) return
  await (await hooks[0]!())(tx, items, day)
}

/**
 * 대상이 없는 정기 점검 업무(04-architecture `checkTargets`, 13-326 ①). 받은 업무 가운데 `TARGETED_CHECKS` 만 묻는다. 그 업무에 건 모듈이
 * 하나가 아니면 막는다 — 판정이 비거나 두 벌이 되지 않게.
 */
export async function checksWithoutTarget(tasks: readonly string[]): Promise<Set<TargetedCheck>> {
  return checksWithoutTargetOf(slots, tasks)
}

/** `checksWithoutTarget` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function checksWithoutTargetOf(
  all: readonly Pick<Slot, 'id' | 'checkTargets'>[], tasks: readonly string[],
): Promise<Set<TargetedCheck>> {
  const asked = TARGETED_CHECKS.filter((t) => tasks.includes(t))
  const out = new Set<TargetedCheck>()
  await Promise.all(asked.map(async (task) => {
    const loaders = all.flatMap((s) => {
      const load = s.checkTargets?.[task]
      return load ? [load] : []
    })
    if (loaders.length !== 1) throw new Error(`정기 점검 ${task} 의 대상을 판정하는 모듈이 ${loaders.length}개다 — 하나여야 한다`)
    if (!(await (await loaders[0]!())())) out.add(task)
  }))
  return out
}

/**
 * 정기 점검 줄 상태 뒤에 붙일 건수(04-architecture `checkNotes`, 13-290 ④). 기능이 꺼진 등록은 부르지 않는다. 건 모듈이 없으면 null.
 * 한 업무에 둘 이상이면 막는다.
 */
export async function checkNotesOf(ctx: Ctx, task: string): Promise<CheckNotes[NotedCheck] | null> {
  return checkNotesFrom(slots, ctx, task)
}

/** `checkNotesOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function checkNotesFrom(
  all: readonly Pick<Slot, 'id' | 'checkNotes' | 'feature'>[], ctx: Ctx, task: string,
): Promise<CheckNotes[NotedCheck] | null> {
  if (!(NOTED_CHECKS as readonly string[]).includes(task)) return null
  const loaders = all.filter(featureOn(ctx)).flatMap((s) => {
    const load = s.checkNotes?.[task as NotedCheck]
    return load ? [load] : []
  })
  if (loaders.length > 1) throw new Error(`정기 점검 ${task} 의 건수를 붙이는 모듈이 ${loaders.length}개다 — 하나여야 한다`)
  if (loaders.length === 0) return null
  return (await loaders[0]!())(ctx)
}

/**
 * 모듈에 속하지 않는 오늘 할 일 항목(13-376). 정기 점검은 업무가 여러 모듈에 걸쳐 core 가 모은다(13-249 ⑥). PC 보안 · 클라우드 · 도메인 ·
 * 보안 업데이트는 core 연동이다 — 연동하지 않은 설치처 · 볼 수 없는 사람에게는 로더가 빈 배열을 돌려준다.
 * 수집 실패는 항목이 아니라 외부 연동 오류 한 줄(13-376 ⑤)
 */
const coreToday: TodayEntry[] = [
  { zone: 'action', order: 50, can: canSeePeriodicChecks, load: () => import('@/core/ui/today-checks') },
  { zone: 'check', order: 55, load: () => import('@/core/ui/today-endpoint') },
  { zone: 'check', order: 56, can: canReadAsset, load: () => import('@/core/ui/today-domain') },
  { zone: 'check', order: 56.1, load: () => import('@/core/ui/today-cloud') },
  { zone: 'action', order: 57, load: () => import('@/core/ui/today-release') },
  // 외부 연동 오류 표시 — 모듈 연결까지 한 틀(`integrationsOf`)에서 모은다(13-383 ④ ⑤ · 리뷰 R-314)
  { zone: 'error', order: 90, load: () => import('@/core/ui/today-integration-error') },
]

/**
 * 모듈에 속하지 않는 외부 연동(13-383 ⑤) — PC 관리 프로그램 · 클라우드 · 메신저 · 업데이트 확인. 모두 최고 관리자만(읽기 함수가 본다)
 */
const coreIntegrations: IntegrationEntry[] = [
  { key: 'endpoint', order: 10, name: endpointText.failTodayName, load: async () => (await import('@/core/app/integration')).endpointProbe },
  { key: 'cloud', order: 20, name: cloudText.failTodayName, load: async () => (await import('@/core/app/integration')).cloudProbe },
  { key: 'messenger', order: 80, name: settingsText.messengerFailTodayName, load: async () => (await import('@/core/app/integration')).messengerProbe },
  { key: 'release', order: 90, name: releaseText.failTodayName, load: async () => (await import('@/core/app/integration')).releaseProbe },
]

/** `integrationsOf` 가 쓰는 등록 — 켠 기능으로 거르고 순서대로(이름 · 권한은 아직 모른다) */
export function integrationEntriesOf(ctx: Ctx): IntegrationEntry[] {
  return [...slots.flatMap((s) => stamped(s, s.integrations)), ...coreIntegrations]
    .filter(featureOn(ctx))
    .sort((a, b) => a.order - b.order)
}

/**
 * 외부 연동 상태 모으기(13-383 ⑤ · 리뷰 R-314) — 켠 기능의 등록을 순서대로 읽는다. 볼 수 없는 연결(null)은 뺀다.
 * 하나를 읽지 못하면 그 연결만 빼고 로그를 남긴다 — 나머지 연결의 실패는 그대로 보인다
 */
export async function integrationsOf(ctx: Ctx): Promise<IntegrationLine[]> {
  return integrationLinesFrom(integrationEntriesOf(ctx), ctx)
}

/** `integrationsOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function integrationLinesFrom(
  entries: readonly Pick<IntegrationEntry, 'key' | 'name' | 'load'>[], ctx: Ctx,
): Promise<IntegrationLine[]> {
  const got = await Promise.all(entries.map(async (e): Promise<IntegrationLine | null> => {
    try {
      const status = await (await e.load())(ctx)
      return status ? { key: e.key, name: e.name, status } : null
    } catch (err) {
      log.warn({ integration: e.key, ...errFields(err) }, '외부 연동 상태를 읽지 못했다')
      return null
    }
  }))
  return got.filter((x): x is IntegrationLine => x !== null)
}

/**
 * 가져올 수 있는 종류(flows/integrity 14-0) — 켠 기능 · 권한 · 추가 조건으로 거르고 순서대로. 비면 가져오기 화면은 권한 없음이다.
 * 추가 조건을 읽지 못하면 그 종류만 빼고 로그를 남긴다
 */
export async function importsOf(ctx: Ctx): Promise<ImportEntry[]> {
  return importsFrom(importEntries(), ctx)
}

/** 모듈이 등록한 가져오기 종류 전부(기능 칸을 채운 것) — 거르기 전 */
export function importEntries(): ImportEntry[] {
  return slots.flatMap((s) => stamped(s, s.imports))
}

/** `importsOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function importsFrom(all: readonly ImportEntry[], ctx: Ctx): Promise<ImportEntry[]> {
  const allowed = all.filter(featureOn(ctx)).filter((e) => e.can(ctx))
  const on = await Promise.all(allowed.map(async (e) => {
    if (!e.enabled) return true
    try {
      return await e.enabled()
    } catch (err) {
      log.warn({ importKind: e.kind, ...errFields(err) }, '가져오기 종류의 조건을 읽지 못했다')
      return false
    }
  }))
  return allowed.filter((_, i) => on[i]).sort((a, b) => a.order - b.order)
}

/** 주소의 `kind` 로 열 종류 — 없거나 가져올 수 없는 종류이면 가능한 첫 종류, 가능한 종류가 없으면 null(14-0 "선택") */
export function pickImport<T extends Pick<ImportEntry, 'kind'>>(kinds: readonly T[], kind: string | undefined): T | null {
  return kinds.find((k) => k.kind === kind) ?? kinds[0] ?? null
}

/** 모듈이 등록한 시작 순서 · 업무 안내 단계 전부(기능 칸을 채운 것) — 구조 테스트가 목록과 맞춘다 */
export function guideStepEntries(): GuideStep[] {
  return slots.flatMap((s) => stamped(s, s.guideSteps))
}

/**
 * 대시보드 시작 순서(flows/core-common 49 "표시 조건"). 숨겼거나(`dismissed`), 여섯 단계 가운데 하나라도 권한이 없거나 기능이 꺼졌으면
 * **판정을 읽지 않고** null. 판정 하나가 실패하면 그 단계만 미완료로 두고 로그를 남긴다. 모두 완료했으면 null
 */
export async function startOrderOf(ctx: Ctx, dismissed: boolean): Promise<StartOrderView | null> {
  return startOrderFrom(guideStepEntries(), ctx, dismissed)
}

/** `startOrderOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function startOrderFrom(all: readonly GuideStep[], ctx: Ctx, dismissed: boolean): Promise<StartOrderView | null> {
  if (dismissed) return null
  const allowed = all.filter((g): g is StartStep => !isTaskStep(g)).filter(featureOn(ctx)).filter((g) => g.can(ctx))
  const picked = START_ORDER.map((id) => allowed.find((g) => g.id === id))
  if (picked.some((g) => !g)) return null
  const states = await Promise.all(picked.map(async (g): Promise<GuideStepState> => {
    try {
      return await (await g!.done())(ctx)
    } catch (err) {
      log.warn({ guideStep: g!.id, ...errFields(err) }, '시작 순서 단계의 완료 여부를 읽지 못했다')
      return { done: false }
    }
  }))
  const done = states.map((x) => x.done)
  const next = nextStartStep(done)
  if (next < 0) return null
  const steps = picked.map((g, i) => {
    const a = states[i]!.action
    return {
      id: g!.id, label: g!.label, sub: g!.sub, done: done[i]!,
      button: a?.button ?? g!.button, href: a?.href ?? g!.href,
      ...(a ? {} : g!.buttonName ? { buttonName: g!.buttonName } : {}),
    }
  })
  return { steps, done: done.filter(Boolean).length, next }
}

/**
 * 업무 안내(flows/core-common 49 "업무 안내", 리뷰 R-343) — 레이아웃(서버)이 부르고 화면에는 업무 이름과 단계의 이름 · 갈 곳만 넘긴다
 * (절대 규칙 2). 권한 · 기능 · 연결된 임직원(`ctx.personId`)으로만 판정한다 — DB 를 읽지 않는다. 권한이 없거나 기능이 꺼진 단계는
 * 이름도 갈 곳도 넣지 않는다
 */
export function taskGuideOf(ctx: Ctx): TaskView[] {
  return taskGuideFrom(guideStepEntries(), ctx)
}

/** `taskGuideOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export function taskGuideFrom(all: readonly GuideStep[], ctx: Ctx): TaskView[] {
  const allowed = all.filter(isTaskStep).filter(featureOn(ctx)).filter((g) => g.can(ctx))
  const step = (id: string): TaskStepView | null => {
    const g = allowed.find((x) => x.id === id)
    if (!g) return null
    if (g.open) return { id, label: g.label, open: g.open }
    const href = typeof g.href === 'function' ? g.href(ctx) : g.href
    return href ? { id, label: g.label, href } : null
  }
  return buildTasks(taskGuideText.tasks, step, ctx.personId !== null)
}

/** 오늘 할 일 등록 — 켠 기능 · 권한으로 거르고 순서대로. 그리기는 `core/ui/today-board.tsx` */
export function todayOf(ctx: Ctx): TodayEntry[] {
  return [...slots.flatMap((s) => stamped(s, s.today)), ...coreToday]
    .filter(featureOn(ctx))
    .filter((t) => !t.can || t.can(ctx))
    .sort((a, b) => a.order - b.order)
}

export function panelsOf(ctx: Ctx, place: PanelPlace): Panel[] {
  return slots.flatMap((s) => stamped(s, s.panels))
    .filter(featureOn(ctx))
    .filter((p) => p.place === place && (!p.can || p.can(ctx)))
    .sort((a, b) => a.order - b.order)
}

/**
 * core 가 가진 설정의 검색 항목(screens.md "설정", 단계 U-6). 모듈의 것(`Slot.settings`)과 같은 모양이다.
 * 한글 · 영문 표기는 검색이 같은 말로 본다(`core/domain/settings-search.ts`) — 한쪽만 적어도 된다.
 */
const coreSettings: SettingItem[] = [
  { label: '화면 테마', path: '일반 설정', description: '라이트 · 다크 · 기기 설정 따름 가운데 선택합니다', href: '/settings#theme', keywords: ['theme', 'dark', 'light', '화면 색'] },
  { label: '받을 알림', path: '일반 설정', description: '본인이 받는 알림을 켜고 끕니다', href: '/settings#notify', keywords: ['알림 끄기', 'mute', 'notification'] },
  { label: '외부 연동', path: '관리자 설정 › 외부 연동', description: 'PC 관리 프로그램 · 클라우드 · 원격 접속 기록 · 보안 교육 · 서약 · 업무 도구 · 업데이트 확인 · 메신저 연동 상태와 마지막 수집 · 대조 시각', href: '/settings/admin/integrations', keywords: ['intune', 'jamf', 'mdm', '보안 상태', '연동', 'integration', 'aws', '클라우드', 'cloud', 'vpn', '원격 접속', 'ztna', 'xapi', 'lrs', 'docusign', '교육', '서약', 'google', 'google workspace', 'microsoft 365', 'm365', '업데이트 확인'], can: isSuperadmin },
  { label: '화면 안내', path: '일반 설정', description: '닫아 둔 화면 안내를 다시 봅니다', href: '/settings#guides', keywords: ['사용 안내', '도움말', 'guide'] },
  { label: '회사명', path: '관리자 설정 › 회사 정보', description: '로그인 화면 제목 아래에 보이는 회사 이름', href: '/settings/admin/company#company-name', keywords: ['회사', 'company'], can: canReadCompany },
  { label: '자산번호 양식', path: '관리자 설정 › 회사 정보', description: '새 자산에 붙는 번호의 모양과 일련번호', href: '/settings/admin/company#asset-no', keywords: ['자산번호', '번호', 'asset number', 'seq'], can: canReadCompany },
  { label: '알림 수신 계정', path: '관리자 설정 › 알림 · 메신저', description: '알림 종류마다 수신 계정을 지정합니다', href: '/settings/admin/notify#receivers', keywords: ['수신 계정', '수신', 'notification'], can: canReadNotifySettings },
  { label: '메신저 발송', path: '관리자 설정 › 알림 · 메신저', description: '알림 종류별 메신저 발송 켜기 · 끄기', href: '/settings/admin/notify#receivers', keywords: ['channel', '채널', 'slack', 'teams', 'google chat'], can: canReadNotifySettings },
  { label: '메신저 연결', path: '관리자 설정 › 외부 연동', description: '메신저 선택 · 웹훅 주소 · Slack 발송 채널 · 연결 상태와 테스트 발송', href: '/settings/admin/integrations#messenger', keywords: ['webhook', '채널', 'channel', '토큰', '테스트 발송', '연결 상태', 'slack', 'microsoft teams', 'teams', 'google chat'], can: isSuperadmin },
  { label: '권한 그룹', path: '최고 관리자 설정', description: '권한 그룹을 만들고 항목별 단계를 정합니다', href: '/admin/groups', keywords: ['그룹', 'group'], can: canManagePermissions },
  { label: '정보 공개 범위', path: '최고 관리자 설정', description: '정보마다 일반 사용자 · 관리 책임자에게 보일지 정합니다', href: '/admin/visibility', keywords: ['공개', '숨김', '개인정보', 'visibility'], can: canManagePermissions },
  { label: '권한 변경 기록', path: '최고 관리자 설정', description: '권한 변경 이력과 실제 권한 내보내기', href: '/admin/log', keywords: ['기록', '내보내기', '권한 검토', 'csv'], can: canManagePermissions },
  { label: '사용자 계정', path: '계정', description: '로그인 계정 생성 · 사용자별 권한 · IP 제한 적용 · 최고 관리자 이관과 해제', href: '/admin/users', keywords: ['권한', '사용자별 권한', '권한 부여', '계정 만들기', 'ip 제한 적용', '최고 관리자 지정', '최고 관리자 변경'], can: canManagePermissions },
]

/** 검색 결과의 묶음 순서 — 일반 설정 → 관리자 설정 → 최고 관리자 설정 → 그 밖(왼쪽 메뉴의 화면). 묶음 안은 적은 순서다. */
const SETTINGS_RANK = ['일반 설정', '관리자 설정', '최고 관리자 설정']
const rankOf = (path: string) => {
  const i = SETTINGS_RANK.indexOf(path.split(' › ')[0]!)
  return i < 0 ? SETTINGS_RANK.length : i
}

/**
 * 설정 검색의 대상 — core 와 모듈의 항목을 합쳐 **권한으로 거른 목록만** 내려보낸다(step-U U-6). 숨긴 메뉴가 검색으로
 * 드러나지 않는다. `can` 은 화면으로 나가지 않는다.
 */
export function settingsOf(ctx: Ctx): Omit<SettingItem, 'can'>[] {
  return [...coreSettings, ...slots.flatMap((s) => stamped(s, s.settings))]
    .filter(featureOn(ctx))
    .filter((i) => !i.can || i.can(ctx))
    .map(({ label, path, description, href, keywords }) => ({ label, path, description, href, keywords }))
    .map((item, at) => ({ item, at }))
    .sort((a, b) => rankOf(a.item.path) - rankOf(b.item.path) || a.at - b.at)
    .map(({ item }) => item)
}

/** 모든 모듈이 선언한 정보 — 묶음 순서(core)와 묶음 안 순서로 늘어놓는다. 최고 관리자 설정이 그린다. */
export function visibilityFieldsOf(): FieldSpec[] {
  return sortFields(slots.flatMap((s) => s.visibility ?? []))
}

/**
 * 사람들이 관리 책임자로 맡은 객체 — 모든 모듈의 것을 사람마다 합친다(05-questions U2-2).
 * 한 사람 단위는 이 위의 얇은 호출이다: `(await managedByOf(ctx, [id])).get(id) ?? []`.
 */
export async function managedByOf(ctx: Ctx, personIds: string[]): Promise<Map<string, ManagedItem[]>> {
  const out = new Map<string, ManagedItem[]>()
  const want = [...new Set(personIds)]
  if (want.length === 0) return out
  const loaders = slots.filter(featureOn(ctx)).flatMap((s) => (s.managedBy ? [s.managedBy] : []))
  for (const part of await Promise.all(loaders.map((l) => l(ctx, want)))) {
    for (const [pid, items] of part) out.set(pid, [...(out.get(pid) ?? []), ...items])
  }
  return out
}

/**
 * 업체 이름 제안(04-architecture `vendorNames`) — 건 모듈들의 목록을 합쳐 중복 없이 가나다순. 기능이 꺼진 모듈은 빠진다.
 * 한 모듈이 실패하면 빈 목록으로 둔다 — 제안이 없어도 글로 적을 수 있다
 */
export async function vendorNamesOf(ctx: Ctx): Promise<string[]> {
  const loaders = slots.filter(featureOn(ctx)).flatMap((s) => (s.vendorNames ? [s.vendorNames] : []))
  const lists = await Promise.all(loaders.map(async (l) => (await l())(ctx).catch(() => [] as string[])))
  return [...new Set(lists.flat().map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'))
}

/**
 * 자산 상세 "라이프사이클" 축의 위 층 날(03-decisions 13-252 · 리뷰 R-190). 한 모듈이 실패하면 그 모듈의 날만 빼고 화면은 그린다 —
 * 조각 하나의 실패가 화면을 깨지 않는다(05-questions U2-1 과 같은 규칙)
 */
export async function assetDaysOf(ctx: Ctx, assetId: string): Promise<AssetDay[]> {
  return assetDaysFrom(slots, ctx, assetId)
}

/** `assetDaysOf` 의 몸통 — 등록을 받아 테스트가 가짜 등록으로도 돌린다 */
export async function assetDaysFrom(all: readonly (Pick<Slot, 'id' | 'assetDays'> & { feature?: FeatureId })[], ctx: Ctx, assetId: string): Promise<AssetDay[]> {
  const parts = await Promise.all(all.map(async (s) => {
    if (!s.assetDays || !featureOn(ctx)(s)) return []
    try {
      return await s.assetDays(ctx, assetId)
    } catch (err) {
      log.warn({ module: s.id, ...errFields(err) }, '자산 라이프사이클 날을 읽지 못했다')
      return []
    }
  }))
  return parts.flat()
}

/** 이 자산 상세에 보일 동작. 화면은 core 만 부르고 상대 모듈을 모른다. */
export function assetActionsOf(ctx: Ctx, asset: AssetBrief): { label: string; href: string }[] {
  return slots
    .flatMap((s) => stamped(s, s.assetActions))
    .filter(featureOn(ctx))
    .filter((a) => a.can(ctx, asset))
    .sort((a, b) => a.order - b.order)
    .map((a) => ({ label: a.label, href: a.href(asset.id) }))
}

/**
 * 본인 임직원 상세의 보유 자산 한 줄에 표시할 동작(03-decisions 13-408 · 리뷰 R-361). `onPerson` 으로 등록한 동작만, 자산 상세와 같은
 * `can` 으로 판정하고, 자산의 사용자가 보는 사람 본인일 때만 낸다 — 관리 권한이 있어도 남의 자산 줄에는 없다.
 */
export function personAssetActionsOf(ctx: Ctx, asset: AssetBrief): { label: string; href: string }[] {
  if (ctx.personId === null || asset.holderId !== ctx.personId) return []
  return slots
    .flatMap((s) => stamped(s, s.assetActions))
    .filter((a) => a.onPerson === true)
    .filter(featureOn(ctx))
    .filter((a) => a.can(ctx, asset))
    .sort((a, b) => a.order - b.order)
    .map((a) => ({ label: a.label, href: a.href(asset.id) }))
}

/** 기능을 끌 때 사라지는 것의 수(03-decisions 13-341 ② — 확인 창의 숫자 줄) */
export type FeatureFootprint = { menus: number; tabs: number; checks: number; assetParts: number; cards: number }

/**
 * 그 기능에 붙은 등록 수 — 메뉴(사이드바 · 프로필) · 탭 · 정기 점검 줄 · 자산 상세 구획(조각 · 라이프사이클 날) · 대시보드 카드(조각).
 * 사람의 권한과 관계없이 등록 그대로 센다 — 설치처 전체에 걸리는 설정이라서다
 */
export function featureFootprint(id: FeatureId): FeatureFootprint {
  const navs = allNavs().filter((n) => n.feature === id)
  const panels = slots.flatMap((s) => stamped(s, s.panels)).filter((p) => p.feature === id)
  return {
    menus: navs.filter((n) => !n.group).length,
    tabs: navs.filter((n) => n.group).length,
    checks: CHECK_TASKS.filter((t) => checkFeatureOf(t) === id).length,
    assetParts: panels.filter((p) => p.place === 'asset.detail').length + slots.filter((s) => s.assetDays && s.feature === id).length,
    cards: panels.filter((p) => p.place.startsWith('dashboard.')).length + slots.flatMap((s) => stamped(s, s.today)).filter((t) => t.feature === id).length,
  }
}

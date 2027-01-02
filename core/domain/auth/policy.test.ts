// 권한 판정의 안쪽(단계 U-3, 07-permissions "권한 항목과 단계" · "동작이 어느 항목을 따르나").
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AREAS, MAX_LEVEL, NO_PERMS, SYSTEM_CTX, effectivePerms, isGrantable, type Area, type Perms } from './ctx'
import * as policy from './policy'
import { diffPerms, grantsFor, groupRows, levelCounts } from './perm-change'
import { ASSET_MANAGER, asCtx, asSuper, asUser, withVisibility } from '@/tests/ctx'
import type { Ctx } from './ctx'
import { CHECK_TASKS, type CheckTask } from '../periodic-check'
import { DEFAULT_ON, FEATURES, isFeatureOn, type FeatureId } from '../features'

describe('조회 · 삭제 단계가 나뉜다(05-questions U3-9)', () => {
  it('수정만 받은 사람은 지우지 못하고, 조회만 받은 사람은 목록만 본다', () => {
    const edit = asCtx('u', { software: 2, directory: 2, job_grade: 2, classification: 2 })
    expect([policy.canManageAccount(edit), policy.canDeleteSoftware(edit)]).toEqual([true, false])
    expect([policy.canManageDirectory(edit), policy.canDeleteOrg(edit)]).toEqual([true, false])
    expect([policy.canManageJobGrade(edit), policy.canDeleteJobRole(edit)]).toEqual([true, false])
    expect([policy.canManageClassification(edit), policy.canDeleteClassification(edit)]).toEqual([true, false])
    const view = asCtx('u', { loss: 1, asset: 1, export: 1 })
    expect([policy.canReadLoss(view), policy.canJudgeLoss(view)]).toEqual([true, false])
    expect([policy.canReadAudit(view), policy.canRunAudit(view)]).toEqual([true, false])
    expect([policy.canReadExports(view), policy.canExport(view)]).toEqual([true, false])
  })
})

describe('단계는 위가 아래를 포함한다(03-decisions 7-1)', () => {
  it('삭제를 주면 수정 · 조회도 된다 — 수정을 주면 조회도 된다', () => {
    const del = asCtx('u', { cost: 3 })
    expect([policy.canSeeCost(del), policy.canManageCost(del), policy.canDeleteContract(del)]).toEqual([true, true, true])
    const edit = asCtx('u', { cost: 2 })
    expect([policy.canSeeCost(edit), policy.canManageCost(edit), policy.canDeleteContract(edit)]).toEqual([true, true, false])
    const read = asCtx('u', { cost: 1 })
    expect([policy.canSeeCost(read), policy.canManageCost(read), policy.canDeleteContract(read)]).toEqual([true, false, false])
    expect(policy.canSeeCost(asUser('u'))).toBe(false)
  })

  it('최고 단계를 넘는 값은 저장되지 않고, 들어와도 판정에서 깎인다', () => {
    expect(isGrantable('login_log', 2)).toBe(false)
    expect(isGrantable('login_log', 1)).toBe(true)
    expect(isGrantable('asset', 0)).toBe(false)
    expect(effectivePerms([{ area: 'change_log', level: 3 }, { area: 'nope', level: 3 }]).change_log).toBe(1)
    expect(groupRows({ access_security: 3 }).overMax).toEqual(['access_security'])
  })

  it('그룹 둘의 권한은 항목마다 높은 쪽을 따른다', () => {
    const p = effectivePerms([
      { area: 'asset', level: 1 }, { area: 'cost', level: 3 },
      { area: 'asset', level: 3 }, { area: 'cost', level: 1 }, { area: 'loss', level: 2 },
    ])
    expect(p).toMatchObject({ asset: 3, cost: 3, loss: 2, software: 0 })
  })

  it('개별 추가는 그룹보다 높은 칸만 — 낮게 고르면 낮출 수 없다고 돌려준다', () => {
    const fromGroups: Perms = { ...NO_PERMS, asset: 2, cost: 1 }
    expect(grantsFor({ asset: 2, cost: 3, loss: 1 }, fromGroups)).toEqual({ grants: { cost: 3, loss: 1 }, lowered: [], overMax: [] })
    expect(grantsFor({ asset: 1 }, fromGroups).lowered).toEqual(['asset'])
    expect(grantsFor({ change_log: 2 }, fromGroups).overMax).toEqual(['change_log'])
  })

  it('단계마다 항목 수와 바뀐 항목', () => {
    expect(levelCounts(ASSET_MANAGER)).toEqual({ delete: 5, edit: 2, read: 4, none: 2 })
    expect(diffPerms(ASSET_MANAGER, { ...ASSET_MANAGER, cost: 3 })).toEqual([{ area: 'cost', before: 1, after: 3 }])
  })
})

/**
 * 마이그레이션 전후로 옛 ADMIN 이 할 수 있던 일이 같다 — 비용 · 계약만 조회로 내려간다(07-permissions "권한 항목과 단계",
 * 05-questions U3-1). 2026-11-23 까지의 판정은 "ADMIN 이상" · "SUPERADMIN 만" · "누구나" 셋이었다.
 */
describe('옛 ADMIN 과 기본 그룹 "자산 담당자"', () => {
  const am = asCtx('u', ASSET_MANAGER)
  const obj = { contractId: null, hasCost: false, holderId: 'someone-else' }
  const call = (name: string, ctx: typeof am) => {
    const fn = (policy as unknown as Record<string, (...a: unknown[]) => boolean>)[name]!
    return fn(ctx, obj)
  }

  /** 2026-11-23 까지 `isAdminOrSuperadmin` 이던 판정 — 자산 담당자가 지금도 한다. */
  const WAS_ADMIN = [
    'canManageClassification', 'canReadChangeLog', 'canSeeFullAssetHistory', 'canManageDirectory', 'canManageJobGrade',
    'canRegisterAsset', 'canWriteAsset', 'canManageAccount', 'canReadAllAccounts', 'canSeeCost', 'canManageEol',
    'canWriteAttachment', 'canExport', 'canReadExport', 'canReportLost', 'canJudgeLoss', 'canRunAudit', 'canImportAssets',
    // 조회 · 삭제 단계의 판정(05-questions U3-9) — 옛 ADMIN 은 한 판정으로 함께 하던 일이다
    'canDeleteSoftware', 'canDeleteOrg', 'canDeleteJobRole', 'canDeleteClassification', 'canReadLoss', 'canReadAudit', 'canReadExports', 'canSeePeriodicChecks',
    // 단계 U-5 — 그 소프트웨어의 할당 · 해제(관리 책임자도), 첨부 지우기를 올리기와 가름
    'canManageAccountOf', 'canDeleteAttachment',
  ]
  /** 비용 · 계약만 조회로 내려갔다 — 최고 관리자가 그룹에서 삭제로 올리면 지금과 같아진다. */
  const COST_EDIT = ['canManageCost', 'canDeleteContract']
  /** 2026-11-23 까지도 최고 관리자 전용이던 판정 — 자산 담당자는 지금도 못 한다. */
  const SUPER_ONLY = [
    'canMarkPersonLeft', 'canDisposeAsset', 'canSeeLoginLog', 'canManageIpGuard', 'canReleaseBlock', 'canRevertImport',
    'canAssignNotification', 'canManagePermissions', 'canSetSuperadmin', 'canSetIpRestriction', 'notifiesNewDevice',
    'canReadIpGuard', 'canAddIpAllow', 'canAssignManager',
    // 의견함(리뷰 R-46, 07-permissions "최고 관리자 전용")
    'canManageFeedback',
    // 네트워크 구성도(리뷰 R-191, 03-decisions 13-253)
    'canManageNetworkMap',
    // 접속 위치 기록(리뷰 R-195, 03-decisions 13-257 ⑤) — 보기는 로그인 이력 조회와 같고, 설정은 최고 관리자만
    'canManageAccessLocation', 'canSeeAccessLocation', 'canReadAccessNotice',
    // 비밀번호 최소 길이(리뷰 R-285, 03-decisions 13-338) — `access_security` 수정. 자산 담당자 기본값에는 접속 보안이 없다
    'canSetPasswordLength',
  ]

  /**
   * 관리자 설정의 새 판정(단계 U-6, 07-permissions "코드"). 자산 담당자는 회사 정보 · 알림 · Slack 을 **조회만** 한다 —
   * 기본값이 `company` 조회 · `notify` 조회 · `access_security` 없음이다.
   */
  const ADMIN_SETTINGS: Record<string, boolean> = {
    canReadCompany: true, canEditCompany: false, canReadNotifySettings: true, canOpenAdminSettings: true,
  }

  it('관리자 설정 — 자산 담당자는 회사 정보 · 알림 · Slack 탭을 보되 저장하지 못한다', () => {
    for (const [n, want] of Object.entries(ADMIN_SETTINGS)) expect(call(n, am), n).toBe(want)
    for (const n of Object.keys(ADMIN_SETTINGS)) expect(call(n, asSuper('u')), n).toBe(true)
    // 아무 권한도 없는 사람에게는 관리자 설정이 열리지 않는다(프로필 메뉴에도 없다)
    expect(call('canOpenAdminSettings', asCtx('u', {}))).toBe(false)
    // 접속 보안 조회만 있어도 관리자 설정은 열린다 — 그 탭 하나만 보인다
    expect(call('canOpenAdminSettings', asCtx('u', { access_security: 1 }))).toBe(true)
  })

  it('옛 ADMIN 의 판정은 자산 담당자도 한다', () => {
    for (const n of WAS_ADMIN) expect(call(n, am), n).toBe(true)
  })

  it('비용 · 계약 편집 · 지우기만 내려갔다 — cost 삭제를 더하면 같아진다', () => {
    for (const n of COST_EDIT) expect(call(n, am), n).toBe(false)
    for (const n of COST_EDIT) expect(call(n, asCtx('u', { ...ASSET_MANAGER, cost: 3 })), n).toBe(true)
  })

  /** 전사 공개에서 `job_grade` 조회로 좁힌 판정(03-decisions 13-171 ①, 리뷰 R-75) — 자산 담당자 기본값(삭제)은 그대로 한다. */
  const JOB_GRADE_READ = ['canReadJobGrade']

  it('직무 및 보안 등급 조회는 job_grade 조회부터 — 아무 권한 없는 사람은 못 한다(13-171 ①)', () => {
    for (const n of JOB_GRADE_READ) {
      expect(call(n, am), n).toBe(true)
      expect(call(n, asSuper('u')), n).toBe(true)
      expect(call(n, asCtx('u', { job_grade: 1 })), n).toBe(true)
      expect(call(n, asCtx('u', {})), n).toBe(false)
      // 임직원 · 조직 권한은 직무 화면을 열지 않는다 — 항목이 따로다(05-questions X-2)
      expect(call(n, asCtx('u', { directory: 3 })), n).toBe(false)
    }
  })

  it('최고 관리자 전용이던 것은 지금도 자산 담당자가 못 한다', () => {
    for (const n of SUPER_ONLY) expect(call(n, am), n).toBe(false)
    for (const n of SUPER_ONLY) expect(call(n, asSuper('u')), n).toBe(true)
  })

  it('목록이 policy.ts 의 판정을 빠짐없이 덮는다 — 새 판정이 생기면 여기에 줄을 더한다', () => {
    const always = ['canReadClassification', 'canReadDirectory', 'canReadAsset', 'canReadSoftware', 'canReadEol', 'canReadAttachment', 'canReadInbox', 'canSendFeedback']
    const special = ['isSuperadmin', 'isIpRestricted', 'canReceive', 'canSeeField', 'canAcceptManager', 'canRequestAccount', 'isAssignableKind', 'canCheckTask',
      // 주요 직무자 명단 다운로드(리뷰 R-255) — 정기 점검 줄 판정(`canCheckTask`)을 그대로 따른다. 기능이 꺼져 있으면 최고 관리자도 못 한다
      'canReadKeyRoleList',
      // 정기 점검 자동 완료(13-385 ④ · 리뷰 R-317) — 출처마다 다르다. 아래 따로 본다
      'canAutoCompleteCheck',
      // 변경 이력 대상 링크(13-404 ④ · 리뷰 R-357) — 대상 종류마다 그 상세의 조회 판정을 따른다. 아래 따로 본다
      'canOpenChangeTarget',
      // 조회 권한이 있는 사람에게도 숨긴 정보(리뷰 R-426) — 정보 공개 범위의 저장값을 본다. 아래 canSeeField 와 함께 본다
      'isHiddenFromReaders']
    const exported = Object.entries(policy).filter(([, v]) => typeof v === 'function').map(([k]) => k).sort()
    expect(exported).toEqual([...WAS_ADMIN, ...COST_EDIT, ...SUPER_ONLY, ...Object.keys(ADMIN_SETTINGS), ...JOB_GRADE_READ, ...always, ...special].sort())
  })

  it('마이그레이션이 넣는 "자산 담당자" 의 단계가 07-permissions 의 기본값과 같다', () => {
    const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261124053000_permission_groups/migration.sql'), 'utf8')
    const block = /CROSS JOIN \(VALUES([\s\S]*?)\) AS v\(area, level\)/.exec(sql)
    expect(block, 'migration.sql 에서 자산 담당자 단계를 못 읽었다').not.toBeNull()
    const got = Object.fromEntries([...block![1]!.matchAll(/\('(\w+)',\s*(\d)\)/g)].map((m) => [m[1], Number(m[2])]))
    const want = Object.fromEntries(AREAS.filter((a) => ASSET_MANAGER[a] > 0).map((a) => [a, ASSET_MANAGER[a]]))
    expect(got).toEqual(want)
  })
})

describe('정기 점검 자동 완료 권한(03-flows 26 "자동 완료", 13-385 ④)', () => {
  it('회차 마감은 `asset` 수정이면 남기고, 구성도 · 교육 이수는 그 업무를 기록할 수 있는 사람만', () => {
    const am = asCtx('u', ASSET_MANAGER)
    expect([policy.canAutoCompleteCheck(am, 'AUDIT'), policy.canCheckTask(am, 'ASSET_AUDIT')]).toEqual([true, false])
    expect(policy.canAutoCompleteCheck(am, 'NETWORK_MAP')).toBe(false)
    expect(policy.canAutoCompleteCheck(am, 'TRAINING_IMPORT')).toBe(policy.canCheckTask(am, 'TRAINING_REVIEW'))
    expect(policy.canAutoCompleteCheck(asCtx('u', { asset: 1 }), 'AUDIT')).toBe(false)
    expect(['AUDIT', 'NETWORK_MAP', 'TRAINING_IMPORT'].every((v) => policy.canAutoCompleteCheck(asSuper('u'), v as 'AUDIT'))).toBe(true)
  })
})

describe('정기 점검 기록 권한 — 업무 정의로 옮긴 뒤에도 변경 전과 같다(리뷰 R-318)', () => {
  // 변경 전(main 0a83dc42) `CHECK_FEATURE` 와 `canCheckTaskRole` 삼항을 그대로 옮긴 기준
  const OLD_FEATURE: Partial<Record<CheckTask, FeatureId>> = {
    MONTHLY_EXPORT: 'monthly-export', ASSET_AUDIT: 'inventory-audit', NETWORK_MAP_REVIEW: 'network-map', KEY_ROLE_REVIEW: 'key-roles',
    DR_TEST: 'recovery-plan', PUBLIC_SERVER_REVIEW: 'public-servers', SECURITY_SYSTEM_REVIEW: 'security-systems', INSTALL_LOCATION_REVIEW: 'location-review',
    PROTECTIVE_EQUIPMENT_REVIEW: 'protective-equipment', SEGREGATION_REVIEW: 'segregation-review', WIRELESS_REVIEW: 'wireless-check',
    WORKPLACE_REVIEW: 'workplace-check', INTERNET_CONTROL_REVIEW: 'internet-control', VENDOR_SECURITY_REVIEW: 'vendor-security',
    SITE_WORK_REVIEW: 'site-work', VIOLATION_REVIEW: 'violation-action', INCIDENT_DRILL_REVIEW: 'incident-drill',
  }
  const oldRole = (ctx: Ctx, task: CheckTask) =>
    task === 'LOG_REVIEW' ? policy.canSeeLoginLog(ctx) : task === 'MONTHLY_EXPORT' ? policy.canReadExports(ctx)
      : task === 'TRAINING_REVIEW' ? policy.canManageDirectory(ctx)
      : task === 'SOFTWARE_REVIEW' ? policy.canManageAccount(ctx) : policy.isSuperadmin(ctx)
  const oldCan = (ctx: Ctx, task: CheckTask) => {
    const f = OLD_FEATURE[task]
    return (!f || isFeatureOn(ctx.features, f)) && oldRole(ctx, task)
  }

  it('업무 29종 × 사람 · 켠 기능의 조합마다 판정이 같다', () => {
    const people: Ctx[] = [
      asUser('u'), asSuper('s'), asCtx('u', ASSET_MANAGER), asCtx('u', { login_log: 1 }), asCtx('u', { export: 1 }),
      asCtx('u', { directory: 1 }), asCtx('u', { directory: 2 }), asCtx('u', { software: 1 }), asCtx('u', { software: 2 }), SYSTEM_CTX,
    ]
    const sets: (ReadonlySet<FeatureId> | undefined)[] = [undefined, new Set(), new Set(FEATURES.map((f) => f.id)), new Set(DEFAULT_ON)]
    let n = 0
    for (const base of people) for (const features of sets) {
      const ctx = { ...base, features }
      for (const t of CHECK_TASKS) {
        expect([t, policy.canCheckTask(ctx, t)]).toEqual([t, oldCan(ctx, t)])
        n++
      }
      expect(policy.canSeePeriodicChecks(ctx)).toBe(CHECK_TASKS.some((t) => oldCan(ctx, t)))
    }
    expect(n).toBe(29 * people.length * sets.length)
  })
})

describe('시스템 ctx(05-questions X-4)', () => {
  it('모든 항목 최고 단계, 역할은 USER, 사람 아님, IP 제한 아님', () => {
    expect(SYSTEM_CTX).toMatchObject({ role: 'USER', personId: null, ipRestricted: false, visibility: {} })
    for (const a of AREAS) expect(SYSTEM_CTX.perms[a as Area], a).toBe(MAX_LEVEL[a as Area])
    expect(policy.canDeleteContract(SYSTEM_CTX)).toBe(true)
    // 최고 관리자 전용 동작은 시스템 ctx 로도 하지 않는다 — 사람이 해야 하는 일이다
    expect(policy.canDisposeAsset(SYSTEM_CTX)).toBe(false)
  })
})

describe('정보 공개 범위 — canSeeField(07-permissions "정보 공개 범위", 단계 U-4)', () => {
  const cost = { key: 'cost.amount', area: 'cost', defaults: { general: false, manager: false } } as const
  const holder = { key: 'asset.holder', area: 'asset', defaults: { general: false, manager: true } } as const
  const loginId = { key: 'shared.loginId', area: 'software', defaults: { general: false, manager: true } } as const

  it('그 항목의 조회 권한이 있으면 저장값과 관계없이 늘 보인다 — 최고 관리자 · 시스템 ctx 도', () => {
    const shut = { 'cost.amount': { general: false, manager: false } }
    expect(policy.canSeeField(withVisibility(asCtx('u', { cost: 1 }), shut), cost)).toBe(true)
    expect(policy.canSeeField(withVisibility(asSuper('u'), shut), cost)).toBe(true)
    expect(policy.canSeeField(SYSTEM_CTX, cost)).toBe(true)
  })

  it('저장값이 없으면 선언의 기본값 — 비용은 숨김, 최고 관리자가 공개로 바꾸면 cost 권한이 없어도 보인다(X-1)', () => {
    const u = asUser('u', 'p1')
    expect(policy.canSeeField(u, cost)).toBe(false)
    expect(policy.canSeeField(withVisibility(u, { 'cost.amount': { general: true, manager: false } }), cost)).toBe(true)
    // 다른 열쇠의 저장값은 이 정보에 닿지 않는다
    expect(policy.canSeeField(withVisibility(u, { 'cost.purchase': { general: true, manager: true } }), cost)).toBe(false)
  })

  it('본인 예외 — 자기 자산의 사용자는 늘 보이고, 남의 것과 사람 연결이 없는 계정은 일반 사용자 칸을 따른다(U4-3)', () => {
    expect(policy.canSeeField(asUser('u', 'p1'), holder, { holderId: 'p1' })).toBe(true)
    expect(policy.canSeeField(asUser('u', 'p1'), holder, { holderId: 'p2' })).toBe(false)
    expect(policy.canSeeField(asUser('u', null), holder, { holderId: null })).toBe(false)
    expect(policy.canSeeField(withVisibility(asUser('u', 'p1'), { 'asset.holder': { general: true, manager: true } }), holder, { holderId: 'p2' })).toBe(true)
  })

  it('맡은 객체의 관리 책임자는 관리 책임자 칸을 따른다 — 공용 계정은 책임자를 넘긴다(X-7)', () => {
    const me = asUser('u', 'p1')
    expect(policy.canSeeField(me, loginId, { managerId: 'p1' })).toBe(true)
    expect(policy.canSeeField(me, loginId, { managerId: 'p2' })).toBe(false)
    expect(policy.canSeeField(me, loginId)).toBe(false)
    const off = withVisibility(me, { 'shared.loginId': { general: false, manager: false } })
    expect(policy.canSeeField(off, loginId, { managerId: 'p1' })).toBe(false)
    // 사람 연결이 없는 계정은 누구의 관리 책임자도 아니다 — 비어 있는 책임자와 맞아떨어지지 않는다
    expect(policy.canSeeField(asUser('u', null), loginId, { managerId: null })).toBe(false)
  })

  describe('조회 권한이 있는 사람에게도 숨기는 정보(readersOnly, 리뷰 R-426)', () => {
    const forecast = { key: 'cost.forecast', area: 'cost', defaults: { general: false, manager: false }, readersOnly: true } as const
    const hide = { 'cost.forecast': { general: false, manager: false, reader: false } }
    const show = { 'cost.forecast': { general: false, manager: false, reader: true } }
    const top = asCtx('u', { cost: 3 }, 'p1')

    it('저장값이 없거나 보임이면 지금처럼 조회 권한이 있는 사람에게 보인다', () => {
      for (const ctx of [asCtx('u', { cost: 1 }), top, asSuper('u'), SYSTEM_CTX]) {
        expect([policy.canSeeField(ctx, forecast), policy.isHiddenFromReaders(ctx, forecast)]).toEqual([true, false])
        expect(policy.canSeeField(withVisibility(ctx, show), forecast)).toBe(true)
      }
      expect(policy.canSeeField(asUser('u', 'p1'), forecast)).toBe(false)
    })

    it('숨김이면 비용 권한의 최고 단계 · 그 객체의 관리 책임자도 보지 못하고 최고 관리자만 본다', () => {
      for (const ctx of [asCtx('u', { cost: 1 }), top, asUser('u', 'p1')]) {
        const c = withVisibility(ctx, hide)
        expect([policy.canSeeField(c, forecast, { managerId: 'p1' }), policy.isHiddenFromReaders(c, forecast)]).toEqual([false, true])
      }
      expect(policy.canSeeField(withVisibility(asSuper('u'), hide), forecast)).toBe(true)
    })

    it('선언하지 않은 정보는 저장값에 `reader` 가 섞여 있어도 항상 보인다', () => {
      expect(policy.canSeeField(withVisibility(top, { 'cost.amount': { general: false, manager: false, reader: false } }), cost)).toBe(true)
    })
  })
})

describe('관리 책임자 판정(07-permissions "관리 책임자가 맡은 객체에 할 수 있는 것", 단계 U-5)', () => {
  it('그 소프트웨어의 관리 책임자는 권한 없이도 할당 · 해제한다 — 남의 것 · 사람 연결이 없는 계정은 못 한다', () => {
    const me = asUser('u', 'p1')
    expect(policy.canManageAccountOf(me, { managerId: 'p1' })).toBe(true)
    expect(policy.canManageAccountOf(me, { managerId: 'p2' })).toBe(false)
    expect(policy.canManageAccountOf(me, { managerId: null })).toBe(false)
    expect(policy.canManageAccountOf(asUser('u', null), { managerId: null })).toBe(false)
    expect(policy.canManageAccountOf(asCtx('u', { software: 2 }), { managerId: 'p2' })).toBe(true)
    expect(policy.canManageAccountOf(asCtx('u', { software: 1 }), { managerId: 'p2' })).toBe(false)
  })

  it('지정은 최고 관리자만, 이관 확인은 지정된 본인만 — 권한 항목과 관계없다(03-decisions 8-3)', () => {
    expect(policy.canAssignManager(asCtx('u', { software: 3, asset: 3 }))).toBe(false)
    expect(policy.canAssignManager(asSuper('u'))).toBe(true)
    expect(policy.canAcceptManager(asUser('u', 'p1'), { managerPendingId: 'p1' })).toBe(true)
    expect(policy.canAcceptManager(asSuper('u', 'p2'), { managerPendingId: 'p1' })).toBe(false)
    expect(policy.canAcceptManager(asUser('u', null), { managerPendingId: null })).toBe(false)
  })

  it('하드웨어 자산은 `asset` 수정 또는 그 자산의 관리 책임자가 고친다 — 맡은 사람이 없는 자산은 권한만 본다(단계 U-5b)', () => {
    const me = asUser('u', 'p1')
    expect(policy.canWriteAsset(me, { managerId: 'p1' })).toBe(true)
    expect(policy.canWriteAsset(me, { managerId: 'p2' })).toBe(false)
    expect(policy.canWriteAsset(me, { managerId: null })).toBe(false)
    expect(policy.canWriteAsset(asUser('u', null), { managerId: null })).toBe(false)
    expect(policy.canWriteAsset(asCtx('u', { asset: 2 }), { managerId: null })).toBe(true)
    // 첨부 올리기는 같은 판정 — 자산을 넘기지 않으면 관리 책임자로 보지 않는다
    expect(policy.canWriteAttachment(me, { contractId: null }, { managerId: 'p1' })).toBe(true)
    expect(policy.canWriteAttachment(me, { contractId: null })).toBe(false)
  })

  it('요청 보내기와 자기 요청 취소는 자기 것만 — 최고 관리자도 남의 것은 못 한다(05-questions U5-8)', () => {
    expect(policy.canRequestAccount(asUser('u', 'p1'), { personId: 'p1' })).toBe(true)
    expect(policy.canRequestAccount(asUser('u', 'p1'), { personId: 'p2' })).toBe(false)
    expect(policy.canRequestAccount(asSuper('u', 'p2'), { personId: 'p1' })).toBe(false)
    expect(policy.canRequestAccount(asCtx('u', { software: 3 }, null), { personId: 'p1' })).toBe(false)
  })

  it('첨부 — 관리 책임자는 맡은 자산에 올리되 지우지 못하고, 계약 첨부 지우기는 cost 삭제다(05-questions U5-3)', () => {
    const asset = { contractId: null }
    const me = asUser('u', 'p1')
    expect(policy.canWriteAttachment(me, asset, { managerId: 'p1' })).toBe(true)
    expect(policy.canWriteAttachment(me, asset, { managerId: 'p2' })).toBe(false)
    expect(policy.canWriteAttachment(me, asset)).toBe(false)
    expect(policy.canDeleteAttachment(me, asset)).toBe(false)
    expect([policy.canWriteAttachment(asCtx('u', { asset: 2 }), asset), policy.canDeleteAttachment(asCtx('u', { asset: 2 }), asset)]).toEqual([true, false])
    expect(policy.canDeleteAttachment(asCtx('u', { asset: 3 }), asset)).toBe(true)
    const contract = { contractId: 'c' }
    expect([policy.canWriteAttachment(asCtx('u', { cost: 2 }), contract), policy.canDeleteAttachment(asCtx('u', { cost: 2 }), contract)]).toEqual([true, false])
    expect(policy.canDeleteAttachment(asCtx('u', { cost: 3 }), contract)).toBe(true)
  })
})

describe('변경 이력 대상 링크 — 대상 종류마다 그 상세의 조회 권한(13-404 ④ · 리뷰 R-357)', () => {
  it('계약은 비용 조회, 직무는 직무 및 보안 등급 조회가 있어야 링크다. 전사 공개 상세는 누구나, 상세가 없는 종류는 링크가 아니다', () => {
    const changeOnly = asCtx('u', { change_log: 1 })
    expect(policy.canOpenChangeTarget(changeOnly, 'contract')).toBe(false)
    expect(policy.canOpenChangeTarget(changeOnly, 'job_role')).toBe(false)
    for (const e of ['person', 'org', 'software', 'classification']) expect(policy.canOpenChangeTarget(changeOnly, e), e).toBe(true)
    expect(policy.canOpenChangeTarget(asCtx('u', { change_log: 1, cost: 1 }), 'contract')).toBe(true)
    expect(policy.canOpenChangeTarget(asCtx('u', { change_log: 1, job_grade: 1 }), 'job_role')).toBe(true)
    for (const e of ['license_plan', 'app_setting', 'user']) expect(policy.canOpenChangeTarget(asSuper('u'), e), e).toBe(false)
    for (const e of ['contract', 'job_role']) expect(policy.canOpenChangeTarget(asSuper('u'), e), e).toBe(true)
  })
})

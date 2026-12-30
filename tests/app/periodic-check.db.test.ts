// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 정기 점검(03-flows 26 · 03-decisions 13-249 · 리뷰 R-188 — ISMS-P 2.9.3 · 2.10.2 · 2.5.5 · 2.1.3).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { countOpenPeriodicChecks, createPeriodicCheck, listPeriodicChecks, recordCheckTargets } from '@/core/app/record/periodic-check'
import { createLogReview } from '@/modules/ip-guard/service'
import { getMediaReviewCycle, updateMediaReviewCycle } from '@/core/app/settings/media-cycle'

const sup = asSuper('u-super')
// 한국 2026-12-17 10:00 — 매월은 11월분(기한 12/10 지남), 분기는 앞 분기 3분기가 기한 지남, 연 1회는 지난해 2025 가 기한 지남
const now = new Date('2026-12-17T01:00:00Z')

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const row = async (ctx = sup, task: string) => (await listPeriodicChecks(ctx, now)).rows.find((r) => r.task === task)!

/** 보조저장매체 표시 분류 — 없으면 "보조저장매체 실태 점검" 은 대상 없음으로 줄이 숨는다(13-326 ① · 리뷰 R-278) */
const mediaClass = () => prisma.classification.create({ data: { level: 1, name: '저장매체', code: 'USBM', removableMedia: true } })

describe('정기 점검 — 업무마다 오늘의 줄 하나, 고치지 않는다', () => {
  it('최고 관리자는 열다섯 줄(서버 OS 업데이트 R-264 · 구성도 현행화 R-191 · 보조저장매체 실태 점검 R-193 · 반출입 이력 점검 R-194 · 계정 검토 R-197 · 운영 권한 목록 확인 R-224 · 교육 이수 확인 R-238 · 도입 소프트웨어 재검토 R-239) — 기록이 없으면 앞 기간이 기한 지남으로 남는다', async () => {
    await mediaClass()
    const { rows } = await listPeriodicChecks(sup, now)
    expect(rows.map((r) => r.task)).toEqual([
      'LOG_REVIEW', 'MONTHLY_EXPORT', 'SERVER_OS_UPDATE', 'RESTORE_REHEARSAL', 'CLOUD_REVIEW', 'ASSET_AUDIT', 'PERMISSION_REVIEW', 'SECRET_ROTATION', 'NETWORK_MAP_REVIEW',
      'REMOVABLE_MEDIA_REVIEW', 'CARRY_REVIEW', 'ACCOUNT_REVIEW', 'OPS_ACCESS_REVIEW', 'TRAINING_REVIEW', 'SOFTWARE_REVIEW',
    ])
    // 설정 주기 기본 반기 — 앞 반기(상반기)가 미완료면 그 반기가 기한 지남
    expect(rows.find((r) => r.task === 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ cycle: 'HALF', period: '2026-H1', deadline: '2026-06-30', overdue: true })
    expect(rows.find((r) => r.task === 'MONTHLY_EXPORT')).toMatchObject({ period: '2026-11', periodLabel: '2026/11', overdue: true, done: null })
    expect(rows.find((r) => r.task === 'CLOUD_REVIEW')).toMatchObject({ period: '2026-Q3', deadline: '2026-09-30', overdue: true })
    expect(rows.find((r) => r.task === 'SECRET_ROTATION')).toMatchObject({ period: '2025', overdue: true })
    expect(rows.find((r) => r.task === 'ACCOUNT_REVIEW')).toMatchObject({ cycle: 'HALF', period: '2026-H1', overdue: true, done: null })
    expect(rows.find((r) => r.task === 'OPS_ACCESS_REVIEW')).toMatchObject({ cycle: 'YEARLY', period: '2025', periodLabel: '2025', overdue: true, done: null })
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 15, overdue: 15 })
  })

  it('운영 권한 목록 확인(R-224) — 연 1회 줄, 완료 기록 · 다음 기간 · 오늘 할 일 수 · 변경 이력 작업명', async () => {
    await mediaClass()
    await createPeriodicCheck(sup, { task: 'OPS_ACCESS_REVIEW', period: '2025', result: 'OK', memo: '' }, now)
    expect(await row(sup, 'OPS_ACCESS_REVIEW')).toMatchObject({ period: '2026', overdue: false, done: null })
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 15, overdue: 14 })
    await createPeriodicCheck(sup, { task: 'OPS_ACCESS_REVIEW', period: '2026', result: 'ISSUE', memo: '이전 운영자 GitHub 권한 회수' }, now)
    expect(await row(sup, 'OPS_ACCESS_REVIEW')).toMatchObject({ period: '2026', done: { day: '2026-12-17', result: 'ISSUE' } })
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 14, overdue: 14 })
    const log = await prisma.changeLog.findFirst({ where: { type: 'PERIODIC_CHECK' }, orderBy: { at: 'desc' } })
    expect(log).toMatchObject({ entity: 'periodic_check', action: 'CREATE', label: '운영 권한 목록 확인 · 2026' })
    expect(log!.after).toEqual({ task: 'OPS_ACCESS_REVIEW', period: '2026', result: 'ISSUE', memo: '이전 운영자 GitHub 권한 회수' })
  })

  it('완료 기록 — 그 기간이 완료로 보이고, 다음 기간으로 넘어가며, change_log 에 PERIODIC_CHECK 한 줄', async () => {
    await createPeriodicCheck(sup, { task: 'CLOUD_REVIEW', period: '2026-Q3', result: 'OK', memo: '' }, now)
    expect(await row(sup, 'CLOUD_REVIEW')).toMatchObject({ period: '2026-Q4', overdue: false, done: null })
    await createPeriodicCheck(sup, { task: 'CLOUD_REVIEW', period: '2026-Q4', result: 'ISSUE', memo: '보안 그룹 하나 정리' }, now)
    expect(await row(sup, 'CLOUD_REVIEW')).toMatchObject({ period: '2026-Q4', done: { day: '2026-12-17', result: 'ISSUE' } })
    const logs = await prisma.changeLog.findMany({ where: { type: 'PERIODIC_CHECK' }, orderBy: { at: 'asc' } })
    expect(logs).toHaveLength(2)
    expect(logs[1]).toMatchObject({ entity: 'periodic_check', action: 'CREATE', label: '클라우드 보안 설정 점검 · 2026 4분기' })
    expect(logs[1]!.after).toEqual({ task: 'CLOUD_REVIEW', period: '2026-Q4', result: 'ISSUE', memo: '보안 그룹 하나 정리' })
  })

  it('같은 업무 · 기간 두 번째 저장, 지금 대상이 아닌 기간은 거절하고 기록 · 이력이 늘지 않는다', async () => {
    await createPeriodicCheck(sup, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)
    await expect(createPeriodicCheck(sup, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    await expect(createPeriodicCheck(sup, { task: 'RESTORE_REHEARSAL', period: '2026-Q4', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    expect(await prisma.periodicCheck.count()).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: 'PERIODIC_CHECK' } })).toBe(1)
  })

  it('이상 있음은 메모가 있어야 하고, 메모는 500자까지 — 로그 점검은 이 창구로 오지 않는다', async () => {
    await expect(createPeriodicCheck(sup, { task: 'ASSET_AUDIT', period: '2025', result: 'ISSUE', memo: ' ' }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(createPeriodicCheck(sup, { task: 'ASSET_AUDIT', period: '2025', result: 'OK', memo: 'ㄱ'.repeat(501) }, now)).rejects.toBeInstanceOf(Invalid)
    await expect(createPeriodicCheck(sup, { task: 'LOG_REVIEW', period: '2026-11', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.periodicCheck.count()).toBe(0)
  })

  it('로그 점검 줄은 log_review 와 같은 기록 — 로그인 이력 화면에서 남겨도 완료로 보인다', async () => {
    await mediaClass()
    await createLogReview(sup, { result: 'OK', memo: '' }, now)
    expect(await row(sup, 'LOG_REVIEW')).toMatchObject({ period: '2026-11', overdue: false, done: { day: '2026-12-17', result: 'OK' } })
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 14, overdue: 14 })
  })

  it('권한 — 로그인 이력 조회는 로그 점검 줄만, export 조회는 월간 내보내기 확인만, 남의 줄은 저장도 거절(404)', async () => {
    const log = asCtx('u-log', { login_log: 1 })
    expect((await listPeriodicChecks(log, now)).rows.map((r) => r.task)).toEqual(['LOG_REVIEW'])
    const exp = asCtx('u-exp', { export: 1 })
    expect((await listPeriodicChecks(exp, now)).rows.map((r) => r.task)).toEqual(['MONTHLY_EXPORT'])
    await createPeriodicCheck(exp, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)
    await expect(createPeriodicCheck(exp, { task: 'SECRET_ROTATION', period: '2025', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    await expect(createPeriodicCheck(log, { task: 'MONTHLY_EXPORT', period: '2026-11', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    // 볼 줄이 없으면 탭이 없다
    await expect(listPeriodicChecks(asUser('u-none'), now)).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.periodicCheck.count()).toBe(1)
  })

  it('보조저장매체 실태 점검 주기(R-193) — 최고 관리자가 바꾸면 SETTING_UPDATE 한 줄, 그 주기의 구획 · 기간으로 바뀐다', async () => {
    await mediaClass()
    expect(await getMediaReviewCycle(sup)).toBe('HALF')
    expect(await updateMediaReviewCycle(sup, 'HALF')).toEqual({ changed: 0 })
    expect(await updateMediaReviewCycle(sup, 'QUARTER')).toEqual({ changed: 1 })
    expect(await row(sup, 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ cycle: 'QUARTERLY', period: '2026-Q3', overdue: true })
    await createPeriodicCheck(sup, { task: 'REMOVABLE_MEDIA_REVIEW', period: '2026-Q3', result: 'OK', memo: '' }, now)
    expect(await row(sup, 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ period: '2026-Q4', overdue: false, done: null })
    const log = await prisma.changeLog.findMany({ where: { type: 'SETTING_UPDATE', entityId: 'mediaReviewCycle' } })
    expect(log.map((l) => [l.before, l.after])).toEqual([[{ mediaReviewCycle: 'HALF' }, { mediaReviewCycle: 'QUARTER' }]])
    // 최고 관리자가 아니면 없는 화면처럼 404
    await expect(updateMediaReviewCycle(asUser('u-none'), 'YEAR')).rejects.toBeInstanceOf(NotFound)
  })
  it('계정 검토(R-197) — 완료 저장 때 그 시점 건수(계정 · 관리 전용 · 확인 필요)를 함께 남기고, 다른 업무는 건수가 없다', async () => {
    const sw = await prisma.software.create({ data: { name: 'Pixelwave R197', type: 'SAAS' } })
    const here = await prisma.person.create({ data: { email: 'r197-here@example.com', name: '한가람' } })
    const left = await prisma.person.create({ data: { email: 'r197-left@example.com', name: '도윤서', status: 'LEFT' } })
    const third = await prisma.person.create({ data: { email: 'r197-third@example.com', name: '서하늘' } })
    const gone = await prisma.person.create({ data: { email: 'r197-gone@example.com', name: '윤바다', status: 'LEFT' } })
    const plan = await prisma.licensePlan.create({ data: { softwareId: sw.id, name: 'Team' } })
    await prisma.softwareAccount.createMany({ data: [
      { softwareId: sw.id, planId: plan.id, personId: here.id }, // 계정
      { softwareId: sw.id, planId: plan.id, personId: left.id }, // 계정 · 확인 필요(퇴사자)
      { softwareId: sw.id, planId: null, consumesSeat: false, isShared: true, sharedAccountResponsibleId: here.id }, // 계정 · 관리 전용(공용)
      { softwareId: sw.id, planId: plan.id, personId: third.id, status: 'SUSPENDED' }, // 계정(정지도 센다)
      { softwareId: sw.id, planId: plan.id, personId: gone.id, status: 'RELEASED' }, // 해제 — 어디에도 세지 않는다
    ] })
    await createPeriodicCheck(sup, { task: 'ACCOUNT_REVIEW', period: '2026-H1', result: 'OK', memo: '' }, now)
    await createPeriodicCheck(sup, { task: 'CLOUD_REVIEW', period: '2026-Q3', result: 'OK', memo: '' }, now)
    const saved = await prisma.periodicCheck.findMany({ select: { task: true, counts: true } })
    expect(saved.find((r) => r.task === 'ACCOUNT_REVIEW')!.counts).toEqual({ accounts: 4, adminOnly: 1, needsCheck: 1 })
    expect(saved.find((r) => r.task === 'CLOUD_REVIEW')!.counts).toBeNull()
    expect(await row(sup, 'ACCOUNT_REVIEW')).toMatchObject({ period: '2026-H2', done: null })
    // 지난 기간 완료 기록은 이력과 같은 숫자를 남긴다
    const log = await prisma.changeLog.findFirst({ where: { type: 'PERIODIC_CHECK', label: { startsWith: '계정 검토' } } })
    expect(log!.after).toEqual({ task: 'ACCOUNT_REVIEW', period: '2026-H1', result: 'OK', memo: null, accounts: 4, adminOnly: 1, needsCheck: 1 })
    // 최고 관리자가 아니면 줄도 저장도 없다(404) — 소프트웨어 관리 권한이 있어도
    const acc = asCtx('u-acc', { software: 2 })
    await expect(createPeriodicCheck(acc, { task: 'ACCOUNT_REVIEW', period: '2026-H2', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.periodicCheck.count({ where: { task: 'ACCOUNT_REVIEW' } })).toBe(1)
  })
})

describe('대상 없음 · 대시보드 원 기준(03-flows 26 · 13-326 · 리뷰 R-278)', () => {
  it('보조저장매체 표시 분류가 없으면 그 줄은 없고 noTarget 에 구획과 함께 — 기한 지남이어도 세지 않는다', async () => {
    const { rows, noTarget } = await listPeriodicChecks(sup, now)
    expect(rows.some((r) => r.task === 'REMOVABLE_MEDIA_REVIEW')).toBe(false)
    expect(noTarget).toEqual([{ task: 'REMOVABLE_MEDIA_REVIEW', cycle: 'HALF', reason: 'NONE' }])
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 14, overdue: 14 })
  })

  it('작업 기록이 없으면(처음 배포) 분류 하나에 표시를 켠 그 자리에서 줄이 돌아온다 — 하위 분류는 위에서 물려받아도 대상이다', async () => {
    const top = await prisma.classification.create({ data: { level: 1, name: '저장매체', code: 'USBM' } })
    await prisma.classification.create({ data: { level: 2, name: 'USB', code: 'USBS', parentId: top.id } })
    expect((await listPeriodicChecks(sup, now)).noTarget).toHaveLength(1)
    await prisma.classification.update({ where: { id: top.id }, data: { removableMedia: true } })
    const after = await listPeriodicChecks(sup, now)
    expect(after.noTarget).toEqual([])
    expect(after.rows.find((r) => r.task === 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ period: '2026-H1', overdue: true })
  })

  it('대시보드 원은 기한이 지났거나 14일 이하인 미완료만 — 15일 넘게 남은 줄은 세지 않는다', async () => {
    await mediaClass()
    // 한국 2027-01-05 — 앞 기간(2026 연 1회 · 4분기 · 하반기)은 모두 기한 지남, 매월(2026/12, 기한 1/10)은 5일 남음
    const jan = new Date('2027-01-05T01:00:00Z')
    expect(await countOpenPeriodicChecks(sup, jan)).toEqual({ open: 15, overdue: 12 })
    // 앞 기간을 모두 마치면 — 매월 둘(월간 내보내기 확인 · 서버 OS 업데이트, 5일 남음)만 센다(로그 점검은 마침). 분기(3/31) · 반기(6/30) · 연 1회(12/31)는 15일 넘게 남음
    for (const r of (await listPeriodicChecks(sup, jan)).rows) {
      if (r.task === 'LOG_REVIEW') await createLogReview(sup, { result: 'OK', memo: '' }, jan)
      else if (r.cycle !== 'MONTHLY') await createPeriodicCheck(sup, { task: r.task, period: r.period, result: 'OK', memo: '' }, jan)
    }
    expect(await countOpenPeriodicChecks(sup, jan)).toEqual({ open: 2, overdue: 0 })
    // 3월 20일 — 매월 셋(2월분, 기한 3/10 지남)과 분기 셋(1분기 기한 3/31, 11일 남음: 복구 리허설 · 클라우드 · 반출입)
    expect(await countOpenPeriodicChecks(sup, new Date('2027-03-20T01:00:00Z'))).toEqual({ open: 6, overdue: 3 })
  })
})

describe('다음 기간부터(03-flows 26 "대상 없음" · 03-decisions 13-346 · 리뷰 R-278)', () => {
  const media = () => listPeriodicChecks(sup, now).then((l) => ({ row: l.rows.find((r) => r.task === 'REMOVABLE_MEDIA_REVIEW'), none: l.noTarget }))

  it('① 표가 비어 있고 대상이 있으면 보인다', async () => {
    await mediaClass()
    expect(await prisma.periodicCheckTarget.count()).toBe(0)
    expect((await media()).row).toMatchObject({ period: '2026-H1', overdue: true })
  })

  it('② 작업이 "없음" 을 남긴 뒤 같은 기간에 대상이 생기면 숨기고 사유 "다음 기간부터", 대시보드 원에 잡히지 않고 완료 기록도 거절', async () => {
    // 한국 2026-12-17 00:05 작업 — 보조저장매체 · 주요 직무자(R-255) · 핵심 자산(R-256) · 외부 공개 서버(R-271) · 보안시스템(R-266) · 설치 위치(R-268) · 보호설비(R-269) · 무선 AP(R-272) · 인터넷 통제 대상자(R-274) · 유효 계약(R-275)
    // (기능이 꺼져 있어도 작업은 대상 유무를 남긴다) 아홉 다 없다
    expect(await recordCheckTargets(new Date('2026-12-16T15:05:00Z'))).toEqual({ absent: 11 })
    await mediaClass()
    const { row, none } = await media()
    expect(row).toBeUndefined()
    expect(none).toEqual([{ task: 'REMOVABLE_MEDIA_REVIEW', cycle: 'HALF', reason: 'NEXT_PERIOD' }])
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 14, overdue: 14 })
    await expect(createPeriodicCheck(sup, { task: 'REMOVABLE_MEDIA_REVIEW', period: '2026-H1', result: 'OK', memo: '' }, now)).rejects.toThrow(Conflict)
    await expect(createPeriodicCheck(sup, { task: 'REMOVABLE_MEDIA_REVIEW', period: '2026-H2', result: 'OK', memo: '' }, now)).rejects.toThrow(Conflict)
  })

  it('③ 다음 기간 첫날(한국 0시)이 지나면 보통 줄 — 앞 반기의 기한 지남은 떠안지 않고, 그 기간 완료 기록을 받는다', async () => {
    await recordCheckTargets(new Date('2026-12-16T15:05:00Z'))
    await mediaClass()
    const before = new Date('2026-12-31T14:59:00Z') // 한국 12/31 23:59
    expect((await listPeriodicChecks(sup, before)).rows.some((r) => r.task === 'REMOVABLE_MEDIA_REVIEW')).toBe(false)
    const jan = new Date('2026-12-31T15:00:00Z') // 한국 2027-01-01 0시
    const l = await listPeriodicChecks(sup, jan)
    expect(l.noTarget).toEqual([])
    expect(l.rows.find((r) => r.task === 'REMOVABLE_MEDIA_REVIEW')).toMatchObject({ period: '2027-H1', deadline: '2027-06-30', overdue: false })
    await createPeriodicCheck(sup, { task: 'REMOVABLE_MEDIA_REVIEW', period: '2027-H1', result: 'OK', memo: '' }, jan)
    expect((await listPeriodicChecks(sup, jan)).rows.find((r) => r.task === 'REMOVABLE_MEDIA_REVIEW')!.done).not.toBeNull()
  })

  it('④ 대상이 있으면 작업이 lastAbsentAt 을 덮어쓰지 않는다 — 없을 때만 그 시각으로 덮는다', async () => {
    const first = new Date('2026-06-01T15:05:00Z')
    await recordCheckTargets(first)
    await mediaClass()
    // 남은 아홉은 주요 직무자 재검토(R-255) · 재해 복구 테스트(R-256) · 공개 서버 점검(R-271) · 보안시스템 정책 검토(R-266) · 설치 위치 현행화(R-268) · 보호설비 점검(R-269) · 비인가 무선 점검(R-272) · 인터넷 접속 통제 확인(R-274) · 외부자 보안 이행 점검(R-275) — 이 테스트는 그 대상을 만들지 않는다
    expect(await recordCheckTargets(new Date('2026-12-16T15:05:00Z'))).toEqual({ absent: 10 })
    expect((await prisma.periodicCheckTarget.findUnique({ where: { task: 'REMOVABLE_MEDIA_REVIEW' } }))!.lastAbsentAt).toEqual(first)
    await prisma.classification.deleteMany()
    const later = new Date('2026-12-17T15:05:00Z')
    await recordCheckTargets(later)
    expect((await prisma.periodicCheckTarget.findUnique({ where: { task: 'REMOVABLE_MEDIA_REVIEW' } }))!.lastAbsentAt).toEqual(later)
  })
})

describe('설치한 날부터(03-flows 26 "설치한 날" · 03-decisions 13-395 · 리뷰 R-341)', () => {
  /** 로그인 계정 전체의 생성일을 그 시각으로 — 가장 먼저 생성된 계정의 생성일이 설치한 날이다. 다음 정리가 기준 계정을 되돌린다 */
  const installAt = (at: Date) => prisma.user.updateMany({ data: { createdAt: at } })

  it('새 설치(한국 2026-12-17 10:00 설치) — 최고 관리자의 집계 0건 · 기한 지남 0건, 아직 확인하지 않는 업무는 "다음 기간부터"', async () => {
    await mediaClass()
    await installAt(now)
    const { rows, noTarget } = await listPeriodicChecks(sup, now)
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 0, overdue: 0 })
    expect(rows.some((r) => r.overdue)).toBe(false)
    // 매월은 12월분(기한 2027-01-10, 24일)부터라 지난달 줄이 없다. 분기 · 반기 · 연 1회는 기한(12/31)까지 14일이라 다음 기간부터
    expect(noTarget.map((n) => n.task)).toEqual(expect.arrayContaining(['MONTHLY_EXPORT', 'CLOUD_REVIEW', 'ACCOUNT_REVIEW', 'OPS_ACCESS_REVIEW']))
    expect(noTarget.every((n) => n.reason === 'NEXT_PERIOD')).toBe(true)
    // 다음 기간 첫날 — 보통 줄(기한 지남 없음)
    const jan = new Date('2026-12-31T15:00:00Z')
    const l = await listPeriodicChecks(sup, jan)
    expect(l.rows.find((r) => r.task === 'CLOUD_REVIEW')).toMatchObject({ period: '2027-Q1', overdue: false })
    expect(l.rows.find((r) => r.task === 'OPS_ACCESS_REVIEW')).toMatchObject({ period: '2027', overdue: false })
    expect(l.rows.some((r) => r.overdue)).toBe(false)
  })

  it('설치 전 기간의 저장은 거절하고 기록 · 이력이 늘지 않는다', async () => {
    await installAt(now)
    for (const [task, period] of [['OPS_ACCESS_REVIEW', '2025'], ['OPS_ACCESS_REVIEW', '2026'], ['CLOUD_REVIEW', '2026-Q3'], ['MONTHLY_EXPORT', '2026-11']] as const) {
      await expect(createPeriodicCheck(sup, { task, period, result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(Conflict)
    }
    expect(await prisma.periodicCheck.count()).toBe(0)
    expect(await prisma.changeLog.count({ where: { type: 'PERIODIC_CHECK' } })).toBe(0)
  })

  it('이번 기간의 기록이 이미 있으면(자동 완료) 첫 기간 전이어도 완료 줄로 보인다', async () => {
    await installAt(now)
    await prisma.periodicCheck.create({ data: { task: 'ASSET_AUDIT', period: '2026', result: 'OK', checkedBy: 'u-super', checkedAt: now, via: 'AUDIT' } })
    expect((await listPeriodicChecks(sup, now)).rows.find((r) => r.task === 'ASSET_AUDIT')).toMatchObject({ period: '2026', overdue: false, done: { result: 'OK', via: 'AUDIT' } })
  })

  it('2년 전에 설치했으면 결과가 변경 전과 같다 — 열다섯 줄 모두 기한 지남', async () => {
    await mediaClass()
    await installAt(new Date('2024-12-17T01:00:00Z'))
    expect(await countOpenPeriodicChecks(sup, now)).toEqual({ open: 15, overdue: 15 })
    expect((await listPeriodicChecks(sup, now)).noTarget).toEqual([])
  })
})

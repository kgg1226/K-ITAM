// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 서버 OS 업데이트 — 적용 기록(os_update_record) · 정기 점검 매월 줄(03-flows 26 "서버 OS 업데이트 줄", 03-decisions 13-312 · 리뷰 R-264).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb } from '@/tests/db/clean'
import { NotFound } from '@/core/domain/errors'
import { asCtx, asSuper } from '@/tests/ctx'
import { createPeriodicCheck, listPeriodicChecks } from '@/core/app/record/periodic-check'
import { latestOsUpdateFor, recordOsUpdate } from '@/core/app/record/os-update'

const sup = asSuper('u-super')
// 한국 2026-12-05 10:00 — 매월 대상은 11월분(기한 12/10, 아직 지나지 않음)
const now = new Date('2026-12-05T01:00:00Z')
const at = (iso: string) => new Date(iso)

beforeEach(cleanDb)
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const osRow = async (when = now) => (await listPeriodicChecks(sup, when)).rows.find((r) => r.task === 'SERVER_OS_UPDATE')!

describe('적용 기록 — 서버 명령이 남기고 고치지 않는다', () => {
  it('한 줄 — 이전 판 · 새 판 · 결과, 사람 정보 없음', async () => {
    const { id } = await recordOsUpdate({ result: 'OK', from: '2023.9.20260901', to: '2023.9.20261201' }, at('2026-12-03T05:00:00Z'))
    const r = await prisma.osUpdateRecord.findUniqueOrThrow({ where: { id } })
    expect([r.fromVersion, r.toVersion, r.result]).toEqual(['2023.9.20260901', '2023.9.20261201', 'OK'])
    expect(Object.keys(r).sort()).toEqual(['at', 'fromVersion', 'id', 'result', 'toVersion'])
  })

  it('그 달 범위는 1일 00:00 부터 다음 달 10일 23:59(한국 시각) — 가장 늦은 한 줄', async () => {
    // 10월 31일 23:59 KST(범위 밖) · 11월 1일 00:00 KST · 12월 10일 23:59 KST · 12월 11일 00:00 KST(범위 밖)
    await recordOsUpdate({ result: 'OK', from: 'a', to: 'b' }, at('2026-10-31T14:59:59Z'))
    await recordOsUpdate({ result: 'OK', from: 'b', to: 'c' }, at('2026-10-31T15:00:00Z'))
    expect(await latestOsUpdateFor('2026-11')).toMatchObject({ from: 'b', to: 'c' })
    await recordOsUpdate({ result: 'FAIL', from: 'c', to: 'd' }, at('2026-12-10T14:59:59Z'))
    await recordOsUpdate({ result: 'OK', from: 'c', to: 'e' }, at('2026-12-10T15:00:00Z'))
    expect(await latestOsUpdateFor('2026-11')).toMatchObject({ from: 'c', to: 'd', result: 'FAIL' })
    // 12월 10일 적용은 12월분 범위에도 든다 — 두 달 범위에 걸친 하나의 적용
    expect(await latestOsUpdateFor('2026-12')).toMatchObject({ from: 'c', to: 'e', result: 'OK' })
    expect(await latestOsUpdateFor('2026-09')).toBeNull()
  })
})

describe('정기 점검 "서버 OS 업데이트" 줄 — 매월, 그 달 적용 기록을 완료 창에 미리 채운다', () => {
  it('적용 기록이 없으면 줄에 osUpdate 가 없다(화면은 주황 "적용 기록 없음"), 완료 저장은 막지 않는다', async () => {
    expect(await osRow()).toMatchObject({ cycle: 'MONTHLY', period: '2026-11', deadline: '2026-12-10', overdue: false, done: null, osUpdate: null })
    await createPeriodicCheck(sup, { task: 'SERVER_OS_UPDATE', period: '2026-11', result: 'OK', memo: '다른 방법으로 적용(예시)' }, now)
    expect(await osRow()).toMatchObject({ period: '2026-11', done: { day: '2026-12-05', result: 'OK' } })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERIODIC_CHECK' } })
    expect(log.label).toBe('서버 OS 업데이트 · 2026/11')
    expect(log.after).toEqual({
      task: 'SERVER_OS_UPDATE', period: '2026-11', result: 'OK', memo: '다른 방법으로 적용(예시)', osFrom: null, osTo: null, osResult: null,
    })
    // counts 는 비운다
    expect((await prisma.periodicCheck.findFirstOrThrow({ where: { task: 'SERVER_OS_UPDATE' } })).counts).toBeNull()
  })

  it('정기 점검 때(12/3) 적용하면 11월분 줄에 이전 판 → 새 판 · 성공, 완료 때 변경 이력에 함께 남는다', async () => {
    await recordOsUpdate({ result: 'OK', from: '2023.9.20260901', to: '2023.9.20261201' }, at('2026-12-03T05:00:00Z'))
    expect((await osRow()).osUpdate).toEqual({ from: '2023.9.20260901', to: '2023.9.20261201', ok: true })
    await createPeriodicCheck(sup, { task: 'SERVER_OS_UPDATE', period: '2026-11', result: 'OK', memo: '' }, now)
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERIODIC_CHECK' } })
    expect(log.after).toMatchObject({ osFrom: '2023.9.20260901', osTo: '2023.9.20261201', osResult: 'OK' })
  })

  it('기한(10일)이 지나도 미완료면 기한 지남 — 적용 기록 유무는 따로 보인다', async () => {
    const late = new Date('2026-12-17T01:00:00Z')
    expect(await osRow(late)).toMatchObject({ period: '2026-11', overdue: true, osUpdate: null })
    await recordOsUpdate({ result: 'FAIL', from: '2023.9.20260901', to: '2023.9.20261201' }, at('2026-11-20T05:00:00Z'))
    expect((await osRow(late)).osUpdate).toEqual({ from: '2023.9.20260901', to: '2023.9.20261201', ok: false })
  })

  it('다른 업무 줄은 osUpdate 가 늘 null', async () => {
    await recordOsUpdate({ result: 'OK', from: 'a', to: 'b' }, at('2026-12-03T05:00:00Z'))
    const { rows } = await listPeriodicChecks(sup, now)
    expect(rows.filter((r) => r.task !== 'SERVER_OS_UPDATE').every((r) => r.osUpdate === null)).toBe(true)
  })

  it('최고 관리자만 — 그 밖의 사람은 줄이 없고 저장도 거절(404)', async () => {
    const user = asCtx('u-plain', { export: 1 })
    expect((await listPeriodicChecks(user, now)).rows.map((r) => r.task)).not.toContain('SERVER_OS_UPDATE')
    await expect(createPeriodicCheck(user, { task: 'SERVER_OS_UPDATE', period: '2026-11', result: 'OK', memo: '' }, now)).rejects.toBeInstanceOf(NotFound)
  })
})

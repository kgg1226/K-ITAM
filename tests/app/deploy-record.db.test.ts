// 운영 배포 기록(02-data-model "deploy_record", 05-operations "배포 기록과 성공 알림", 03-decisions 13-304 · 리뷰 R-258). DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { countChangesByEntity, getChange, listChanges, listChangesForExport, purgeChangeLog } from '@/core/app/record/change-log'
import { listDeploysBetween, recordDeploy } from '@/core/app/record/deploy-record'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const SHA = '9f3c2e1aa0b1c2d3e4f5061728394a5b6c7d8e9f'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

describe('배포 한 건 — 배포 기록과 변경 이력 한 줄(13-304 ①)', () => {
  it('성공 — 대상 종류 "배포" · 대상 "K-ITAM · 커밋 7자" · 수행자 "자동 배포" · 변경 내용은 PR 과 결과', async () => {
    const { id } = await recordDeploy({ commit: SHA, pr: 131, result: 'OK', restored: false, stage: null })
    const rec = await prisma.deployRecord.findUniqueOrThrow({ where: { id } })
    expect([rec.commit, rec.pr, rec.result, rec.restored, rec.stage]).toEqual([SHA, 131, 'OK', false, null])

    const [row] = await listChanges(admin, { entity: 'deploy' })
    expect(row).toMatchObject({
      type: 'DEPLOY', entity: 'deploy', label: 'K-ITAM · 9f3c2e1', action: 'CREATE', actor: '자동 배포', source: 'deploy',
      deploy: { pr: 131, ok: true, restored: false },
    })
    expect(row!.actorPersonId).toBeUndefined()
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'DEPLOY' } })
    expect([log.entityId, log.actorId]).toEqual([id, null])
    // 대상 종류 버튼의 건수 — "배포" 가 하나 더해진다
    expect((await countChangesByEntity(admin)).byEntity.deploy).toBe(1)
  })

  it('실패 · 이전 버전으로 복귀 — 펼친 행은 항목별 표(결과 · 복귀 · 실패 단계의 화면 말)', async () => {
    await recordDeploy({ commit: SHA, pr: null, result: 'FAIL', restored: true, stage: 'NGINX' })
    const [row] = await listChanges(admin, { entity: 'deploy' })
    expect(row!.deploy).toEqual({ pr: null, ok: false, restored: true })
    const d = (await getChange(admin, row!.id))!
    expect(d.deploy).toEqual({ pr: null, ok: false, restored: true })
    expect(d.actor).toBe('자동 배포')
    expect(Object.fromEntries(d.items.map((i) => [i.label, i.after]))).toMatchObject({
      커밋: SHA, 결과: '실패', '이전 버전 복귀': '예', '실패 단계': '전환 뒤 헬스체크',
    })
  })

  it('다른 변경 이력 줄에는 배포 표시가 없다', async () => {
    await prisma.changeLog.create({ data: { entity: 'app_setting', entityId: 'companyName', type: 'SETTING_UPDATE', label: '회사명', action: 'UPDATE', source: 'ui' } })
    const [row] = await listChanges(admin)
    expect(row!.deploy).toBeUndefined()
  })

  it('즉시 내보내기의 변경 이력 파일 — 수행자 "자동 배포", 대상 종류 "배포"', async () => {
    await recordDeploy({ commit: SHA, pr: 7, result: 'OK', restored: false, stage: null })
    const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)
    const f = await listChangesForExport(admin, { entity: 'deploy', from: today, to: today, limit: 10 }, { mask: false })
    const at = (h: string) => f.header.indexOf(h)
    expect(f.rows[0]![at('작업명')]).toBe('시스템')
    expect(f.rows[0]![at('코드')]).toBe('DEPLOY')
    expect(f.rows[0]![at('대상 종류')]).toBe('배포')
    expect(f.rows[0]![at('수행자')]).toBe('자동 배포')
    expect(f.rows[0]![at('출처')]).toBe('deploy')
  })

  it('기간으로 읽는다 — 월간 내보내기가 쓰는 창구, 오래된 순', async () => {
    const t0 = new Date('2026-10-01T00:00:00Z')
    await recordDeploy({ commit: SHA, pr: 2, result: 'OK', restored: false, stage: null }, new Date(t0.getTime() + 2000))
    await recordDeploy({ commit: SHA, pr: 1, result: 'OK', restored: false, stage: null }, new Date(t0.getTime() + 1000))
    await recordDeploy({ commit: SHA, pr: 3, result: 'OK', restored: false, stage: null }, new Date('2026-11-01T00:00:00Z'))
    expect((await listDeploysBetween(t0, new Date('2026-11-01T00:00:00Z'))).map((d) => d.pr)).toEqual([1, 2])
  })
})

describe('보관 3년 — 변경 이력 정리 작업이 함께 지운다(13-304 ②)', () => {
  it('3년 지난 배포 기록을 지우고 정리 기록에 건수를 함께 적는다', async () => {
    const now = new Date('2026-11-19T00:00:00Z')
    await recordDeploy({ commit: SHA, pr: 1, result: 'OK', restored: false, stage: null }, new Date('2023-11-17T00:00:00Z'))
    await recordDeploy({ commit: SHA, pr: 2, result: 'OK', restored: false, stage: null }, new Date('2025-01-01T00:00:00Z'))
    await prisma.changeLog.updateMany({ where: { type: 'DEPLOY' }, data: { at: new Date('2025-01-01T00:00:00Z') } })
    expect(await purgeChangeLog(now)).toEqual({ deleted: 0, before: '2023-11-19' })
    expect((await prisma.deployRecord.findMany()).map((d) => d.pr)).toEqual([2])
    const purge = await prisma.changeLog.findFirstOrThrow({ where: { type: 'CHANGE_LOG_PURGE' } })
    expect(purge.label).toContain('배포 기록 1건')
    expect(purge.before).toEqual({ count: 0, before: '2023-11-19', deploys: 1 })
  })
})


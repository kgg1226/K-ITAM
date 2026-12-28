// 클라우드 사용료 자동 반영 · 읽기 연결 접근 키(03-flows 38 · 03-decisions 13-342 · 13-344 · 리뷰 R-288). DB 를 쓰는 테스트다.
// AWS 로 나갈 수 없으므로 응답을 고정한다. 계정 번호 · 키 · 금액은 지어낸 값이다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { CloudHttpError, type CloudFetch } from '@/core/app/cloud/aws'
import { cloudBillLine, cloudBillState, billFailedFor, collectCloudBills } from '@/core/app/cloud/bill'
import { cloudCredential, cloudCredentialView, deleteCloudKey, saveCloudKey, storedCreds } from '@/core/app/cloud/credential'
import { listChanges } from '@/core/app/record/change-log'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { adjustAccrual, countUnlinkedCloudAccounts, createContract, getCloudEstimateLine, getContract, getContractCloud, listAccruals, listCloudAccountOptions, runCloudBill, updateContract } from '@/modules/cost/service'
import { OLD_ADMIN, asCtx, asSuper, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ACC = '111122223333'
const ACC2 = '444455556666'
const KEY_ID = 'AKIAEXAMPLEKEY0AB12'
const SECRET = 'testSecretNotReal/abcdefghijklmnopqrstuv0123'
const NOW = new Date('2026-12-23T07:20:00+09:00')
const admin = asCtx('u-admin', OLD_ADMIN)
const SU = 'cloudbill-su'
const su = asSuper(SU)

/** IMDS 없음(AWS 밖) — 인스턴스 역할 확인용 */
const noImds: CloudFetch = async () => { throw new CloudHttpError(404) }

type Month = { period: string; amount: string; estimated?: boolean; account?: string }
/** Cost Explorer · Organizations · Resource Explorer 를 흉내 낸다 */
function aws(months: Month[], o: { ce?: number; list?: number; imds?: boolean } = {}) {
  const asked: string[] = []
  const f: CloudFetch = vi.fn(async (req) => {
    asked.push(req.url)
    if (req.url.startsWith('http://169.254.169.254/')) {
      if (!o.imds) throw new CloudHttpError(404)
      if (req.url.endsWith('/api/token')) return 'imds-token'
      if (req.url.endsWith('/security-credentials/')) return 'role\n'
      return JSON.stringify({ Code: 'Success', AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'x', Token: 'y' })
    }
    if (req.url === 'https://ce.us-east-1.amazonaws.com/') {
      if (o.ce) throw new CloudHttpError(o.ce)
      const by = new Map<string, Month[]>()
      for (const m of months) by.set(m.period, [...(by.get(m.period) ?? []), m])
      return JSON.stringify({
        ResultsByTime: [...by].map(([p, ms]) => ({
          TimePeriod: { Start: `${p}-01` }, Estimated: ms.some((m) => m.estimated),
          Groups: ms.map((m) => ({ Keys: [m.account ?? ACC], Metrics: { UnblendedCost: { Amount: m.amount, Unit: 'USD' } } })),
        })),
      })
    }
    if (req.url === 'https://organizations.us-east-1.amazonaws.com/') return JSON.stringify({ Accounts: [{ Id: ACC, Name: 'Example Prod' }] })
    if (o.list) throw new CloudHttpError(o.list)
    return JSON.stringify({ Resources: [] })
  })
  return { f, asked }
}

const said: string[] = []
beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.CLOUD_PROVIDER = 'aws'
  process.env.CLOUD_AWS_REGION = 'ap-northeast-2'
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: '연동 테스트 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: SU } })
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of ['CLOUD_PROVIDER', 'CLOUD_AWS_REGION', 'CLOUD_AWS_ROLE_ARN', 'DATA_ENCRYPTION_KEY']) delete process.env[k]
})

async function monthlyContract(cloudAccountId: string | null = ACC) {
  const a = await prisma.asset.create({ data: { assetNo: `CB-${Date.now()}-${Math.random()}`, name: '클라우드 계정' } })
  return createContract(admin, {
    name: '클라우드 사용료', vendor: 'Example Cloud', cycle: 'MONTHLY', amount: '100', currency: 'USD', fxRate: '1400', fxAuto: false,
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, assetIds: [a.id], cloudAccountId,
  })
}
const accruals = (contractId: string) => prisma.costAccrual.findMany({ where: { contractId }, orderBy: { period: 'asc' } })

describe('접근 키 저장 (13-342 ③ ④ ⑤)', () => {
  it('최고 관리자가 아니면 404 — 모든 권한 관리자 · 일반 사용자', async () => {
    const { f } = aws([{ period: '2026-11', amount: '1' }])
    await expect(saveCloudKey(admin, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '연결' }, f, noImds)).rejects.toBeInstanceOf(NotFound)
    await expect(saveCloudKey(asUser('u-1'), { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '연결' }, f, noImds)).rejects.toBeInstanceOf(NotFound)
    expect(await cloudCredential(admin, noImds)).toEqual({ mode: 'NONE' })
    expect(await prisma.cloudCredential.count()).toBe(0)
  })

  it('저장 — 비밀 접근 키는 DB 평문 · 응답 · 변경 이력 · 로그 어디에도 없고 끝 4자리만', async () => {
    const { f } = aws([{ period: '2026-11', amount: '1' }])
    const r = await saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '첫 연결' }, f, noImds, NOW)
    expect(r).toEqual({ key: '····AB12', missing: [] })
    const row = await prisma.cloudCredential.findUniqueOrThrow({ where: { provider: 'AWS' } })
    expect(row.sealed).not.toContain(SECRET)
    expect(row.sealed).not.toContain(KEY_ID)
    expect(await storedCreds()).toEqual({ accessKeyId: KEY_ID, secretAccessKey: SECRET, sessionToken: null })
    const dto = await cloudCredential(su, noImds)
    expect(dto).toMatchObject({ mode: 'KEY', key: '····AB12', missing: [] })
    expect(JSON.stringify(dto)).not.toContain(SECRET)
    const logs = await prisma.changeLog.findMany({ where: { entityId: 'cloudAccessKey' } })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ type: 'SETTING_UPDATE', action: 'CREATE' })
    const text = JSON.stringify(logs) + JSON.stringify(await listChanges(su, {}).catch(() => null)) + said.join('\n')
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain(KEY_ID)
    expect(JSON.stringify(logs[0]!.after)).toContain('····AB12')
  })

  it('연결 확인이 모두 실패하면 저장하지 않는다(400), 일부 권한만 없으면 저장하고 빠진 권한을 남긴다', async () => {
    await expect(saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '연결' }, aws([], { ce: 403, list: 403 }).f, noImds))
      .rejects.toBeInstanceOf(Invalid)
    expect(await prisma.cloudCredential.count()).toBe(0)
    const r = await saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '연결' }, aws([], { ce: 403 }).f, noImds)
    expect(r.missing).toEqual(['ce:GetCostAndUsage'])
  })

  it('꼴 · 사유 · 암호화 키 없음 · 인스턴스 역할이 있으면 받지 않는다', async () => {
    const { f } = aws([])
    await expect(saveCloudKey(su, { accessKeyId: 'nope', secretAccessKey: SECRET, reason: '연결' }, f, noImds)).rejects.toBeInstanceOf(Invalid)
    await expect(saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: ' ' }, f, noImds)).rejects.toBeInstanceOf(Invalid)
    await expect(saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '연결' }, f, aws([], { imds: true }).f)).rejects.toBeInstanceOf(Conflict)
    delete process.env.DATA_ENCRYPTION_KEY
    await expect(saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '연결' }, f, noImds)).rejects.toBeInstanceOf(Invalid)
  })

  it('지우기 — 사유 필수, 이력에는 끝 4자리만', async () => {
    await saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '연결' }, aws([]).f, noImds)
    await expect(deleteCloudKey(su, { reason: '' })).rejects.toBeInstanceOf(Invalid)
    await deleteCloudKey(su, { reason: '사용 종료' })
    expect(await prisma.cloudCredential.count()).toBe(0)
    const last = await prisma.changeLog.findFirstOrThrow({ where: { entityId: 'cloudAccessKey', action: 'DELETE' } })
    expect(JSON.stringify(last)).not.toContain(SECRET)
  })
})

describe('청구액 수집 · 계약 반영 (03-flows 38)', () => {
  it('확정된 달만 계약 달별 금액에 넣고, 이번 달 추정은 넣지 않는다 — 이력 행위자 "자동 수집"', async () => {
    const { id } = await monthlyContract()
    const { f } = aws([{ period: '2026-10', amount: '50' }, { period: '2026-11', amount: '75.5' }, { period: '2026-12', amount: '20', estimated: true }], { imds: true })
    const r = await runCloudBill(NOW, () => collectCloudBills(f, async () => {}, NOW))
    expect(r.collect).toMatchObject({ ok: true, accounts: 1, months: 3 })
    const rows = await accruals(id)
    const by = Object.fromEntries(rows.map((x) => [x.period, x]))
    expect(by['2026-10']!.amountKrw.toString()).toBe('70000')
    expect(by['2026-11']!.amountKrw.toString()).toBe('105700')
    expect(by['2026-11']!.autoAt).not.toBeNull()
    expect(by['2026-12']!.amountKrw.toString()).toBe('140000')
    expect(by['2026-12']!.autoAt).toBeNull()
    const logs = await prisma.changeLog.findMany({ where: { type: 'ACCRUAL_AUTO' } })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ source: 'collect', actorId: null })
    expect(await prisma.cloudAccount.findMany({ select: { accountId: true, alias: true } })).toEqual([{ accountId: ACC, alias: 'Example Prod' }])
    // 다음 날 같은 금액이면 이력이 늘지 않는다
    await runCloudBill(NOW, () => collectCloudBills(f, async () => {}, NOW))
    expect(await prisma.changeLog.count({ where: { type: 'ACCRUAL_AUTO' } })).toBe(1)
  })

  it('사람이 자동 금액을 고친 달은 다음 수집이 덮지 않는다 — "자동 값 덮어씀"', async () => {
    const { id } = await monthlyContract()
    const { f } = aws([{ period: '2026-11', amount: '10' }], { imds: true })
    await runCloudBill(NOW, () => collectCloudBills(f, async () => {}, NOW))
    const nov = (await accruals(id)).find((x) => x.period === '2026-11')!
    await adjustAccrual(admin, { id: nov.id, amountKrw: '9999', note: '할인 반영' })
    const after = await prisma.costAccrual.findUniqueOrThrow({ where: { id: nov.id } })
    expect(after).toMatchObject({ autoAt: null, autoOff: true })
    expect(await prisma.changeLog.count({ where: { type: 'ACCRUAL_AUTO_OVERRIDE' } })).toBe(1)
    await runCloudBill(NOW, () => collectCloudBills(aws([{ period: '2026-11', amount: '30' }], { imds: true }).f, async () => {}, NOW))
    expect((await prisma.costAccrual.findUniqueOrThrow({ where: { id: nov.id } })).amountKrw.toString()).toBe('9999')
  })

  it('수집 실패 — 이전 금액 유지 · 실행 기록 · 경보, 지난달 확정분이 없는 계정만 실패 표시', async () => {
    const { id } = await monthlyContract()
    await runCloudBill(NOW, () => collectCloudBills(aws([{ period: '2026-10', amount: '10' }], { imds: true }).f, async () => {}, NOW))
    const before = (await accruals(id)).map((x) => x.amountKrw.toString())
    const alerts: string[] = []
    const NEXT = new Date(NOW.getTime() + 86_400_000)
    const r = await runCloudBill(NEXT, () => collectCloudBills(aws([], { ce: 403, imds: true }).f, async (t) => { alerts.push(t) }, NEXT))
    expect(r.collect).toEqual({ ok: false, reason: 'AUTH' })
    expect((await accruals(id)).map((x) => x.amountKrw.toString())).toEqual(before)
    expect(alerts).toHaveLength(1)
    const s = await cloudBillState(NEXT)
    expect(billFailedFor(s, ACC)).toBe(true)
    expect(JSON.stringify(said)).not.toContain('testSecret')
  })

  it('연동 계정 — 월 단위만 · 한 계정은 한 계약에만 · 12자리', async () => {
    await monthlyContract(ACC)
    await expect(monthlyContract(ACC)).rejects.toBeInstanceOf(Conflict)
    await expect(monthlyContract('12')).rejects.toBeInstanceOf(Invalid)
    const { id } = await monthlyContract(ACC2)
    const c = await getContract(admin, id)
    expect(c.cloudAccountId).toBe(ACC2)
    await expect(updateContract(admin, { id, version: c.version, cycle: 'ANNUAL' })).rejects.toBeInstanceOf(Invalid)
    await updateContract(admin, { id, version: c.version, cloudAccountId: null })
    expect((await getContract(admin, id)).cloudAccountId).toBeNull()
  })
})

describe('화면 값 — 계약 상세 · 연동 계정 칸 · 외부 연동 줄 (screens 13-344 · 리뷰 R-288)', () => {
  it('계약 상세 — 자동 반영 태그 끝 4자리 · 자동 달(autoAt) · 이번 달 추정(청구 통화) · 지난달 실패 표시', async () => {
    const { id } = await monthlyContract()
    const { f } = aws([{ period: '2026-11', amount: '75.5' }, { period: '2026-12', amount: '20.25', estimated: true }], { imds: true })
    await runCloudBill(NOW, () => collectCloudBills(f, async () => {}, NOW))
    const v = await getContractCloud(admin, id, NOW)
    expect(v).toMatchObject({ accountTail: '3333', failed: false, failedPeriod: null, estimate: { period: '2026-12', amount: '20.25', currency: 'USD' } })
    const rows = await listAccruals(admin, { contractId: id })
    expect(rows.find((r) => r.period === '2026-11')!.autoAt).toBeTruthy()
    expect(rows.find((r) => r.period === '2026-12')!.autoAt).toBeUndefined()
    // 대시보드 월간 비용 카드 한 줄 — 청구 통화 그대로, 이번 달(KST)만
    expect(await getCloudEstimateLine(admin, NOW)).toEqual([{ currency: 'USD', amount: '20.25' }])
    expect(await getCloudEstimateLine(admin, new Date('2027-01-05T00:00:00+09:00'))).toEqual([])
    // 다음 날 지난달 확정분 없이 실패 — 다른 계정의 계약에서 본다(이 계정은 11월 확정분이 이미 있음)
    const other = await monthlyContract(ACC2)
    const NEXT = new Date(NOW.getTime() + 86_400_000)
    await runCloudBill(NEXT, () => collectCloudBills(aws([], { ce: 403, imds: true }).f, async () => {}, NEXT))
    expect(await getContractCloud(admin, other.id, NEXT)).toMatchObject({ failed: true, failedPeriod: '2026-11' })
    expect(await getContractCloud(admin, id, NEXT)).toMatchObject({ failed: false })
    // 연동하지 않은 설치처 · 연동 계정 없는 계약은 null
    expect(await getContractCloud(admin, (await monthlyContract(null)).id, NEXT)).toBeNull()
    delete process.env.CLOUD_PROVIDER
    expect(await getContractCloud(admin, id, NEXT)).toBeNull()
  })

  it('연동 계정 칸 — 다른 계약에 걸린 계정은 그 계약 이름, 거래처 AWS 월간 계약 하나 · 빈 계정 하나면 미리 선택 · 연결할 계약 없는 계정 수', async () => {
    await prisma.cloudAccount.createMany({ data: [{ provider: 'AWS', accountId: ACC, alias: 'Example Prod', firstSeenAt: NOW, lastSeenAt: NOW }, { provider: 'AWS', accountId: ACC2, alias: null, firstSeenAt: NOW, lastSeenAt: NOW }] })
    expect(await countUnlinkedCloudAccounts()).toBe(2)
    const linked = await monthlyContract(ACC)
    const a = await prisma.asset.create({ data: { assetNo: `CB-${Date.now()}-aws`, name: '클라우드 계정' } })
    const aws1 = await createContract(admin, {
      name: 'AWS 사용료', vendor: 'AWS', cycle: 'MONTHLY', amount: '100', currency: 'USD', fxRate: '1400', fxAuto: false,
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, assetIds: [a.id],
    })
    expect(await countUnlinkedCloudAccounts()).toBe(1)
    const o = (await listCloudAccountOptions(admin))!
    expect(o.options).toEqual([
      { accountId: ACC, alias: 'Example Prod', takenBy: '클라우드 사용료', takenId: linked.id },
      { accountId: ACC2, alias: null, takenBy: null, takenId: null },
    ])
    expect(o.suggest).toEqual({ contractId: aws1.id, accountId: ACC2 })
    delete process.env.CLOUD_PROVIDER
    expect(await listCloudAccountOptions(admin)).toBeNull()
    expect(await countUnlinkedCloudAccounts()).toBe(0)
  })

  it('외부 연동 줄 — 저장한 사람은 이름으로(계정 id 없음), 청구액 수집 갈래는 마지막 성공 · 실패 · 이유 코드', async () => {
    await saveCloudKey(su, { accessKeyId: KEY_ID, secretAccessKey: SECRET, reason: '처음 연결' }, aws([]).f, noImds, NOW)
    const v = await cloudCredentialView(su, noImds)
    expect(v).toMatchObject({ mode: 'KEY', key: '····AB12', savedByName: '연동 테스트 최고' })
    expect(JSON.stringify(v)).not.toContain(SU)
    expect(await cloudBillLine()).toEqual({ lastOkAt: null, failing: false, reason: null })
    await collectCloudBills(aws([], { ce: 403, imds: true }).f, async () => {}, NOW)
    expect(await cloudBillLine()).toMatchObject({ lastOkAt: null, failing: true, reason: 'AUTH' })
  })
})

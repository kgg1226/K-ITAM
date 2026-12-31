// AWS 밖 설치처의 읽기 전용 접근 키(03-flows 38 "자격 · 키 저장", 03-decisions 13-342 ③ ④ ⑤ · 리뷰 R-288).
//
// - 최고 관리자만 넣고 바꾸고 지운다. 아니면 없는 것과 같다(404). 인스턴스 역할이 있는 서버는 받지 않는다(409) — 화면도 메뉴를 그리지 않는다.
// - 저장 전에 연결을 확인한다: 자원 대조(`ListResources` 한 쪽) · 청구액 수집(`GetCostAndUsage` 한 달) 각각 한 번. 둘 다 실패면
//   저장하지 않고, 권한 없음(401 · 403)으로 하나만 실패하면 저장하고 빠진 동작 이름을 남긴다.
// - DB 에는 AES-256-GCM 암호문만(core/infra/secret-box). 비밀 접근 키는 dto · 로그 · 변경 이력 · 오류 메시지 어디로도 나가지 않는다 —
//   변경 이력에는 접근 키 ID 끝 4자리만("····AB12 → ····CD34").
// - 변경 · 삭제는 변경 사유 필수, `SETTING_UPDATE`(대상 `app_setting` · `cloudAccessKey`) 한 줄과 같은 트랜잭션(절대 규칙 6).

import { actorNameLabeler } from '@/core/app/account/names'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { canSeal, open, seal, SecretBoxError } from '@/core/infra/secret-box'
import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { cloudProviderOf, type CloudProvider } from '@/core/domain/cloud/parse'
import { writeChangeLog } from '@/core/app/record/change-log'
import {
  CloudHttpError, getAwsCostAndUsage, hasInstanceRole, listAwsResources, realCloudFetch, resolveCreds,
  type CloudFetch, type Creds,
} from './aws'

/** 동작 이름 — 연결 확인에서 권한이 없던 것을 화면에 주황 한 줄로(`title` 에 이름) */
export const CLOUD_ACTIONS = { resources: 'resource-explorer-2:ListResources', bill: 'ce:GetCostAndUsage', backup: 'backup:ListProtectedResources', exposure: 'ec2:DescribeInstances' } as const

/** 변경 이력 대상 칸 이름 */
const ENTITY_ID = 'cloudAccessKey'
const REASON_MAX = 200

const provider = (): CloudProvider | null => cloudProviderOf(process.env.CLOUD_PROVIDER)

/** 접근 키 ID 꼴 — AWS 는 대문자 · 숫자 16~128자(장기 키 AKIA…, 임시 키 ASIA… 는 세션 토큰이 필요해 받지 않는다) */
const isKeyId = (v: string): boolean => /^AKIA[A-Z0-9]{12,124}$/.test(v)
/** 비밀 접근 키 꼴 — base64 글자 30~128자. 꼴만 보고 값은 남기지 않는다 */
const isSecret = (v: string): boolean => /^[A-Za-z0-9/+=]{30,128}$/.test(v)

const tailOf = (keyId: string): string => keyId.slice(-4)
const masked = (tail: string | null): string | null => (tail ? `····${tail}` : null)

/** 저장한 키 → 자격. 없으면 null. 암호문을 열지 못하면(키 교체 · 다른 키) 로그 한 줄 뒤 null — 호출이 인스턴스 역할로 가서 CONFIG 로 실패한다 */
export async function storedCreds(): Promise<Creds | null> {
  const p = provider()
  if (!p) return null
  const row = await prisma.cloudCredential.findUnique({ where: { provider: p }, select: { sealed: true } })
  if (!row) return null
  try {
    const j = JSON.parse(open(row.sealed)) as { accessKeyId?: unknown; secretAccessKey?: unknown }
    if (typeof j.accessKeyId !== 'string' || typeof j.secretAccessKey !== 'string') return null
    return { accessKeyId: j.accessKeyId, secretAccessKey: j.secretAccessKey, sessionToken: null }
  } catch (e) {
    log.warn({ provider: p, reason: e instanceof SecretBoxError ? e.reason : 'PARSE' }, '저장한 클라우드 접근 키를 열지 못했다')
    return null
  }
}

/** 연결 확인 결과 — 각 동작이 됐는가 · 권한 없음인가 */
type Probe = 'ok' | 'denied' | 'error'

async function probe(run: () => Promise<unknown>): Promise<Probe> {
  try {
    await run()
    return 'ok'
  } catch (e) {
    return e instanceof CloudHttpError && (e.status === 401 || e.status === 403) ? 'denied' : 'error'
  }
}

/**
 * 키로 두 동작을 한 번씩 불러 본다. 역할 ARN 이 있으면 그 역할을 맡은 자격으로 — 실제 수집과 같은 길이다.
 * 역할을 맡지 못하면 둘 다 실패로 본다
 */
export async function verifyCloudKey(f: CloudFetch, key: Creds, now = new Date()): Promise<{ resources: Probe; bill: Probe }> {
  let creds: Creds
  try {
    creds = await resolveCreds(f, key)
  } catch {
    return { resources: 'error', bill: 'error' }
  }
  const [resources, bill] = await Promise.all([
    probe(() => listAwsResources(f, process.env, { creds, maxPages: 1 })),
    probe(() => getAwsCostAndUsage(f, creds, now, 1)),
  ])
  return { resources, bill }
}

/** 외부 연동 줄의 자격 표시(screens 외부 연동 "AWS 읽기 연결") */
export type CloudCredentialDto =
  | { mode: 'NONE' }
  | { mode: 'INSTANCE_ROLE' }
  | { mode: 'KEY'; key: string; savedAt: string; savedBy: string | null; missing: string[] }
  | { mode: 'NO_KEY'; canSeal: boolean }

/** 최고 관리자만. 연동하지 않은 설치처는 NONE. `savedBy` 는 계정 id — 화면이 이름으로 바꾼다 */
export async function cloudCredential(ctx: Ctx, f?: CloudFetch): Promise<CloudCredentialDto> {
  const p = provider()
  if (!p || !isSuperadmin(ctx)) return { mode: 'NONE' }
  const row = await prisma.cloudCredential.findUnique({
    where: { provider: p }, select: { keyIdTail: true, savedAt: true, savedBy: true, missing: true },
  })
  if (row) return { mode: 'KEY', key: masked(row.keyIdTail)!, savedAt: row.savedAt.toISOString(), savedBy: row.savedBy, missing: row.missing }
  if (await hasInstanceRole(f)) return { mode: 'INSTANCE_ROLE' }
  return { mode: 'NO_KEY', canSeal: canSeal() }
}

/** 화면 표시용 — 저장한 사람을 이름으로 바꾼다(계정 id 를 화면에 보내지 않음, 절대 규칙 2) */
export type CloudCredentialView =
  | Exclude<CloudCredentialDto, { mode: 'KEY' }>
  | (Omit<Extract<CloudCredentialDto, { mode: 'KEY' }>, 'savedBy'> & { savedByName: string })

export async function cloudCredentialView(ctx: Ctx, f?: CloudFetch): Promise<CloudCredentialView> {
  const d = await cloudCredential(ctx, f)
  if (d.mode !== 'KEY') return d
  const { savedBy, ...rest } = d
  const name = await actorNameLabeler([savedBy])
  return { ...rest, savedByName: name(savedBy) }
}

export type SaveCloudKeyResult = { key: string; missing: string[] }

function reasonOf(raw: string): string {
  const reason = raw.trim()
  if (!reason) throw new Invalid('변경 사유를 입력해야 합니다.')
  if (reason.length > REASON_MAX) throw new Invalid(`변경 사유는 ${REASON_MAX}자까지 입력할 수 있습니다.`)
  return reason
}

/** 넣기 · 바꾸기 — [저장]이 먼저 연결을 확인한다(13-342 ⑤) */
export async function saveCloudKey(
  ctx: Ctx, input: { accessKeyId: string; secretAccessKey: string; reason: string },
  f: CloudFetch = realCloudFetch, probeFetch?: CloudFetch, now = new Date(),
): Promise<SaveCloudKeyResult> {
  const p = provider()
  if (!p || !isSuperadmin(ctx)) throw new NotFound()
  if (await hasInstanceRole(probeFetch)) throw new Conflict('인스턴스 역할로 연결된 서버라 접근 키를 받지 않습니다.')
  if (!canSeal()) throw new Invalid('암호화 키(DATA_ENCRYPTION_KEY)가 없어 접근 키를 저장할 수 없습니다.')
  const reason = reasonOf(input.reason)
  const accessKeyId = input.accessKeyId.trim()
  const secretAccessKey = input.secretAccessKey.trim()
  if (!isKeyId(accessKeyId)) throw new Invalid('접근 키 ID 형식이 올바르지 않습니다.')
  if (!isSecret(secretAccessKey)) throw new Invalid('비밀 접근 키 형식이 올바르지 않습니다.')

  const r = await verifyCloudKey(f, { accessKeyId, secretAccessKey, sessionToken: null }, now)
  if (r.resources !== 'ok' && r.bill !== 'ok') throw new Invalid('연결을 확인하지 못했습니다. 접근 키와 권한을 확인하십시오.')
  // 권한 없음만 "빠진 권한" — 그 밖의 실패(잠시 닿지 않음)는 다음 수집에서 실패로 보인다
  const missing = [
    ...(r.resources === 'denied' ? [CLOUD_ACTIONS.resources] : []),
    ...(r.bill === 'denied' ? [CLOUD_ACTIONS.bill] : []),
  ]
  const sealed = seal(JSON.stringify({ accessKeyId, secretAccessKey }))
  const tail = tailOf(accessKeyId)

  await prisma.$transaction(async (tx) => {
    const before = await tx.cloudCredential.findUnique({ where: { provider: p }, select: { keyIdTail: true } })
    await tx.cloudCredential.upsert({
      where: { provider: p },
      create: { provider: p, sealed, keyIdTail: tail, savedAt: now, savedBy: ctx.userId, missing },
      update: { sealed, keyIdTail: tail, savedAt: now, savedBy: ctx.userId, missing },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: '클라우드 접근 키', action: before ? 'UPDATE' : 'CREATE',
      before: before ? { key: masked(before.keyIdTail) } : null,
      after: { key: masked(tail), missing, reason },
    })
  })
  return { key: masked(tail)!, missing }
}

/** 지우기 — 자동 수집이 멈춘다(확인 모달 한 줄) */
export async function deleteCloudKey(ctx: Ctx, input: { reason: string }): Promise<void> {
  const p = provider()
  if (!p || !isSuperadmin(ctx)) throw new NotFound()
  const reason = reasonOf(input.reason)
  await prisma.$transaction(async (tx) => {
    const before = await tx.cloudCredential.findUnique({ where: { provider: p }, select: { keyIdTail: true } })
    if (!before) throw new NotFound()
    await tx.cloudCredential.delete({ where: { provider: p } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: '클라우드 접근 키', action: 'DELETE',
      before: { key: masked(before.keyIdTail) }, after: { key: null, reason },
    })
  })
}

/**
 * 암호화 키를 바꾼 뒤 저장한 접근 키를 새 키로 다시 잠근다(`rotate-secret.sh data-key` 가 부르는 서버 명령 `npm run secret:reseal`).
 * 앞 키(`DATA_ENCRYPTION_KEY_PREVIOUS`)로 열고 지금 키로 잠근다. 값은 찍지 않고 건수만 돌려준다
 */
export async function resealCloudCredentials(): Promise<{ resealed: number }> {
  const rows = await prisma.cloudCredential.findMany({ select: { provider: true, sealed: true } })
  let resealed = 0
  for (const r of rows) {
    const plain = open(r.sealed)
    await prisma.cloudCredential.update({ where: { provider: r.provider }, data: { sealed: seal(plain) } })
    resealed++
  }
  return { resealed }
}

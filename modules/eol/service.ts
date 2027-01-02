// 보안 지원 종료 판정과 확인 기록. 층 2 —
// 자산은 `lifecycle.reads` 로만 읽는다(절대 규칙 3). 직접 조인하지 않는다.

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageEol, canReadEol } from '@/core/domain/auth/policy'
import { Invalid, NotFound, requireConfirm } from '@/core/domain/errors'
import { dayOf, daysBetween, kstDayOf, kstStamp, kstToday } from '@/core/domain/day'
import { writeChangeLog } from '@/core/app/record/change-log'
import { countOsDetailNone, getAssetOs, listOsAssets } from '@/modules/lifecycle/reads'
import { sameNameSubs } from '@/modules/directory/reads'
import type { AssetEosDto, EolRowDto, EolSummaryDto, HwSupportDto } from './dto'
import { ko } from './locales/ko'
import { endpointUpgradeMap, endpointUpgradeOn } from '@/core/app/endpoint/read'
import { maxOsView, normalizeOs, osAlias, osView } from '@/core/domain/os-name'
import { type Verdict, type VerdictSource, decide, deviceDecides, needsAction, parseMaxOs, pickEol, upgradeReasons } from './rules'

function requireRead(ctx: Ctx) {
  if (!canReadEol(ctx)) throw new NotFound()
}

/**
 * 쓰기 권한이 없으면 **404 를 던진다.** 조회를 404 로 숨기는 화면에서 쓰기가 403 이면
 * 찔러 보기로 기능 존재가 드러난다(07-pitfalls 34).
 */
function requireManage(ctx: Ctx) {
  requireRead(ctx)
  if (!canManageEol(ctx)) throw new NotFound()
}

type EolKey = `${string}/${string}`
const key = (product: string, release: string): EolKey => `${product}/${release}`

/** 수집분을 (제품/릴리스) 로 모아 둔다. 에디션 갈래가 여러 줄이다. */
async function loadEolMap() {
  const rows = await prisma.osEol.findMany({
    select: { product: true, release: true, edition: true, label: true, eolDate: true, policyLink: true, fetchedAt: true },
  })
  const map = new Map<EolKey, { edition: string; eolDate: string | null; label: string; policyLink: string | null }[]>()
  let fetchedOn: string | null = null
  for (const r of rows) {
    const k = key(r.product, r.release)
    const list = map.get(k) ?? []
    // null 은 종료일 미발표(지원 중) — 행이 있으므로 "수집 범위 밖" 건수에 들지 않는다(리뷰 R-373)
    list.push({ edition: r.edition, eolDate: r.eolDate ? dayOf(r.eolDate)! : null, label: r.label, policyLink: r.policyLink })
    map.set(k, list)
    // fetchedAt 은 시각 칸이다. dayOf 로 자르면 한국 00~09시에 수집일이 전날이 된다(R-8).
    const day = kstDayOf(r.fetchedAt)
    if (day && (!fetchedOn || day > fetchedOn)) fetchedOn = day
  }
  return { map, fetchedOn }
}

/**
 * 대시보드 오늘 할 일 "재확인 필요"(13-376 ④ · 리뷰 R-308) — 판정 목록의 재확인 필요 줄 수와 사유(OS 변경 · 판정 변경). 확인을 할 수 있는
 * 사람에게만(`canManageEol`) — 아니면 null. 목록과 같은 판정을 쓰려고 목록을 읽어 센다(수백 행)
 */
export async function countRecheckToday(ctx: Ctx): Promise<{ count: number; reasons: ('OS' | 'VERDICT')[] } | null> {
  if (!canManageEol(ctx)) return null
  const { rows } = await listEolAssets(ctx)
  const re = rows.filter((r) => r.needsRecheck)
  const verdict = re.filter((r) => r.recheckVerdict === true).length
  const reasons = ([['OS', re.length - verdict], ['VERDICT', verdict]] as const).filter(([, n]) => n > 0).map(([r]) => r)
  return { count: re.length, reasons }
}

/**
 * 판정 목록. 조치가 필요한 것만 올린다 — 보류도 올린다(등록을 유도해야 한다).
 *
 * 자산·수집분·하드웨어·확인기록을 한 번씩 읽어 메모리에서 맞춘다. 수집분은 제품
 * 세 개에 수백 행이고 하드웨어는 수십 행이라 질의를 쪼개는 쪽이 느리다.
 */
export async function listEolAssets(
  ctx: Ctx,
): Promise<{ rows: EolRowDto[]; summary: EolSummaryDto }> {
  requireRead(ctx)
  const today = kstToday()

  const [{ rows: assets, total }, { map, fetchedOn }, hw, reviews] = await Promise.all([
    listOsAssets(ctx),
    loadEolMap(),
    prisma.hwSupport.findMany({ select: { model: true, maxOs: true } }),
    prisma.eolReview.findMany({
      select: { assetId: true, verdict: true, osProduct: true, osRelease: true, osEdition: true, confirmedAt: true },
      orderBy: { confirmedAt: 'desc' },
    }),
  ])

  const hwMap = new Map(hw.map((h) => [h.model, h.maxOs]))
  // 기기 값(13-366 · 리뷰 R-302) — Intune 연동일 때만. 아니면 빈 표라 판정 · 화면이 예전과 같다
  const upgradeOn = endpointUpgradeOn()
  const upgrades = await endpointUpgradeMap(upgradeOn ? assets.map((a) => a.assetId) : [])
  // 자산당 가장 최근 확인 하나. 정렬이 내림차순이므로 처음 본 것이 최신이다.
  const latest = new Map<string, (typeof reviews)[number]>()
  for (const r of reviews) if (!latest.has(r.assetId)) latest.set(r.assetId, r)

  const out: EolRowDto[] = []
  const count = { UPGRADE: 0, REPLACE: 0, HOLD: 0 } as Record<Exclude<Verdict, 'NONE'>, number>
  // 판정을 못 한 자산. 목록에 올리면 "조치 없음" 이 조치 목록에 섞이고,
  // 아무 데도 적지 않으면 수집 범위 밖 OS 를 아무도 모른다. 숫자로 알린다.
  let notCollected = 0

  for (const a of assets) {
    // 입력한 표기를 통일한 뒤 비교한다(flows/eol "입력한 표기의 대조", 리뷰 R-372). 저장된 값은 그대로다
    const os = normalizeOs(a.osProduct, a.osRelease, a.osEdition)
    const rows = map.get(key(os.product, os.release)) ?? []
    const hit = pickEol(rows, os.edition)

    const maxOs = a.model ? hwMap.get(a.model) ?? null : null
    const parsed = parseMaxOs(maxOs)
    const maxRows = parsed ? map.get(key(parsed.product, parsed.release)) ?? [] : []
    // 상위 OS 는 에디션을 적지 않으므로 그 릴리스에서 가장 이른 것을 본다.
    const maxEol = maxRows.length > 0 ? pickEol(maxRows, '')!.eolDate : null

    const up = upgrades.get(a.assetId)
    const verdict = decide(
      { eolDate: hit?.eolDate ?? null, maxOsEolDate: maxEol, modelKnown: maxOs !== null, device: up?.eligibility ?? null },
      today,
    )
    const byDevice = deviceDecides(up?.eligibility)
    const source: VerdictSource = !upgradeOn || verdict === 'HOLD' || verdict === 'NONE' ? null : byDevice ? 'DEVICE' : 'MODEL'
    if (hit === null) notCollected += 1
    if (!needsAction(verdict)) continue
    count[verdict as Exclude<Verdict, 'NONE'>] += 1

    const view = osView(a.osProduct, a.osRelease, a.osEdition)
    const review = latest.get(a.assetId)
    const sameOs =
      review !== undefined &&
      review.osProduct === a.osProduct &&
      review.osRelease === a.osRelease &&
      review.osEdition === a.osEdition
    // 판정이 확인 때와 달라졌다(기기 값으로 교체 ↔ 업그레이드 — 13-366 ⑤). Intune 연동일 때만 — 아니면 예전 규칙(OS 만) 그대로
    const verdictChanged = upgradeOn && review !== undefined && review.verdict !== verdict

    out.push({
      assetId: a.assetId,
      assetNo: a.assetNo,
      name: a.name,
      // 사용자는 lifecycle 이 걸러서 낸다(05-questions U4-4) — 숨김이면 칸째 뺀다
      ...('holderName' in a ? { holderName: a.holderName } : {}),
      ...('holderId' in a ? { holderId: a.holderId } : {}),
      // 릴리스를 앞세우고 에디션은 보조로(screens/eol "OS 표기", 13-417 ③). 에디션 구분이 없는 릴리스 · 미확인은 보조 글자가 없다
      osLabel: view.name,
      osEditionKind: hit && !hit.guessed && rows.some((r) => r.edition !== '') ? view.edition : null,
      osAlias: osAlias(os.product, os.release, hit?.label),
      osProduct: a.osProduct,
      osRelease: a.osRelease,
      osEdition: a.osEdition,
      eolDate: hit?.eolDate ?? null,
      daysPast: hit?.eolDate ? daysBetween(hit.eolDate, today) : null,
      verdict,
      editionGuessed: hit?.guessed ?? false,
      notCollected: hit === null,
      model: a.model,
      maxOs: maxOsView(maxOs),
      policyLink: hit?.policyLink ?? null,
      confirmedAt: sameOs && !verdictChanged ? kstStamp(review!.confirmedAt) : null,
      needsRecheck: review !== undefined && (!sameOs || verdictChanged),
      ...(sameOs && verdictChanged ? { recheckVerdict: true } : {}),
      source,
      sourceDay: source === 'DEVICE' ? up!.day : null,
      reasons: source === 'DEVICE' && verdict === 'REPLACE' ? upgradeReasons(up!.failed) : [],
    })
  }

  // 사용자 — 같은 이름일 때만 "조직 · 직책"(리뷰 R-57). id 는 lifecycle 이 이름과 같은 판정으로 낸다 — 가린 줄은 넘기지 않는다
  const subs = await sameNameSubs(ctx, out.map((r) => ('holderName' in r ? r.holderId : null)))
  return {
    rows: out.map((r) => (r.holderId && 'holderName' in r && subs.has(r.holderId) ? { ...r, holderSub: subs.get(r.holderId)! } : r)),
    summary: {
      fetchedOn,
      upgrade: count.UPGRADE,
      replace: count.REPLACE,
      hold: count.HOLD,
      notCollected,
      osDetailNone: await countOsDetailNone(ctx),
      total,
      shown: assets.length,
    },
  }
}

/**
 * 자산 하나의 보안 지원 종료일(자산 상세 "끝나는 날", 03-decisions 13-97 · 리뷰 R-52). 목록(`listEolAssets`)과 같은 수집분 · 같은
 * 고르기(`pickEol`)를 쓴다 — 상세와 목록이 다른 날을 말하지 않게. 판정(업그레이드 · 교체)은 여기서 내지 않는다 — 날짜만이다.
 *
 * 자산은 `lifecycle.reads` 로만 읽는다(절대 규칙 3). 자산 조회 권한이 없거나 없는 자산이면 그쪽이 404 를 던진다.
 */
export async function getAssetEos(ctx: Ctx, assetId: string): Promise<AssetEosDto> {
  requireRead(ctx)
  const os = await getAssetOs(ctx, assetId)
  if (!os.osProduct || !os.osRelease) return { state: 'NO_OS', eolDate: null, editionGuessed: false }
  // 목록과 같은 표기 통일(리뷰 R-372) — 상세와 목록이 다른 날을 말하지 않게
  const k = normalizeOs(os.osProduct, os.osRelease, os.osEdition)
  const rows = await prisma.osEol.findMany({
    where: { product: k.product, release: k.release },
    select: { edition: true, label: true, eolDate: true, policyLink: true },
  })
  const hit = pickEol(
    rows.map((r) => ({ edition: r.edition, eolDate: r.eolDate ? dayOf(r.eolDate)! : null, label: r.label, policyLink: r.policyLink })),
    k.edition,
  )
  if (!hit) return { state: 'NOT_COLLECTED', eolDate: null, editionGuessed: false }
  // 종료일 미발표 — 지원 중이라 라이프사이클 ◆ 를 그리지 않는다(화면에 표시를 더하지 않는다, 리뷰 R-373)
  if (!hit.eolDate) return { state: 'UNANNOUNCED', eolDate: null, editionGuessed: false }
  return { state: 'FOUND', eolDate: hit.eolDate, editionGuessed: hit.guessed }
}

/**
 * 교체 판정을 확인했다고 남긴다. **확인 당시의 OS 를 스냅샷으로 함께 적는다** —
 * OS 가 바뀌면 그 확인은 무효가 되어야 한다(03-flows 7).
 *
 * 판정은 서버가 다시 계산한다. 화면이 보낸 판정을 그대로 믿으면 오래된 화면에서
 * 누른 확인이 틀린 판정으로 남는다.
 */
export async function confirmEol(
  ctx: Ctx,
  input: { assetId: string; note?: string | null },
): Promise<{ id: string }> {
  requireManage(ctx)
  const { rows } = await listEolAssets(ctx)
  const row = rows.find((r) => r.assetId === input.assetId)
  if (!row) throw new NotFound()
  if (row.verdict === 'HOLD') {
    throw new Invalid('설치 가능한 최신 OS를 먼저 등록하십시오.')
  }

  // eol_review 행이 곧 이력이다 — change_log 를 따로 남기지 않는다(03-service "이력을 따로
  // 남기지 않는 두 자리"). 빠지는 것은 이력뿐이고 트랜잭션 경계는 그대로 둔다(절대 규칙 6).
  return prisma.$transaction((tx) =>
    tx.eolReview.create({
      data: {
        assetId: row.assetId,
        verdict: row.verdict as 'UPGRADE' | 'REPLACE',
        osProduct: row.osProduct,
        osRelease: row.osRelease,
        osEdition: row.osEdition,
        confirmedBy: ctx.userId,
        note: input.note?.trim() || null,
      },
      select: { id: true },
    }),
  )
}

// ── 모델별 설치 가능한 최신 OS(hw_support) ──────────────────────────────────

export async function listHwSupport(ctx: Ctx): Promise<HwSupportDto[]> {
  requireRead(ctx)
  const rows = await prisma.hwSupport.findMany({
    select: { id: true, model: true, maxOs: true, updatedAt: true },
    orderBy: { model: 'asc' },
  })
  return rows.map((r) => ({ ...r, updatedAt: kstStamp(r.updatedAt) }))
}

function assertMaxOs(raw: string): string {
  const v = raw.trim()
  if (!parseMaxOs(v)) {
    // 직접 입력한 값을 해석할 수 없을 때(screens/eol "설치 가능한 최신 OS 의 선택", 13-450 · 리뷰 R-420). 선택 칸은 항상 해석할 수 있다
    throw new Invalid('설치 가능한 최신 OS와 버전을 각각 입력하십시오. 예: Windows, 11 24H2')
  }
  return v
}

export async function upsertHwSupport(
  ctx: Ctx,
  input: { model: string; maxOs: string },
): Promise<{ id: string }> {
  requireManage(ctx)
  const model = input.model.trim()
  if (!model) throw new Invalid('모델명을 입력해야 합니다.')
  const maxOs = assertMaxOs(input.maxOs)

  // 상위 OS 한 줄이 그 모델 자산 전체의 판정(업그레이드·교체·보류)을 가른다.
  // 누가 언제 무엇으로 바꿨는지 같은 트랜잭션에서 남긴다 — 절대 규칙 6.
  return prisma.$transaction(async (tx) => {
    const before = await tx.hwSupport.findUnique({ where: { model } })
    const after = await tx.hwSupport.upsert({
      where: { model },
      create: { model, maxOs, updatedBy: ctx.userId },
      update: { maxOs, updatedBy: ctx.userId },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'hw_support', entityId: after.id,
      type: before ? 'HW_SUPPORT_UPDATE' : 'HW_SUPPORT_CREATE',
      label: `${after.model} → ${after.maxOs}`,
      action: before ? 'UPDATE' : 'CREATE', before, after,
    })
    return { id: after.id }
  })
}

/**
 * 지우면 그 모델의 이미 끝난 자산이 업그레이드·교체에서 **판정 보류로 떨어진다.**
 * 행에 있던 `updatedBy` 도 함께 사라지므로, 지운 행 전체를 `before` 에 담아 남긴다.
 */
export async function deleteHwSupport(ctx: Ctx, id: string, opts: { confirmed?: boolean } = {}): Promise<void> {
  requireManage(ctx)
  const row = await prisma.hwSupport.findUnique({ where: { id }, select: { model: true } })
  if (!row) throw new NotFound()
  // 판정이 달라지는 자산 — 모델 값으로 업그레이드 · 교체를 판정한 그 모델의 자산은 판정 보류가 된다(confirm-0101, 리뷰 R-389).
  // 기기 값으로 판정한 자산은 그대로다. 판정 목록과 같은 계산(`listEolAssets`)을 요청할 때 한 번 한다
  const changed = opts.confirmed ? 0 : (await listEolAssets(ctx)).rows
    .filter((r) => r.model === row.model && (r.verdict === 'UPGRADE' || r.verdict === 'REPLACE') && r.source !== 'DEVICE').length
  requireConfirm(opts.confirmed ?? false, [changed > 0 && ko.hwDeleteHold(changed)])
  await prisma.$transaction(async (tx) => {
    const before = await tx.hwSupport.findUnique({ where: { id } })
    if (!before) throw new NotFound()
    await tx.hwSupport.delete({ where: { id } })
    await writeChangeLog(tx, ctx, {
      entity: 'hw_support', entityId: id,
      type: 'HW_SUPPORT_DELETE',
      label: `${before.model} → ${before.maxOs}`,
      action: 'DELETE', before,
    })
  })
}

export { ko }

/**
 * 자산마다 보안 지원 종료일 — 즉시 내보내기 "위험 평가 자료"(03-flows 15 · 13-327 · 리뷰 R-279)의 칸. 판정 목록과 같은 고르기(`pickEol`,
 * 에디션이 비면 그 릴리스의 가장 이른 날). 받은 OS 는 부르는 쪽이 자산 조회로 이미 읽은 값이다. OS 가 없거나 미수집이면 넣지 않는다
 */
export async function listEosDates(
  ctx: Ctx, items: { assetId: string; osProduct: string | null; osRelease: string | null; osEdition: string | null }[],
): Promise<Map<string, string>> {
  requireRead(ctx)
  const out = new Map<string, string>()
  if (items.every((a) => !a.osProduct || !a.osRelease)) return out
  const { map } = await loadEolMap()
  for (const a of items) {
    if (!a.osProduct || !a.osRelease) continue
    const k = normalizeOs(a.osProduct, a.osRelease, a.osEdition)
    const hit = pickEol(map.get(key(k.product, k.release)) ?? [], k.edition)
    if (hit?.eolDate) out.set(a.assetId, hit.eolDate)
  }
  return out
}

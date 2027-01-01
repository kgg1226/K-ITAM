// 자산 지도(층 3) — 여러 원장을 모아 본다. 지금은 대시보드 "최근 변경" 하나다(04-architecture, 05-questions U7-7, 단계 U-7b).
// 자산 이력은 lifecycle.reads, 소프트웨어 할당 · 해제는 account.reads 로 받는다 — 두 모듈은 같은 층 1 이라 서로 읽지 못하므로
// 위 층이 모은다. 사용자 이름은 그 이력을 가진 모듈이 공개 범위로 거른 값을 그대로 쓴다. 자기 표가 없다.
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManageNetworkMap } from '@/core/domain/auth/policy'
import { completeCheckAutoIn } from '@/core/app/record/periodic-check'
import { Invalid, NotFound } from '@/core/domain/errors'
import { cleanFileName } from '@/core/domain/text-normalize'
import { kstToday, relativeTime } from '@/core/domain/day'
import { prisma } from '@/core/infra/db'
import { fileStore } from '@/core/infra/file-store'
import { Prisma } from '@prisma/client'
import { actorNameLabeler } from '@/core/app/account/names'
import { writeChangeLog } from '@/core/app/record/change-log'
import { readCloudMap } from '@/core/app/cloud/map'
import { isFeatureOn } from '@/core/domain/features'
import { listAssetsByIds, listNetworkAssets, listRecentAssetChanges, type NetworkAssetDto } from '@/modules/lifecycle/reads'
import { listRecentSeatChanges } from '@/modules/account/reads'
import { sameNameSubs } from '@/modules/directory/reads'
import {
  MAP_FILE_MAX_BYTES, mapFileKind, mapNoteError, mergeRecent, nextMapVersion, storedKind,
  type MapFileKind, type RecentEvent,
} from './rules'
import { EMPTY_DRAWING, kindOfAsset, parseDrawing, type DrawAsset, type Drawing } from './drawing'
import type { CloudMapViewDto, NetworkDrawDto, NetworkMapDto, RecentChangeDto } from './dto'
import { ko } from './locales/ko'

/** 화면에 보이는 줄 수(screens.md "대시보드") */
const ROWS = 5
/** 묶기 전에 넉넉히 읽는 수 — 한 사람이 여러 명에게 할당하면 묶여서 줄이 줄어든다 */
const READ = 40

/** 대시보드 "최근 변경" — 자산 할당 · 반납 · 분실 신고와 소프트웨어 할당 · 해제를 시각 순으로 섞어 5줄. */
export async function listRecentChanges(ctx: Ctx, now = new Date()): Promise<RecentChangeDto[]> {
  const [assets, seats] = await Promise.all([listRecentAssetChanges(ctx, READ), listRecentSeatChanges(ctx, READ)])
  const events: RecentEvent[] = [
    ...assets.map((a) => ({
      id: a.id, at: a.at, kind: a.kind, targetId: a.assetId, target: a.assetNo, actorId: a.actorId,
      ...(a.incidentKind ? { incidentKind: a.incidentKind } : {}),
      ...('holderName' in a ? { user: a.holderName ?? null, userId: a.holderId ?? null } : {}),
    })),
    ...seats.map((s) => ({
      id: s.id, at: s.at, kind: s.kind === 'ASSIGN' ? 'SEAT_ASSIGN' as const : 'SEAT_RELEASE' as const,
      targetId: s.softwareId, target: s.planName ? `${s.softwareName} ${s.planName}` : s.softwareName, actorId: s.actorId,
      ...(s.shared ? { user: null } : 'personName' in s ? { user: s.personName ?? null, userId: s.personId ?? null } : {}),
    })),
  ]
  const lines = mergeRecent(events, ROWS)
  // 사람 이름이 하나인 줄만 — 같은 이름일 때만 "조직 · 직책"(screens "대시보드 최근 변경", 리뷰 R-57). "n명" 으로 묶인 줄 · 이름이 가려진 줄은 없다
  const one = (l: (typeof lines)[number]) => (l.count === 1 && l.user ? l.userId ?? null : null)
  const subs = await sameNameSubs(ctx, lines.map(one))
  return lines.map((l) => {
    const uid = one(l)
    return {
      id: l.id,
      kind: l.kind,
      target: l.target,
      href: l.targetId ? (l.kind.startsWith('SEAT') ? `/software/${l.targetId}` : `/assets/${l.targetId}`) : null,
      ...(l.count > 1 ? {} : 'user' in l ? { user: l.user ?? null } : {}),
      ...(uid && subs.has(uid) ? { userSub: subs.get(uid)! } : {}),
      ...(l.incidentKind ? { incident: ko.incidentKind[l.incidentKind] ?? l.incidentKind } : {}),
      count: l.count,
      when: relativeTime(l.at, now),
    }
  })
}

// ── 네트워크 구성도(03-flows 27, 03-decisions 13-253, 리뷰 R-191 — ISMS-P 2.6.1) ─────────
//
// 표 `network_map_version` 은 이 모듈의 것이다. 조회 · 올리기 · 내려받기 세 지점 모두 최고 관리자만(`canManageNetworkMap`) —
// 아니면 없는 것과 같다(404). 고치기 · 지우기는 없다(판 이력이 증적).

/** 판 목록 — 최신이 위, 첫 줄이 현재 판 */
export async function listNetworkMap(ctx: Ctx): Promise<NetworkMapDto> {
  if (!canManageNetworkMap(ctx)) throw new NotFound()
  const [rows, drawnRows] = await Promise.all([
    prisma.networkMapVersion.findMany({
      orderBy: { version: 'desc' },
      select: { id: true, version: true, filename: true, size: true, note: true, uploadedBy: true, uploadedAt: true },
    }),
    prisma.networkMapVersion.findMany({ where: { drawing: { not: Prisma.DbNull } }, select: { id: true } }),
  ])
  const name = await actorNameLabeler(rows.map((r) => r.uploadedBy))
  const drawn = new Set(drawnRows.map((r) => r.id))
  return {
    disposed: rows[0] && drawn.has(rows[0].id) ? await countDisposedIn(ctx, rows[0].id) : 0,
    versions: rows.map((r) => ({
      id: r.id, version: r.version, day: kstToday(r.uploadedAt), uploader: name(r.uploadedBy), note: r.note,
      filename: r.filename, kind: storedKind(r.filename), size: r.size, drawn: drawn.has(r.id),
    })),
  }
}

/** 저장된 그림 — 직접 그린 버전이 아니면 null */
async function drawingOf(id: string): Promise<Drawing | null> {
  const row = await prisma.networkMapVersion.findUnique({ where: { id }, select: { drawing: true } })
  return row?.drawing ? parseDrawing(row.drawing) : null
}

const linkedIds = (d: Drawing) => [...new Set(d.nodes.flatMap((n) => (n.assetId ? [n.assetId] : [])))]

/** 그림에 연결된 자산 중 폐기된 수 — 구성도 현행화 신호 */
async function countDisposedIn(ctx: Ctx, id: string): Promise<number> {
  const d = await drawingOf(id)
  if (!d) return 0
  // 연결된 자산만 읽는다 — 후보 목록의 상한에 걸려 빠지지 않게(리뷰 R-328)
  return (await listAssetsByIds(ctx, linkedIds(d))).filter((a) => a.disposed).length
}

const drawAssetOf = (a: NetworkAssetDto) =>
  ({ id: a.id, assetNo: a.assetNo, name: a.name, kind: kindOfAsset(`${a.name} ${a.model ?? ''}`), disposed: a.disposed })

/**
 * 구성도 그리기 화면(03-flows 48) — 조회 지점. `fromId` 버전의 그림에서 이어 그리고, 없으면 빈 화면이다. 직접 그린 버전이 아니면 404.
 * 자산 목록은 서버 · 네트워크 자산(상한까지)과 그림에 이미 연결된 자산(폐기 포함, 상한과 별도로 모두)의 번호 · 이름만 보낸다(절대 규칙 2).
 * 후보가 상한을 넘으면 `more` — 화면이 검색을 서버(`listNetworkDrawAssets`)에서 한다(리뷰 R-328).
 */
export async function getNetworkDraw(ctx: Ctx, fromId?: string): Promise<NetworkDrawDto> {
  if (!canManageNetworkMap(ctx)) throw new NotFound()
  const from = fromId
    ? await prisma.networkMapVersion.findUnique({ where: { id: fromId }, select: { id: true, version: true } })
    : null
  const drawing = from ? await drawingOf(from.id) : EMPTY_DRAWING
  if ((fromId && !from) || !drawing) throw new NotFound()
  const [candidates, linked] = await Promise.all([listNetworkAssets(ctx), listAssetsByIds(ctx, linkedIds(drawing))])
  const byId = new Map([...candidates.rows, ...linked].map((a) => [a.id, a]))
  return {
    from: from?.version ?? null,
    drawing,
    assets: [...byId.values()].sort((a, b) => a.assetNo.localeCompare(b.assetNo)).map(drawAssetOf),
    more: candidates.more,
  }
}

/** 검색어 최대 길이 — 자산번호 · 이름 칸과 같은 범위 */
const DRAW_FIND_MAX = 100

/**
 * 구성도 그리기의 자산 후보 검색(리뷰 R-328) — 후보가 상한을 넘을 때 화면이 부른다. 권한은 그리기 화면과 같은 `canManageNetworkMap`.
 * 폐기 아닌 서버 · 네트워크 자산 중 자산번호 · 이름 · 모델에 검색어가 든 것을 상한까지.
 */
export async function listNetworkDrawAssets(ctx: Ctx, q: string): Promise<{ assets: DrawAsset[]; more: boolean }> {
  if (!canManageNetworkMap(ctx)) throw new NotFound()
  const { rows, more } = await listNetworkAssets(ctx, { q: q.slice(0, DRAW_FIND_MAX) })
  return { assets: rows.map(drawAssetOf), more }
}

/** 판 번호가 겹쳤을 때 다시 세는 횟수 — 동시에 올린 두 사람이 같은 번호를 잡으면 뒤의 것이 유일 제약에 걸린다 */
const VERSION_RETRY = 3

const isUniqueHit = (e: unknown) => typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'

/**
 * 새 판 올리기(03-flows 27 "새 판" · "기록"). 형식(PNG · PDF · .drawio — 이름과 내용이 같아야 함) · 크기 · 바뀐 점을 본 뒤 파일을 먼저 두고,
 * 판 한 줄과 `NETWORK_MAP_UPLOAD` 를 한 트랜잭션에 쓴다 — 저장소(S3)는 DB 트랜잭션에 들어오지 않는다(첨부와 같은 꼴). 판 번호는
 * 트랜잭션 안에서 가장 큰 번호 + 1 로 정하고, 겹치면 다시 센다. 끝내 못 쓰면 둔 파일을 지운다.
 */
export async function createNetworkMapVersion(
  ctx: Ctx, input: { filename: string; bytes: Uint8Array; note: string; drawing?: unknown },
): Promise<{ id: string; version: number }> {
  if (!canManageNetworkMap(ctx)) throw new NotFound()
  const bad = mapNoteError(input.note)
  if (bad === 'required') throw new Invalid(ko.mapNoteRequired)
  if (bad === 'tooLong') throw new Invalid(ko.mapNoteTooLong)
  if (input.bytes.byteLength === 0) throw new Invalid(ko.mapFileEmpty)
  if (input.bytes.byteLength > MAP_FILE_MAX_BYTES) throw new Invalid(ko.mapFileTooBig)
  const filename = cleanFileName(input.filename)
  const kind = mapFileKind(filename, input.bytes)
  if (!kind) throw new Invalid(ko.mapFileKind)
  // 화면에서 그린 버전(03-flows 48) — 파일은 그림으로 만든 PNG, 이어 그릴 값은 함께 저장한다
  const drawing = input.drawing === undefined ? null : parseDrawing(input.drawing)
  if (input.drawing !== undefined && (!drawing || kind !== 'png')) throw new Invalid(ko.drawInvalid)
  const note = input.note.trim()
  const id = crypto.randomUUID()
  const fileKey = `network-map/${id}`
  await fileStore().put(fileKey, input.bytes, 'application/octet-stream')
  try {
    for (let i = 0; ; i++) {
      try {
        return await prisma.$transaction(async (tx) => {
          const top = await tx.networkMapVersion.aggregate({ _max: { version: true } })
          const version = nextMapVersion(top._max.version)
          const row = await tx.networkMapVersion.create({
            data: {
              id, version, fileKey, filename, size: input.bytes.byteLength, note, uploadedBy: ctx.userId,
              ...(drawing ? { drawing: drawing as unknown as Prisma.InputJsonValue } : {}),
            },
          })
          await writeChangeLog(tx, ctx, {
            entity: 'network_map_version', entityId: row.id, type: 'NETWORK_MAP_UPLOAD',
            label: ko.mapVersionLabel(version), action: 'CREATE', after: { versionNo: version, filename, note },
          })
          // 정기 점검 "구성도 현행화" 의 올해 기록(03-flows 26 "자동 완료", 13-385 · 리뷰 R-317) — 같은 트랜잭션. 이미 있으면 그대로
          await completeCheckAutoIn(tx, ctx, 'NETWORK_MAP', new Date())
          return { id, version }
        })
      } catch (e) {
        if (isUniqueHit(e) && i + 1 < VERSION_RETRY) continue
        throw e
      }
    }
  } catch (e) {
    await fileStore().delete(fileKey).catch(() => {})
    throw e
  }
}

/**
 * 내려받기 · 미리보기 — 절대 규칙 7 의 "첨부 다운로드" 지점(07-permissions "내려받기 지점"). **정책을 먼저 묻고, 그다음에 판 행과
 * 파일을 읽는다.** 미리보기는 PNG · PDF 만 — draw.io 는 늘 내려받기다.
 */
export async function getNetworkMapFile(
  ctx: Ctx, id: string,
): Promise<{ filename: string; kind: MapFileKind; bytes: Uint8Array }> {
  if (!canManageNetworkMap(ctx)) throw new NotFound()
  const row = await prisma.networkMapVersion.findUnique({ where: { id } })
  if (!row) throw new NotFound()
  const bytes = await fileStore().get(row.fileKey)
  if (!bytes) throw new NotFound()
  return { filename: row.filename, kind: storedKind(row.filename), bytes }
}

/**
 * 구성도 클라우드 탭(03-flows 43 · 리뷰 R-294) — 조회 지점. 최고 관리자가 아니면 404, 기능 "클라우드 구성도" 가 꺼져 있거나 클라우드
 * 연결이 없으면 null(탭 숨김). 원장 연결은 그림에 있는 자원만 보낸다(절대 규칙 2).
 */
export async function getCloudMapView(ctx: Ctx): Promise<CloudMapViewDto | null> {
  if (!canManageNetworkMap(ctx)) throw new NotFound()
  if (!isFeatureOn(ctx.features, 'cloud-map')) return null
  const v = await readCloudMap()
  if (!v) return null
  const drawn = new Set([...(v.map?.servers ?? []), ...(v.map?.lbs ?? []), ...(v.map?.dbs ?? [])].map((x) => x.id))
  return {
    collectedAt: v.collectedAt?.toISOString() ?? null,
    map: v.map,
    unplaced: v.unplaced,
    failed: v.failed ? { at: v.failed.at.toISOString(), reason: v.failed.reason } : null,
    ledger: [...v.ledger].filter(([r]) => drawn.has(r)).sort(([a], [b]) => a.localeCompare(b)),
    exposed: isFeatureOn(ctx.features, 'public-servers') ? [...v.exposed].filter((r) => drawn.has(r)).sort() : [],
  }
}

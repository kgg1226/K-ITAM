import { Prisma } from '@prisma/client'
import type { Asset, Grade } from '@/core/domain/asset/types'
import type { CarryKeys } from '@/core/domain/asset/repo'
import type {
  AssetEventRepo, AssetNoIssuer, AssetRepo, NoticeRepo, UnitOfWork,
} from '@/core/domain/asset/repo'
import type { IncidentStatus, OpStatus } from '@/core/domain/asset/types'
import type { NotifyTaskKind } from '@/core/domain/notify/kinds'
import { Conflict } from '@/core/domain/errors'
import { NOT_LOST_WHERE } from '@/core/domain/asset/rules'
import { common } from '@/core/locales/ko'
import { issueAssetNo } from '@/core/app/asset/asset-no'
import { resolveNotices } from '@/core/app/notify'
import { dayOf, dayToDate } from '@/core/domain/day'
import { prisma } from '../db'

type Row = Prisma.AssetGetPayload<Record<string, never>>

function toDomain(r: Row): Asset {
  return {
    id: r.id,
    version: r.version,
    assetNo: r.assetNo,
    serial: r.serial,
    name: r.name,
    classId: r.classId,
    attrs: (r.attrs ?? {}) as Record<string, unknown>,
    opStatus: r.opStatus,
    incidentStatus: r.incidentStatus,
    incidentKind: r.incidentKind,
    auditUnchecked: r.auditUnchecked,
    repairAfterReturn: r.repairAfterReturn,
    holderId: r.holderId,
    sharedOrgId: r.sharedOrgId,
    cia: { c: r.ciaC as Grade, i: r.ciaI as Grade, a: r.ciaA as Grade },
    ciaSource: r.ciaSource,
    inheritedFrom: r.inheritedFrom,
    warrantyUntil: day(r.warrantyUntil),
    eolUntil: day(r.eolUntil),
    model: r.model,
    osProduct: r.osProduct,
    osRelease: r.osRelease,
    osEdition: r.osEdition,
    osDetail: r.osDetail,
    osDetailAt: day(r.osDetailAt),
    purchasePrice: r.purchasePrice === null ? null : r.purchasePrice.toString(),
    purchasedAt: day(r.purchasedAt),
    noReplace: r.noReplace,
    loanApproverId: r.loanApproverId,
    loanReason: r.loanReason,
    loanDueAt: day(r.loanDueAt),
    carryOutAt: day(r.carryOutAt),
    carryOutReason: r.carryOutReason,
    carryOutMemo: r.carryOutMemo,
    carryOutApproverId: r.carryOutApproverId,
    carryInDueAt: day(r.carryInDueAt),
  }
}

/** DATE 칸은 화면까지 YYYY-MM-DD 문자열로 다닌다 — 룰북 02. */
const day = dayOf

class PrismaAssetRepo implements AssetRepo {
  constructor(private tx: Prisma.TransactionClient) {}

  async findById(id: string) {
    const r = await this.tx.asset.findUnique({ where: { id } })
    return r ? toDomain(r) : null
  }

  async findByAssetNo(assetNo: string) {
    const r = await this.tx.asset.findUnique({ where: { assetNo } })
    return r ? toDomain(r) : null
  }

  async findBySerial(serial: string) {
    const r = await this.tx.asset.findFirst({ where: { serial } })
    return r ? toDomain(r) : null
  }

  count({ notLost, ...where }: { opStatus?: OpStatus; incidentStatus?: IncidentStatus; notLost?: true }) {
    return this.tx.asset.count({ where: notLost ? { ...where, AND: [NOT_LOST_WHERE] } : where })
  }

  async holderLeft(holderId: string) {
    const p = await this.tx.person.findUnique({ where: { id: holderId }, select: { status: true } })
    return p?.status === 'LEFT'
  }

  async create(a: Omit<Asset, 'id' | 'version' | 'incidentKind' | 'repairAfterReturn' | 'purchasePrice' | 'purchasedAt' | 'noReplace' | 'loanApproverId' | 'loanReason' | 'loanDueAt' | 'sharedOrgId' | 'osDetail' | 'osDetailAt' | CarryKeys> & Partial<Pick<Asset, 'osDetail' | 'osDetailAt'>>) {
    const r = await this.tx.asset.create({
      data: {
        assetNo: a.assetNo, serial: a.serial, name: a.name,
        classId: a.classId,
        attrs: a.attrs as Prisma.InputJsonValue,
        opStatus: a.opStatus, incidentStatus: a.incidentStatus,
        holderId: a.holderId,
        ciaC: a.cia.c, ciaI: a.cia.i, ciaA: a.cia.a, ciaSource: a.ciaSource,
        inheritedFrom: a.inheritedFrom,
        warrantyUntil: a.warrantyUntil ? dayToDate(a.warrantyUntil) : null,
        eolUntil: a.eolUntil ? dayToDate(a.eolUntil) : null,
        model: a.model, osProduct: a.osProduct,
        osRelease: a.osRelease, osEdition: a.osEdition,
        osDetail: a.osDetail ?? null, osDetailAt: a.osDetail && a.osDetailAt ? dayToDate(a.osDetailAt) : null,
      },
    })
    return toDomain(r)
  }

  async save(a: Asset) {
    // version 을 조건에 넣어 그 사이 남이 고쳤으면 0건이 갱신된다.
    const n = await this.tx.asset.updateMany({
      where: { id: a.id, version: a.version },
      data: {
        version: { increment: 1 },
        assetNo: a.assetNo, serial: a.serial, name: a.name,
        classId: a.classId,
        attrs: a.attrs as Prisma.InputJsonValue,
        opStatus: a.opStatus, incidentStatus: a.incidentStatus, incidentKind: a.incidentKind,
        auditUnchecked: a.auditUnchecked, repairAfterReturn: a.repairAfterReturn, holderId: a.holderId, sharedOrgId: a.sharedOrgId,
        ciaC: a.cia.c, ciaI: a.cia.i, ciaA: a.cia.a, ciaSource: a.ciaSource,
        inheritedFrom: a.inheritedFrom,
        warrantyUntil: a.warrantyUntil ? dayToDate(a.warrantyUntil) : null,
        eolUntil: a.eolUntil ? dayToDate(a.eolUntil) : null,
        model: a.model, osProduct: a.osProduct,
        osRelease: a.osRelease, osEdition: a.osEdition,
        osDetail: a.osDetail, osDetailAt: a.osDetail && a.osDetailAt ? dayToDate(a.osDetailAt) : null,
        purchasePrice: a.purchasePrice === null ? null : BigInt(a.purchasePrice),
        purchasedAt: a.purchasedAt ? dayToDate(a.purchasedAt) : null,
        noReplace: a.noReplace,
        loanApproverId: a.loanApproverId, loanReason: a.loanReason,
        loanDueAt: a.loanDueAt ? dayToDate(a.loanDueAt) : null,
        carryOutAt: a.carryOutAt ? dayToDate(a.carryOutAt) : null,
        carryOutReason: a.carryOutReason, carryOutMemo: a.carryOutMemo, carryOutApproverId: a.carryOutApproverId,
        carryInDueAt: a.carryInDueAt ? dayToDate(a.carryInDueAt) : null,
      },
    })
    if (n.count === 0) {
      throw new Conflict(common.stale)
    }
  }

  async findManyByIds(ids: readonly string[]) {
    const out: Asset[] = []
    for (let i = 0; i < ids.length; i += BULK_CHUNK) {
      const rows = await this.tx.asset.findMany({ where: { id: { in: ids.slice(i, i + BULK_CHUNK) as string[] } } })
      out.push(...rows.map(toDomain))
    }
    return out
  }

  async setAuditUncheckedMany(assets: readonly Pick<Asset, 'id' | 'version'>[], value: boolean) {
    // (id, version) 쌍을 조건으로 — 그 사이 남이 고친 자산이 있으면 갱신 건수가 모자란다(save 와 같은 판정)
    for (let i = 0; i < assets.length; i += BULK_CHUNK) {
      const part = assets.slice(i, i + BULK_CHUNK)
      const n = await this.tx.asset.updateMany({
        where: { OR: part.map((a) => ({ id: a.id, version: a.version })) },
        data: { auditUnchecked: value, version: { increment: 1 } },
      })
      if (n.count !== part.length) throw new Conflict(common.stale)
    }
  }
}

/** 대량 작업의 한 번 조회 · 갱신 크기 — 조건 수가 커져도 질의 하나가 지나치게 길어지지 않게 나눈다 */
const BULK_CHUNK = 1000

/** 도메인은 DbNull 을 모른다. 경계에서 바꿔 넣는다. */
function json(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return v === null || v === undefined ? Prisma.DbNull : (v as Prisma.InputJsonValue)
}

class PrismaAssetEventRepo implements AssetEventRepo {
  constructor(private tx: Prisma.TransactionClient) {}

  async append(e: Parameters<AssetEventRepo['append']>[0]) {
    await this.tx.assetEvent.create({
      data: {
        assetId: e.assetId, type: e.type,
        // 등록 이벤트의 before 는 비어 있다. nullable Json 에 JS null 을 넣으면 Prisma 가 거부한다.
        before: json(e.before),
        after: json(e.after),
        actorId: e.actorId, source: e.source,
        batchId: e.batchId ?? null, note: e.note ?? null,
      },
    })
  }

  async appendMany(es: Parameters<AssetEventRepo['appendMany']>[0]) {
    for (let i = 0; i < es.length; i += BULK_CHUNK) {
      await this.tx.assetEvent.createMany({
        data: es.slice(i, i + BULK_CHUNK).map((e) => ({
          assetId: e.assetId, type: e.type,
          before: json(e.before), after: json(e.after),
          actorId: e.actorId, source: e.source,
          batchId: e.batchId ?? null, note: e.note ?? null,
        })),
      })
    }
  }
}

class PrismaAssetNoIssuer implements AssetNoIssuer {
  constructor(private tx: Prisma.TransactionClient) {}

  issue(classCode: string | null) {
    return issueAssetNo(this.tx, classCode)
  }
}

class PrismaNoticeRepo implements NoticeRepo {
  constructor(private tx: Prisma.TransactionClient) {}

  resolve(kind: NotifyTaskKind, targetId: string | null) {
    return resolveNotices(this.tx, kind, targetId)
  }
}

/**
 * 이미 열린 트랜잭션 위의 자산 저장소. 모듈이 **자기 표와 자산을 한 트랜잭션에서** 바꿔야 할 때
 * 쓴다 — 실사 마감(audit_item + 자산 표시), CSV 적용(import_batch + 자산). 절대 규칙 6.
 */
export function reposIn(tx: Prisma.TransactionClient) {
  return {
    asset: new PrismaAssetRepo(tx),
    event: new PrismaAssetEventRepo(tx),
    assetNo: new PrismaAssetNoIssuer(tx),
    notice: new PrismaNoticeRepo(tx),
  }
}

export const unitOfWork: UnitOfWork = {
  run(fn) {
    return prisma.$transaction((tx) => fn(reposIn(tx)))
  },
}

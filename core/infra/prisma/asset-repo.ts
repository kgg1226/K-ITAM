import type { Prisma } from '@prisma/client'
import type { Asset, Grade } from '@/core/domain/asset/types'
import type { AssetEventRepo, AssetRepo, UnitOfWork } from '@/core/domain/asset/repo'
import { prisma } from '../db'

type Row = Prisma.AssetGetPayload<Record<string, never>>

function toDomain(r: Row): Asset {
  return {
    id: r.id,
    version: r.version,
    assetNo: r.assetNo,
    serial: r.serial,
    name: r.name,
    attrs: (r.attrs ?? {}) as Record<string, unknown>,
    opStatus: r.opStatus,
    incidentStatus: r.incidentStatus,
    auditFlag: r.auditFlag,
    holderId: r.holderId,
    cia: { c: r.ciaC as Grade, i: r.ciaI as Grade, a: r.ciaA as Grade },
    ciaSource: r.ciaSource,
  }
}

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

  async create(a: Omit<Asset, 'id' | 'version'>) {
    const r = await this.tx.asset.create({
      data: {
        assetNo: a.assetNo, serial: a.serial, name: a.name,
        attrs: a.attrs as Prisma.InputJsonValue,
        opStatus: a.opStatus, incidentStatus: a.incidentStatus,
        holderId: a.holderId,
        ciaC: a.cia.c, ciaI: a.cia.i, ciaA: a.cia.a, ciaSource: a.ciaSource,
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
        attrs: a.attrs as Prisma.InputJsonValue,
        opStatus: a.opStatus, incidentStatus: a.incidentStatus,
        auditFlag: a.auditFlag, holderId: a.holderId,
        ciaC: a.cia.c, ciaI: a.cia.i, ciaA: a.cia.a, ciaSource: a.ciaSource,
      },
    })
    if (n.count === 0) {
      throw new Error('다른 사람이 먼저 수정했습니다. 새로고침 후 다시 시도하십시오.')
    }
  }
}

class PrismaAssetEventRepo implements AssetEventRepo {
  constructor(private tx: Prisma.TransactionClient) {}

  async append(e: Parameters<AssetEventRepo['append']>[0]) {
    await this.tx.assetEvent.create({
      data: {
        assetId: e.assetId, type: e.type,
        before: e.before as Prisma.InputJsonValue,
        after: e.after as Prisma.InputJsonValue,
        actorId: e.actorId, source: e.source,
      },
    })
  }
}

export const unitOfWork: UnitOfWork = {
  run(fn) {
    return prisma.$transaction((tx) =>
      fn({ asset: new PrismaAssetRepo(tx), event: new PrismaAssetEventRepo(tx) }),
    )
  },
}

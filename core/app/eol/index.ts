// OS 보안 지원 종료일 수집. `endoflife.date` **v1** API 를 쓴다.
//
// 구 API(`/api/{product}.json`)를 쓰지 않는 이유: `eol` 이 날짜와 boolean 으로
// 섞여 온다. macOS 15·26·27 이 `false` 이고 그것을 날짜로 읽으면 1970-01-01 이
// 되어 **최신 macOS 가 전부 지원 종료로 판정된다**(05-operations).
//
// 인증키가 없다 — 비밀 목록이 늘지 않는다. 보내는 값도 제품 이름뿐이다.

import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'
import { notify } from '@/core/app/notify'
import { kstToday } from '@/core/domain/day'
import { SchemaChanged, pickPolicyLink, pickReleases } from './parse'
import { buildOsChoices, type OsProductChoice } from '@/core/domain/os-choice'

const BASE = 'https://endoflife.date/api/v1/products'

/** 설계가 다루는 `osProduct` 세 값(02-data-model). 늘리려면 자산 등록 화면도 함께 본다. */
export const PRODUCTS = ['macos', 'windows', 'ubuntu'] as const

export type CollectResult = {
  saved: number
  /** 제품별 결과. 하나가 실패해도 나머지는 저장한다. */
  failed: { product: string; why: string }[]
}

/**
 * 세 제품의 종료일을 긁어 저장한다. 매월 1일 03:00.
 *
 * **이미 있는 행은 덮지 않는다**(`skipDuplicates`). 한 번 적용한 종료일이
 * 나중에 바뀌면 그 날짜로 세운 교체 예산을 소명할 수 없다.
 *
 * **막지 않는다.** 환율은 7일을 넘기면 자동 적용을 막지만, 종료일은 한 달 전
 * 수집분으로 판정해도 결과가 거의 같고(몇 년 단위다) 막으면 목록이 통째로 비어
 * 더 위험하다. 대신 `fetchedAt` 을 화면에 띄워 사람이 알아차리게 한다.
 */
export async function collectOsEol(
  products: readonly string[] = PRODUCTS,
): Promise<CollectResult> {
  let saved = 0
  const failed: { product: string; why: string }[] = []

  for (const product of products) {
    try {
      saved += await collectOne(product)
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      failed.push({ product, why })
      // `why` 는 알림 본문과 반환값에만 쓴다. 로그에는 이름과 코드만(규칙 9).
      log.error({ product, ...errFields(e) }, 'OS 종료일 수집 실패')
      // 스키마가 바뀐 것은 코드를 고쳐야 하는 일이라 알림을 남긴다.
      // 하루에 한 통만 남게 dedupeKey 에 날짜를 넣는다. 하루는 한국 하루다 —
      // UTC 로 자르면 오전 9시를 사이에 둔 두 실패가 두 통이 된다.
      if (e instanceof SchemaChanged) {
        await notify({
          kind: 'EOL_SCHEMA',
          href: '/eol',
          dedupeKey: `EOL_SCHEMA:${product}:${kstToday()}`,
          title: `${product} 종료일 수집이 멈췄습니다`,
          body: why,
        })
      }
    }
  }

  log.info({ saved, failedCount: failed.length }, 'OS 종료일 수집')
  return { saved, failed }
}

async function collectOne(product: string): Promise<number> {
  const res = await fetch(`${BASE}/${encodeURIComponent(product)}/`, {
    headers: { accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)

  const payload: unknown = await res.json()
  // pickReleases 가 schema_version 을 먼저 확인한다 — 바뀌면 여기서 던진다.
  const rows = pickReleases(payload)
  const policyLink = pickPolicyLink(payload)
  if (rows.length === 0) throw new Error('저장할 릴리스가 없습니다')

  const r = await prisma.osEol.createMany({
    data: rows.map((x) => ({
      product,
      release: x.release,
      edition: x.edition,
      label: x.label,
      eolDate: x.eolDate ? new Date(`${x.eolDate}T00:00:00Z`) : null,
      policyLink,
    })),
    skipDuplicates: true,
  })
  // 미발표(null)로 저장한 릴리스에 날짜가 발표되면 **null 인 행만** 채운다 — 이미 저장된 날짜는 변경하지 않는다(리뷰 R-373)
  let filled = 0
  for (const x of rows) {
    if (!x.eolDate) continue
    const u = await prisma.osEol.updateMany({
      where: { product, release: x.release, edition: x.edition, eolDate: null },
      data: { eolDate: new Date(`${x.eolDate}T00:00:00Z`) },
    })
    filled += u.count
  }
  log.info({ product, received: rows.length, inserted: r.count, filled }, '종료일 저장')
  return r.count + filled
}

/**
 * OS 선택지(docs/flows/eol.md "OS 선택지", 13-450 · 리뷰 R-420) — 자산 등록 · 수정과 모델별 설치 가능한 최신 OS 가 함께 쓴다.
 * 종료일은 읽지 않는다. 표가 비었으면 빈 배열이고, 화면은 지금처럼 직접 입력한다
 */
export async function listOsChoices(): Promise<OsProductChoice[]> {
  const rows = await prisma.osEol.findMany({
    where: { product: { in: [...PRODUCTS] } },
    select: { product: true, release: true, edition: true },
  })
  return buildOsChoices(rows)
}

/**
 * 첫 수집(flows/eol "첫 수집") — 스케줄러가 시작할 때 표가 비어 있으면 한 번 수집한다. `run` 은 잠금을 잡는 작업 실행이다.
 * 표에 행이 있으면 아무것도 하지 않는다. 실패하면 다음 시작이나 다음 달 1일에 다시 수집한다
 */
export async function collectOsEolIfEmpty(run: () => Promise<void>): Promise<boolean> {
  if ((await prisma.osEol.count()) > 0) return false
  await run()
  return true
}

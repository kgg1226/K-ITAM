// 관리자 설정 › 회사 정보(screens.md, 02-data-model app_setting, 05-questions U6-3 (가), 단계 U-6).
// 회사명과 자산번호 양식만 다룬다 — 아이콘(로고)은 단계 U 밖이다.

import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canEditCompany, canReadCompany } from '@/core/domain/auth/policy'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { kstYear } from '@/core/domain/day'
import { DEFAULT_ASSET_NO_FORMAT, checkAssetNoFormat } from '@/core/domain/asset-no-format'
import { writeChangeLog } from '@/core/app/record/change-log'

/** 회사명 길이 상한. 로그인 화면 제목 아래 한 줄에 들어가야 한다. */
export const COMPANY_NAME_MAX = 60

export type CompanyDto = {
  companyName: string
  assetNoFormat: string
  /** 다음 자산에 붙을 일련번호. 양식을 바꿔도 처음부터 세지 않고 이어진다(U6-3). */
  nextSeq: number
  /** `{YYYY}` 를 채울 한국 달력 연도. 화면의 미리보기가 서버와 같은 연도를 쓰게 내려보낸다. */
  year: number
}

export async function getCompany(ctx: Ctx): Promise<CompanyDto> {
  if (!canReadCompany(ctx)) throw new Forbidden()
  const row = await prisma.appSetting.findUnique({
    where: { id: 1 },
    select: { companyName: true, assetNoFormat: true, assetNoSeq: true },
  })
  return {
    companyName: row?.companyName ?? '',
    assetNoFormat: row?.assetNoFormat || DEFAULT_ASSET_NO_FORMAT,
    // 발급은 카운터를 올린 값을 쓴다(core/app/asset/asset-no.ts) — 다음 번호는 지금 값 + 1 이다.
    nextSeq: (row?.assetNoSeq ?? 0) + 1,
    year: kstYear(),
  }
}

/**
 * 다음 번호 미리보기의 재료 — 양식 · 다음 일련번호 · 연도(분류 관리의 수정 칸, U-12e). **카운터를 올리지 않는다.**
 * 미리보기일 뿐이다 — 실제 번호는 등록하는 트랜잭션에서 정해지므로(core/app/asset/asset-no.ts) 그사이 다른 등록이 있으면 밀린다.
 * 권한은 부르는 쪽이 본다(분류 화면은 `classification` 조회) — 회사명은 싣지 않는다.
 */
export async function peekAssetNo(): Promise<{ format: string; nextSeq: number; year: number }> {
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { assetNoFormat: true, assetNoSeq: true } })
  // 발급은 카운터를 올린 값을 쓴다 — 다음 번호는 지금 값 + 1 이다(설정 줄이 없으면 첫 발급이 1).
  return { format: row?.assetNoFormat || DEFAULT_ASSET_NO_FORMAT, nextSeq: (row?.assetNoSeq ?? 0) + 1, year: kstYear() }
}

/**
 * 로그인 화면 제목 아래의 회사명(05-questions U6-3). **로그인 전에 읽는다** — 회사명 말고는 아무것도 싣지 않는다.
 * 설정 줄이 없거나 비어 있으면 빈 문자열이다(화면이 줄을 그리지 않는다). 회사명은 꾸밈이라 읽지 못해도 로그인 화면은
 * 그린다 — 실패는 로그에 종류만 남긴다(절대 규칙 9).
 */
export async function readCompanyName(): Promise<string> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { companyName: true } })
    return row?.companyName.trim() ?? ''
  } catch (e) {
    log.warn(errFields(e), '회사명을 읽지 못했다')
    return ''
  }
}

export type CompanyInput = { companyName: string; assetNoFormat: string }

/**
 * 회사명 · 자산번호 양식을 저장한다(`company` 수정). 양식은 `{seq:N}` 이 정확히 하나여야 한다 — 검사는 화면의 미리보기와 같은
 * 함수(`checkAssetNoFormat`)다. **일련번호 카운터는 건드리지 않는다**(U6-3 — 이어진다).
 * 저장과 이력이 한 트랜잭션이다(절대 규칙 6). 바뀐 칸마다 `SETTING_UPDATE` 한 줄, 바뀐 것이 없으면 아무것도 남기지 않는다.
 */
export async function updateCompany(ctx: Ctx, input: CompanyInput): Promise<{ changed: number }> {
  if (!canEditCompany(ctx)) throw new Forbidden()
  const companyName = input.companyName.trim()
  const assetNoFormat = input.assetNoFormat.trim()
  if (companyName.length === 0) throw new Invalid('회사명을 입력하십시오.')
  if (companyName.length > COMPANY_NAME_MAX) throw new Invalid(`회사명은 ${COMPANY_NAME_MAX}자까지입니다.`)
  const bad = checkAssetNoFormat(assetNoFormat)
  if (bad) throw new Invalid(bad)

  return prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.upsert({
      where: { id: 1 },
      create: {},
      update: {},
      select: { companyName: true, assetNoFormat: true },
    })
    const changes = [
      { field: 'companyName', label: '회사명', from: before.companyName, to: companyName },
      { field: 'assetNoFormat', label: '자산번호 양식', from: before.assetNoFormat, to: assetNoFormat },
    ].filter((c) => c.from !== c.to)
    if (changes.length === 0) return { changed: 0 }
    await tx.appSetting.update({ where: { id: 1 }, data: { companyName, assetNoFormat } })
    for (const c of changes) {
      await writeChangeLog(tx, ctx, {
        entity: 'app_setting',
        entityId: c.field,
        type: 'SETTING_UPDATE',
        label: c.label,
        action: 'UPDATE',
        before: { [c.field]: c.from },
        after: { [c.field]: c.to },
      })
    }
    return { changed: changes.length }
  })
}

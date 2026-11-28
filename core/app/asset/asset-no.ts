// 자산번호 발급. 양식과 일련번호는 app_setting 한 행에 있다.
// 번호를 비우고 저장하는 길을 두지 않는다 — 원장에서 자산번호가 없는 행은 추적할 수 없다.
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { Invalid } from '@/core/domain/errors'
import { kstYear } from '@/core/domain/day'
import { DEFAULT_ASSET_NO_FORMAT as DEFAULT_FORMAT, fillAssetNo } from '@/core/domain/asset-no-format'

/**
 * `{분류}-{YYYY}-{seq:4}` 를 채운다.
 * seq 는 app_setting 의 카운터를 같은 트랜잭션에서 올려 뽑는다.
 */
export async function issueAssetNo(
  tx: Prisma.TransactionClient,
  classCode: string | null,
): Promise<string> {
  // 읽고 나서 더해 쓰면 동시에 등록한 둘이 같은 번호를 받는다.
  // 증분 갱신을 한 문장으로 보내 그 반환값을 쓴다 — 갱신이 행 잠금을 걸어 직렬화된다.
  const setting = await tx.appSetting.upsert({
    where: { id: 1 },
    create: { id: 1, assetNoFormat: DEFAULT_FORMAT, assetNoSeq: 1 },
    update: { assetNoSeq: { increment: 1 } },
  })

  return render(setting.assetNoFormat || DEFAULT_FORMAT, classCode, setting.assetNoSeq)
}

/**
 * 다음 번호 미리보기의 재료 — 양식 · 다음 일련번호 · 연도(분류 관리의 수정 칸, U-12e). **카운터를 올리지 않는다.**
 * 미리보기일 뿐이다 — 실제 번호는 등록하는 트랜잭션에서 정해지므로 그사이 다른 등록이 있으면 하나씩 밀린다.
 * 다음 번호는 지금 값 + 1 이다(발급은 카운터를 올린 값을 쓴다. 설정 줄이 없으면 첫 발급이 1).
 */
export async function peekAssetNo(): Promise<{ format: string; nextSeq: number; year: number }> {
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { assetNoFormat: true, assetNoSeq: true } })
  return { format: row?.assetNoFormat || DEFAULT_FORMAT, nextSeq: (row?.assetNoSeq ?? 0) + 1, year: kstYear() }
}

export function render(format: string, classCode: string | null, seq: number): string {
  const out = fillAssetNo(format, classCode, seq, kstYear())

  if (/[{}]/.test(out)) {
    // 잠금 충돌이 아니라 잘못된 입력이다. 관리자 설정에서 양식을 고쳐야 한다.
    throw new Invalid(`자산번호 양식에 알 수 없는 자리가 있습니다: ${format}`)
  }
  return out
}

// 자산번호 발급. 양식과 일련번호는 app_setting 한 행에 있다.
// 번호를 비우고 저장하는 길을 두지 않는다 — 원장에서 자산번호가 없는 행은 추적할 수 없다.
import type { Prisma } from '@prisma/client'
import { Conflict } from '@/core/domain/errors'

const DEFAULT_FORMAT = '{분류}-{YYYY}-{seq:4}'

/**
 * `{분류}-{YYYY}-{seq:4}` 를 채운다.
 * seq 는 app_setting 의 카운터를 같은 트랜잭션에서 올려 뽑는다.
 */
export async function issueAssetNo(
  tx: Prisma.TransactionClient,
  classCode: string | null,
): Promise<string> {
  const setting = await tx.appSetting.upsert({
    where: { id: 1 },
    create: { id: 1, assetNoFormat: DEFAULT_FORMAT, assetNoSeq: 0 },
    update: {},
  })

  const next = setting.assetNoSeq + 1
  await tx.appSetting.update({ where: { id: 1 }, data: { assetNoSeq: next } })

  return render(setting.assetNoFormat || DEFAULT_FORMAT, classCode, next)
}

export function render(format: string, classCode: string | null, seq: number): string {
  const out = format
    .replace('{분류}', classCode ?? 'GEN')
    .replace('{YYYY}', String(new Date().getUTCFullYear()))
    .replace(/\{seq:(\d+)\}/, (_m, w: string) => String(seq).padStart(Number(w), '0'))

  if (/[{}]/.test(out)) {
    throw new Conflict(`자산번호 양식에 알 수 없는 자리가 있습니다: ${format}`)
  }
  return out
}

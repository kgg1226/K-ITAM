// 자산번호 발급. 양식과 일련번호는 app_setting 한 행에 있다.
// 번호를 비우고 저장하는 길을 두지 않는다 — 원장에서 자산번호가 없는 행은 추적할 수 없다.
import type { Prisma } from '@prisma/client'
import { Invalid } from '@/core/domain/errors'
import { kstYear } from '@/core/domain/day'

const DEFAULT_FORMAT = '{분류}-{YYYY}-{seq:4}'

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

export function render(format: string, classCode: string | null, seq: number): string {
  const out = format
    .replace('{분류}', classCode ?? 'GEN')
    .replace('{YYYY}', String(kstYear()))
    .replace(/\{seq:(\d+)\}/, (_m, w: string) => String(seq).padStart(Number(w), '0'))

  if (/[{}]/.test(out)) {
    // 잠금 충돌이 아니라 잘못된 입력이다. 관리자 설정에서 양식을 고쳐야 한다.
    throw new Invalid(`자산번호 양식에 알 수 없는 자리가 있습니다: ${format}`)
  }
  return out
}

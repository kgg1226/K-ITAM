// 같은 이름의 사람 가르기(03-decisions 13-99 · 13-135, 리뷰 R-54). 판정은 이 함수 하나다 — directory 의 reads 가 다시 열고(모듈 화면),
// core 의 변경 이력이 직접 부른다(core 는 모듈을 import 하지 않는다 — 절대 규칙 4). `person` 표는 directory 의 것이지만 core 의 창구가
// 이름 · 조직 · 직책만 읽는다(core/app/access/admin.ts 와 같은 자리).
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadDirectory } from '@/core/domain/auth/policy'
import { partText } from '@/core/infra/text-match'

/** 보조 글 "조직 · 직책" 의 재료 — 조직은 조직 화면 링크(`PersonSub`), 글자는 `personSubText` */
export type PersonSubParts = { orgId: string | null; orgName: string | null; title: string | null }

/**
 * 넘긴 사람들 가운데 **같은 이름의 사람이 둘 이상 있는 사람**에게만 보조 글의 재료를 돌려준다 — 같은 이름일 때만 붙이는 자리(screens
 * "사람 이름 옆 보조 글")가 쓴다. 화면은 사람 전체 목록을 받아 세지 않는다.
 *
 * - 같은 이름 = **앞뒤 공백을 뺀 이름이 같다.** 재직 상태와 상관없이(퇴사자도 센다).
 * - **보는 사람이 이름을 볼 수 있는 사람만 센다** — 임직원 원장을 볼 수 있으면(`canReadDirectory`) 원장 전체에서, 아니면 이 자리에
 *   보이는 사람끼리만. 파기한 사람(이름을 가린 사람, 03-flows 18)은 세지 않는다. 가려진 사람의 존재가 보조 글로 드러나지 않게.
 * - `shownIds` 는 부르는 자리가 **이름을 보이는** 사람만 넘긴다 — 이름이 가려진 자리에는 보조 글도 없다(절대 규칙 2).
 * - 조직 · 직책이 둘 다 없는 사람은 넣지 않는다(붙일 글이 없다).
 * - 직책은 애플리케이션 로그에 남기지 않는다 — 이 함수는 로그를 쓰지 않는다.
 */
export async function sameNameSubs(ctx: Ctx, shownIds: (string | null | undefined)[]): Promise<Map<string, PersonSubParts>> {
  // 임직원 원장을 볼 수 있으면 원장 전체에서 센다 — 보낸 사람이 없는 알림과 같은 셈(`sameNameSubsAll`)
  return subsOf(shownIds, canReadDirectory(ctx))
}

/**
 * 보는 사람이 없는 자리 — 매일 작업이 보내는 알림(03-flows 17 "본문의 사람 이름", 리뷰 R-57) — 의 같은 이름 판정. **원장 전체에서**
 * 센다(파기한 사람은 빼고). 그 밖의 규칙은 `sameNameSubs` 와 같다 — 이름을 적는 사람만 넘긴다. 화면에서는 쓰지 않는다 — 화면은 보는
 * 사람의 눈(`sameNameSubs`)으로 센다.
 */
export async function sameNameSubsAll(shownIds: (string | null | undefined)[]): Promise<Map<string, PersonSubParts>> {
  return subsOf(shownIds, true)
}

/** `wholeLedger` — 원장 전체에서 세는가(아니면 넘긴 사람끼리만) */
async function subsOf(shownIds: (string | null | undefined)[], wholeLedger: boolean): Promise<Map<string, PersonSubParts>> {
  const out = new Map<string, PersonSubParts>()
  const ids = [...new Set(shownIds.filter((x): x is string => Boolean(x)))]
  if (ids.length === 0) return out
  const shown = await prisma.person.findMany({
    where: { id: { in: ids }, disposals: { none: {} } },
    select: { id: true, name: true, title: true, orgId: true, org: { select: { name: true } } },
  })
  const key = (n: string) => n.trim()
  const names = [...new Set(shown.map((p) => key(p.name)).filter(Boolean))]
  if (names.length === 0) return out
  // 원장 전체에서 센다 — 이름은 앞뒤 공백 없이 들어가지만, 예전 줄을 위해 담는 쪽으로 찾아 메모리에서 다시 맞춘다
  const pool = wholeLedger
    ? await prisma.person.findMany({
      where: { disposals: { none: {} }, OR: names.map((n) => ({ name: partText(n, { caseSensitive: true }) })) },
      select: { id: true, name: true },
    })
    : shown
  const count = new Map<string, number>()
  for (const p of pool) {
    const k = key(p.name)
    if (names.includes(k)) count.set(k, (count.get(k) ?? 0) + 1)
  }
  for (const p of shown) {
    if ((count.get(key(p.name)) ?? 0) < 2) continue
    const title = p.title?.trim() || null
    const orgName = p.org?.name ?? null
    if (!orgName && !title) continue
    out.set(p.id, { orgId: p.orgId, orgName, title })
  }
  return out
}

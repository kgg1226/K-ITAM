// 최고 관리자 설정 › 정보 공개 범위(07-permissions "정보 공개 범위", screens.md "정보 공개 범위", 단계 U-4).
// 값은 `app_setting.visibility` 한 칸이다. 정보 목록은 모듈이 선언하고 core 가 모은다(`visibilityFieldsOf`).
//
// **바뀐 줄만 받는다** — 화면이 줄 전체를 보내면, 다른 최고 관리자가 그 사이 바꾼 줄을 열어 둔 화면의 옛 값으로
// 되돌리게 된다. 저장과 `permission_change(VISIBILITY)` 기록은 한 트랜잭션이다(절대 규칙 6). 사유는 비울 수 없다.

import { prisma } from '@/core/infra/db'
import type { Ctx, VisibilityValue } from '@/core/domain/auth/ctx'
import { canManagePermissions } from '@/core/domain/auth/policy'
import {
  UNMANAGED_GROUPS, parseVisibility, type FieldSpec, type VisibilityGroup,
} from '@/core/domain/auth/visibility'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { AREA_LABEL } from '@/core/locales/ko'
import { visibilityFieldsOf } from '@/core/slots'
import { REASON_MAX } from './admin'

function requireAdmin(ctx: Ctx) {
  // 최고 관리자 설정은 최고 관리자만 본다 — 그 밖에는 화면이 있다는 것도 드러내지 않는다(07-permissions).
  if (!canManagePermissions(ctx)) throw new NotFound()
}

/** 화면 한 줄. 이 화면은 최고 관리자만 보므로 저장값과 기본값을 함께 보낸다. */
export type VisibilityRowDto = {
  key: string
  label: string
  group: VisibilityGroup
  description: string | null
  /** 개인정보 — 공개로 바꾸면 저장 전에 한 번 더 확인한다 */
  pii: boolean
  /** 관리 책임자 칸이 있는 줄인가. 사람 · 대시보드 줄은 "—" 로 고정이다(05-questions X-7) */
  managed: boolean
  /** "관리 권한이 있는 사람" 칸의 항목 이름 — `reader` 가 null 이면 이 항목의 조회 이상이면 늘 보인다 */
  areaLabel: string
  /** "관리 권한이 있는 사람" 칸의 스위치 값. null 이면 "항상 보임" 이고, 값이 있으면 일반 사용자 · 관리 책임자 칸이 "—" 다(`readersOnly`) */
  reader: boolean | null
  general: boolean
  manager: boolean
  /** 모듈의 기본값 — 저장값이 없으면 이것을 쓴다 */
  defaults: VisibilityValue
}

const rowOf = (f: FieldSpec, stored: Record<string, VisibilityValue>): VisibilityRowDto => {
  const v = stored[f.key] ?? f.defaults
  return {
    key: f.key, label: f.label, group: f.group, description: f.description ?? null, pii: f.pii === true,
    managed: !f.readersOnly && !UNMANAGED_GROUPS.includes(f.group), areaLabel: AREA_LABEL[f.area],
    reader: f.readersOnly ? v.reader !== false : null,
    general: v.general, manager: v.manager, defaults: { ...f.defaults },
  }
}

export async function getVisibility(ctx: Ctx): Promise<VisibilityRowDto[]> {
  requireAdmin(ctx)
  const setting = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { visibility: true } })
  const stored = parseVisibility(setting?.visibility)
  return visibilityFieldsOf().map((f) => rowOf(f, stored))
}

export type VisibilityInput = {
  /** 바뀐 줄만. 열쇠는 모듈이 선언한 것이어야 한다 */
  changes: Record<string, VisibilityValue>
  reason: string
  /** 개인정보 줄을 공개로 바꾸는 저장이면 화면이 한 번 더 확인받고 참으로 보낸다 */
  confirmPii?: boolean
}

/**
 * 저장할 값 — 줄마다 있는 칸만 받는다. 관리 책임자 칸이 없는 줄의 관리 책임자 값, 조회 권한자에게만 보이는 줄(`readersOnly`)의 일반 사용자 ·
 * 관리 책임자 값, 그 밖의 줄의 `reader` 는 화면을 거치지 않은 요청이 보내도 저장하지 않는다.
 */
function nextOf(f: FieldSpec, was: VisibilityValue, want: VisibilityValue): VisibilityValue {
  if (f.readersOnly) return { ...was, reader: want.reader ?? was.reader }
  return { general: want.general, manager: UNMANAGED_GROUPS.includes(f.group) ? was.manager : want.manager }
}

/** 개인정보 줄을 공개 쪽으로 넓히는가 — 숨김에서 보임으로 바뀌는 칸이 하나라도 있으면. */
const opensPii = (f: FieldSpec, before: VisibilityValue, after: VisibilityValue) =>
  f.pii === true && ((after.general && !before.general) || (after.manager && !before.manager))

/**
 * 정보 공개 범위 저장. 바뀐 줄의 전 · 후를 `permission_change(VISIBILITY)` 한 행에 남긴다(02-data-model).
 * 관리 책임자 칸이 없는 줄(사람 · 대시보드)의 관리 책임자 값은 받지 않고 그대로 둔다(05-questions X-7).
 * 다음 요청부터 적용된다 — 값은 `requireCtx` 가 요청마다 읽는다.
 */
export async function saveVisibility(ctx: Ctx, input: VisibilityInput): Promise<{ changed: number }> {
  requireAdmin(ctx)
  const reason = input.reason?.trim() ?? ''
  if (!reason) throw new Invalid('변경 사유를 입력해야 합니다.')
  if (reason.length > REASON_MAX) throw new Invalid(`변경 사유는 ${REASON_MAX}자까지입니다.`)
  const declared = new Map(visibilityFieldsOf().map((f) => [f.key, f]))
  const unknown = Object.keys(input.changes).filter((k) => !declared.has(k))
  if (unknown.length > 0) throw new Invalid(`없는 정보입니다: ${unknown.join(', ')}`)

  return prisma.$transaction(async (tx) => {
    // 두 최고 관리자가 동시에 저장해도 한쪽의 "전" 이 다른 쪽의 "후" 를 놓치지 않게 행을 잡는다.
    await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {} })
    await tx.$queryRaw`SELECT 1 FROM app_setting WHERE id = 1 FOR UPDATE`
    const row = await tx.appSetting.findUniqueOrThrow({ where: { id: 1 }, select: { visibility: true } })
    const stored = parseVisibility(row.visibility)

    const before: Record<string, VisibilityValue> = {}
    const after: Record<string, VisibilityValue> = {}
    let pii = false
    for (const [key, want] of Object.entries(input.changes)) {
      const f = declared.get(key)!
      const saved = stored[key] ?? f.defaults
      // 기록의 "전" 에 보임이 적히게 기본값을 채운다
      const was: VisibilityValue = f.readersOnly ? { ...saved, reader: saved.reader !== false } : saved
      const next = nextOf(f, was, want)
      if (next.general === was.general && next.manager === was.manager && next.reader === was.reader) continue
      before[key] = was
      after[key] = next
      if (opensPii(f, was, next)) pii = true
    }
    const changed = Object.keys(after).length
    if (changed === 0) throw new Invalid('변경된 정보가 없습니다.')
    if (pii && input.confirmPii !== true) throw new Conflict('개인정보를 공개로 변경하는 저장입니다. 확인한 뒤 다시 저장하십시오.')

    await tx.appSetting.update({ where: { id: 1 }, data: { visibility: { ...stored, ...after } } })
    await tx.permissionChange.create({
      data: { kind: 'VISIBILITY', reason, changedBy: ctx.userId, before, after },
    })
    return { changed }
  })
}

// 비밀번호 최소 길이(02-data-model `app_setting.passwordMinLength`, 03-decisions 13-338, 리뷰 R-285).
// 값은 누구나 읽는다 — 비밀번호 변경 화면 · 서버의 변경 검사가 쓴다(개인정보 없음). 바꾸는 것은 접속 보안 수정 권한(`access_security`)만이고,
// 바꿀 때마다 변경 사유와 함께 `SETTING_UPDATE` 한 줄을 같은 트랜잭션에 남긴다. 기존 비밀번호는 다음 변경 때부터 새 값으로 검사한다(13-306 ① · 13-338 ②).

import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canSetPasswordLength } from '@/core/domain/auth/policy'
import { Invalid, NotFound } from '@/core/domain/errors'
import { PASSWORD_MIN_CEIL, PASSWORD_MIN_DEFAULT, PASSWORD_MIN_FLOOR, isPasswordMinAllowed } from '@/core/domain/access/password'
import { common } from '@/core/locales/ko'
import { writeChangeLog } from '@/core/app/record/change-log'

const W = common.passwordLength
const ENTITY_ID = 'passwordMinLength'
/** 변경 사유 최대 길이 — 다른 설정 변경 사유와 같다 */
const REASON_MAX = 200

/** 지금의 최소 길이 — **권한 판정 없이** 읽는 창구. 행이 없으면(설치 직후) 기본값 15 */
export async function passwordMinLength(): Promise<number> {
  const row = await prisma.appSetting.findUnique({ where: { id: 1 }, select: { passwordMinLength: true } })
  return row?.passwordMinLength ?? PASSWORD_MIN_DEFAULT
}

/**
 * 최소 길이를 바꾼다(03-flows 1 "비밀번호 길이"). 권한이 없으면 404, 범위 밖 · 사유 없음은 400. 같은 값이면 아무것도 남기지 않는다.
 */
export async function updatePasswordMinLength(ctx: Ctx, input: { length: unknown; reason: string }): Promise<{ changed: number }> {
  if (!canSetPasswordLength(ctx)) throw new NotFound()
  if (!isPasswordMinAllowed(input.length)) throw new Invalid(W.range(PASSWORD_MIN_FLOOR, PASSWORD_MIN_CEIL))
  const length = input.length
  const reason = input.reason.trim()
  if (!reason) throw new Invalid(W.reasonMissing)
  if (reason.length > REASON_MAX) throw new Invalid(W.reasonTooLong(REASON_MAX))
  return prisma.$transaction(async (tx) => {
    const before = await tx.appSetting.upsert({ where: { id: 1 }, create: {}, update: {}, select: { passwordMinLength: true } })
    if (before.passwordMinLength === length) return { changed: 0 }
    await tx.appSetting.update({ where: { id: 1 }, data: { passwordMinLength: length } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', label: W.label, action: 'UPDATE',
      before: { passwordMinLength: before.passwordMinLength }, after: { passwordMinLength: length, reason },
    })
    return { changed: 1 }
  })
}

// 관리자 설정 › 외부 연동 › 메신저 연결의 "발송 채널"(03-flows 17, screens core-settings, 03-decisions 13-389 · 리뷰 R-326).
//
// - **최고 관리자만.** 아니면 없는 것과 같다(404) — 저장된 토큰으로 비공개 채널 이름을 읽을 수 있어 `notify` 수정으로 열지 않는다.
// - 토큰과 채널은 함께 저장하고 함께 지운다. 저장할 때 서버가 권한 · 참여를 다시 확인하고, 채널 이름은 화면이 보낸 값이 아니라 Slack 의
//   답에서 읽는다.
// - 토큰은 AES-256-GCM 암호문만 둔다(core/infra/secret-box). 돌려주는 값 · 로그 · 변경 이력에 싣지 않는다.

import { prisma } from '@/core/infra/db'
import { demoOn } from '@/core/infra/demo'
import { log } from '@/core/infra/log'
import { canSeal, seal } from '@/core/infra/secret-box'
import type { Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { Conflict, Invalid, NotFound, requireConfirm } from '@/core/domain/errors'
import { messengerConfirmText as mc } from '@/core/locales/ko'
import { isSlackBotToken } from '@/core/domain/notify/messenger'
import { writeChangeLog } from '@/core/app/record/change-log'
import { messengerTarget } from './index'
import { SlackApiError, joinedChannels, openSlackToken, type SlackChannel, type SlackFetch } from './slack'

/** 변경 이력 대상 칸 이름 */
const ENTITY_ID = 'slackChannel'
const LABEL = 'Slack 발송 채널'

/** 실패 원인과 다음에 할 일. 그 밖의 오류는 Slack 오류 코드를 그대로 보인다(글자만 남긴 값 — ./slack) */
export function slackErrorText(e: SlackApiError, channelName?: string): string {
  const where = channelName ? `#${channelName} 채널` : '선택한 채널'
  switch (e.code) {
    case 'UNREACHABLE':
    case 'BAD_RESPONSE':
      return '서버에서 Slack 에 연결하지 못했습니다. 잠시 뒤 다시 시도하십시오.'
    case 'TOKEN_UNREADABLE':
      return '저장된 Slack 토큰을 읽을 수 없습니다. 토큰을 다시 입력하십시오.'
    case 'NOT_CONNECTED':
      return '저장된 발송 채널이 없습니다. 채널을 다시 선택하십시오.'
    case 'missing_scope':
      return `Slack 앱의 권한이 부족합니다. OAuth & Permissions 에서 ${e.needed ?? 'chat:write, channels:read'} 권한을 추가하고 앱을 다시 설치하십시오.`
    case 'not_in_channel':
    case 'channel_not_found':
      return `${where}에 Slack 앱이 참여하고 있지 않습니다. Slack 채널에서 /invite @앱이름 을 입력하십시오.`
    case 'is_archived':
      return `${where}은 보관된 채널입니다. 다른 채널을 선택하십시오.`
    case 'invalid_auth':
    case 'not_authed':
    case 'account_inactive':
    case 'token_revoked':
    case 'token_expired':
    case 'not_allowed_token_type':
      return 'Slack 토큰을 사용할 수 없습니다. Slack 앱의 OAuth & Permissions 에서 Bot User OAuth Token 을 다시 복사해 입력하십시오.'
    case 'ratelimited':
    case 'rate_limited':
      return 'Slack 요청 한도를 초과했습니다. 1분 뒤 다시 시도하십시오.'
    default:
      return `Slack 이 요청을 거절했습니다. (오류 코드 ${e.code})`
  }
}

/** Slack 호출의 실패를 화면에 보일 글로 바꾼다 */
async function asked<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (!(e instanceof SlackApiError)) throw e
    log.warn({ code: e.code }, 'Slack 채널 조회 실패')
    throw new Invalid(slackErrorText(e))
  }
}

async function guard(ctx: Ctx): Promise<void> {
  if (!isSuperadmin(ctx)) throw new NotFound()
  if (demoOn()) throw new Invalid('시연 환경에서는 변경할 수 없습니다.')
  if ((await messengerTarget()).kind !== 'SLACK') throw new Invalid('메신저가 Slack 일 때만 발송 채널을 선택할 수 있습니다.')
}

/** 새로 넣은 토큰이면 그 값, 아니면 저장된 토큰. `sealed` 는 저장된 것을 썼을 때의 암호문 — 저장할 때 그 사이 바뀌었는지 본다 */
async function tokenFor(raw: string | undefined): Promise<{ token: string; sealed: string | null }> {
  const given = raw?.trim() ?? ''
  if (given) {
    if (!canSeal()) throw new Invalid('서버에 암호화 키(DATA_ENCRYPTION_KEY)가 없어 Slack 토큰을 저장할 수 없습니다.')
    if (!isSlackBotToken(given)) throw new Invalid('xoxb- 로 시작하는 Bot User OAuth Token 만 입력할 수 있습니다.')
    return { token: given, sealed: null }
  }
  const row = await prisma.slackConnection.findUnique({ where: { id: 1 }, select: { sealed: true } })
  if (!row) throw new Invalid('Slack 토큰을 입력하십시오.')
  return { token: openSlackToken(row.sealed), sealed: row.sealed }
}

/** 앱이 참여한 채널 목록 — [채널 조회] · 채널 [변경]. 토큰은 저장하지 않는다 */
export async function listSlackChannels(ctx: Ctx, input: { token?: string }, f?: SlackFetch): Promise<{ channels: SlackChannel[] }> {
  await guard(ctx)
  return { channels: await asked(async () => joinedChannels((await tokenFor(input.token)).token, f)) }
}

/**
 * [저장] — 토큰을 새로 넣었으면 토큰과 채널을, 아니면 채널만. 화면에 넣은 웹훅 주소를 함께 지운다(발송 경로는 하나 — 13-389 ⑤).
 * 저장과 이력(`SETTING_UPDATE` — 채널 이름의 전후와 토큰을 바꿨는지만)이 한 트랜잭션이다(절대 규칙 6).
 */
export async function saveSlackChannel(ctx: Ctx, input: { token?: string; channelId: string }, f?: SlackFetch, now = new Date()): Promise<void> {
  await guard(ctx)
  const { picked, token, sealed } = await asked(async () => {
    const t = await tokenFor(input.token)
    return { ...t, picked: (await joinedChannels(t.token, f)).find((c) => c.id === input.channelId) }
  })
  if (!picked) throw new Invalid('선택한 채널에 Slack 앱이 참여하고 있지 않습니다. 채널을 다시 조회하십시오.')

  await prisma.$transaction(async (tx) => {
    if ((await messengerTarget(tx)).kind !== 'SLACK') throw new Conflict('그 사이 메신저가 변경되었습니다. 화면을 새로고침하십시오.')
    const before = await tx.slackConnection.findUnique({ where: { id: 1 }, select: { channelId: true, channelName: true } })
    const channel = { channelId: picked.id, channelName: picked.name, savedAt: now, savedBy: ctx.userId }
    if (sealed === null) {
      const secret = { sealed: seal(token), tokenTail: token.slice(-4) }
      await tx.slackConnection.upsert({ where: { id: 1 }, create: { id: 1, ...secret, ...channel }, update: { ...secret, ...channel } })
    } else {
      if (before?.channelId === picked.id && before.channelName === picked.name) return
      // 목록을 읽은 토큰이 그대로일 때만 — 다른 앱의 토큰으로 바뀌었으면 이 채널에 참여하지 않을 수 있다
      const r = await tx.slackConnection.updateMany({ where: { id: 1, sealed }, data: channel })
      if (r.count === 0) throw new Conflict('그 사이 Slack 토큰이 변경되었습니다. 채널을 다시 조회하십시오.')
    }
    const cleared = await tx.appSetting.updateMany({ where: { id: 1, messengerWebhookUrl: { not: null } }, data: { messengerWebhookUrl: null } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', action: before ? 'UPDATE' : 'CREATE',
      label: [
        before && before.channelName !== picked.name ? `${LABEL} #${before.channelName} → #${picked.name}` : `${LABEL} #${picked.name}`,
        ...(sealed === null && before ? ['Slack 토큰 변경'] : []),
        ...(cleared.count > 0 ? ['웹훅 주소 삭제'] : []),
      ].join(' · '),
      before: before ? { slackChannel: `#${before.channelName}` } : null,
      after: { slackChannel: `#${picked.name}` },
    })
  })
  log.info({ tokenChanged: sealed === null }, 'Slack 발송 채널 저장')
}

/** [지우기] — 토큰과 채널을 함께. 서버 설정 웹훅이 있으면 그 주소로, 없으면 웹훅 주소를 넣을 때까지 메신저로 가지 않는다 */
export async function deleteSlackChannel(ctx: Ctx, opts: { confirmed?: boolean } = {}): Promise<void> {
  if (!isSuperadmin(ctx)) throw new NotFound()
  if (demoOn()) throw new Invalid('시연 환경에서는 변경할 수 없습니다.')
  await prisma.$transaction(async (tx) => {
    const before = await tx.slackConnection.findUnique({ where: { id: 1 }, select: { channelName: true } })
    if (!before) throw new NotFound()
    // 토큰과 함께 삭제되고 발송 경로가 바뀐다 — 항상 확인(confirm-0101, 리뷰 R-389)
    const env = Boolean(process.env.MESSENGER_WEBHOOK_URL?.trim() || process.env.SLACK_WEBHOOK_URL?.trim())
    requireConfirm(opts.confirmed ?? false, [mc.tokenToo, env ? mc.envSend : mc.noSend])
    await tx.slackConnection.delete({ where: { id: 1 } })
    await writeChangeLog(tx, ctx, {
      entity: 'app_setting', entityId: ENTITY_ID, type: 'SETTING_UPDATE', action: 'DELETE',
      label: `${LABEL} #${before.channelName} 삭제`,
      before: { slackChannel: `#${before.channelName}` }, after: null,
    })
  })
  log.info({}, 'Slack 발송 채널 삭제')
}

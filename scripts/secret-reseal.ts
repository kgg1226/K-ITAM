/**
 * 암호화 키(DATA_ENCRYPTION_KEY)를 바꾼 뒤 DB 에 저장한 비밀(클라우드 접근 키 · 업무 도구 연결 정보 · Slack 봇 토큰)을 새 키로 다시 잠근다(05-operations "비밀값 교체",
 * 리뷰 R-288). 호스트의 ops/rotate-secret.sh data-key 가 요청을 받는 벌 컨테이너에서 부른다 — 사람이 부를 일은 없다.
 *
 *   npm run secret:reseal
 *
 * 앞 키(DATA_ENCRYPTION_KEY_PREVIOUS)로 열고 지금 키로 잠근다. 값은 찍지 않고 건수만. 실패하면 0 이 아닌 값으로 끝난다.
 */
import { prisma } from '@/core/infra/db'
import { resealCloudCredentials } from '@/core/app/cloud/credential'
import { resealSlackToken } from '@/core/app/notify/slack'
import { updateSeatConnectionSeals } from '@/modules/account/service'

async function main() {
  const cloud = await resealCloudCredentials()
  // 업무 도구 연결 정보(리뷰 R-293)
  const seat = await updateSeatConnectionSeals()
  // Slack 발송 채널의 봇 토큰(리뷰 R-326)
  const slack = await resealSlackToken()
  console.log(`다시 잠갔습니다 — ${cloud.resealed + seat.resealed + slack.resealed}건`)
}

main()
  .catch(() => { console.error('다시 잠그지 못했습니다 — 앞 키 · 지금 키를 확인하십시오'); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())

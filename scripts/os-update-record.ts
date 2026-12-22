/**
 * 운영 서버 OS 업데이트 적용 한 건을 남긴다(05-operations "서버 OS 업데이트", 03-decisions 13-312 · 리뷰 R-264).
 * 호스트의 ops/os-update.sh 가 적용 명령 끝에 요청을 받는 벌 컨테이너에서 부른다 — 사람이 부를 일은 없다.
 *
 *   npm run os:record -- --result OK --from <이전 판> --to <새 판>
 *   npm run os:record -- --result FAIL --from <이전 판> --to <적용하려던 판>
 *
 * 사람 정보 · 비밀값을 받지 않고 찍지 않는다. 애플리케이션 로그(pino)를 쓰지 않는다. 실패하면 0 이 아닌 값으로 끝난다.
 */
import { prisma } from '@/core/infra/db'
import { recordOsUpdate } from '@/core/app/record/os-update'
import { parseOsUpdateArgs } from '@/core/domain/os-update'

async function main() {
  const input = parseOsUpdateArgs(process.argv.slice(2))
  if ('error' in input) {
    console.error(`적용 기록을 남기지 않았습니다 — ${input.error}`)
    process.exitCode = 2
    return
  }
  await recordOsUpdate(input)
  console.log(`적용 기록을 남겼습니다 — ${input.from} → ${input.to} · ${input.result === 'OK' ? '성공' : '실패'}`)
}

main()
  .catch((e) => { console.error('적용 기록을 남기지 못했습니다', e instanceof Error ? e.message : ''); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())

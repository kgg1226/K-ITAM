/**
 * 운영 배포 한 건을 변경 이력에 남긴다(05-operations "배포 기록과 성공 알림", 03-decisions 13-304 · 리뷰 R-258).
 * deploy.sh 가 배포 끝에 요청을 받는 벌 컨테이너에서 부른다 — 사람이 부를 일은 없다.
 *
 *   npm run deploy:record -- --result OK --commit <커밋> [--pr <번호>]
 *   npm run deploy:record -- --result FAIL --commit <커밋> [--pr <번호>] --stage <ROLES|MIGRATE|HEALTH|NGINX> [--restored]
 *
 * 사람 정보 · 비밀값을 받지 않고 찍지 않는다. 애플리케이션 로그(pino)를 쓰지 않는다. 실패하면 0 이 아닌 값으로 끝난다 —
 * deploy.sh 는 그 실패로 배포 결과를 바꾸지 않는다(경보 글에 한 마디를 붙일 뿐).
 */
import { prisma } from '@/core/infra/db'
import { recordDeploy } from '@/core/app/record/deploy-record'
import { parseDeployArgs } from '@/core/domain/deploy-record'

async function main() {
  const input = parseDeployArgs(process.argv.slice(2))
  if ('error' in input) {
    console.error(`배포 기록을 남기지 않았습니다 — ${input.error}`)
    process.exitCode = 2
    return
  }
  await recordDeploy(input)
  console.log(`배포 기록을 남겼습니다 — ${input.result === 'OK' ? '성공' : '실패'} · ${input.commit.slice(0, 7)}`)
}

main()
  .catch((e) => { console.error('배포 기록을 남기지 못했습니다', e instanceof Error ? e.message : ''); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())

/**
 * 화면을 눌러보기 위한 예시 데이터를 로컬 DB 에 넣는다 — 몸통은 `scripts/demo-data.ts` 하나다.
 * 검증 환경(Vercel)에서는 배포의 시드가 `DEMO_DATA=1` 일 때 같은 함수를 부른다(05-operations "검증 환경 — 예시 데이터").
 */
import { prisma } from '@/core/infra/db'
import { seedDemoData } from './demo-data'

seedDemoData()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())

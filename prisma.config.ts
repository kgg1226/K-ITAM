// Prisma 7 은 schema 의 datasource 에서 url 을 읽지 않는다. 연결 문자열은 이 파일로 넘긴다.
// 스키마를 여러 파일로 쪼갠 것도 7 에서는 이 파일로 알려줘야 인식된다.
// 7 은 .env 를 자동으로 읽지 않으므로 직접 읽는다. 운영에서는 파일이 없고
// 환경변수로 주입되므로 없을 때는 조용히 넘어간다.
import process from 'node:process'
import { defineConfig, env } from 'prisma/config'

try {
  process.loadEnvFile('.env')
} catch {
  // .env 가 없으면 이미 주입된 환경변수를 쓴다
}

export default defineConfig({
  schema: 'prisma/schema',
  datasource: {
    url: env('DATABASE_URL'),
  },
  migrations: {
    // 스키마를 폴더로 둔 경우 7 은 마이그레이션도 그 폴더 밑에서 찾는다.
    // 적지 않으면 prisma/schema/migrations 를 보고 "마이그레이션 없음" 으로 넘어간다.
    path: 'prisma/migrations',
    seed: 'node --import tsx prisma/seed.ts',
  },
})

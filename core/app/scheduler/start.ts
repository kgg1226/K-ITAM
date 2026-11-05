// 스케줄러를 띄운다. app 컨테이너 안에서 돈다 — 컨테이너를 늘리지 않는다.
//
// **한 프로세스에서 한 번만 띄운다.** Next.js 는 개발 중 모듈을 다시 불러오므로
// 전역에 표시를 남겨 두 번 띄우지 않게 막는다.

import cron from 'node-cron'
import { allJobs } from '@/core/slots'
import { log } from '@/core/infra/log'
import { TIMEZONE, runJob } from './index'

const FLAG = Symbol.for('asset-ledger.scheduler')
type Global = typeof globalThis & { [FLAG]?: boolean }

export function startScheduler(): void {
  const g = globalThis as Global
  if (g[FLAG]) return
  g[FLAG] = true

  if (process.env.SCHEDULER !== 'on') {
    log.info({}, 'SCHEDULER 가 on 이 아니라 스케줄러를 띄우지 않는다')
    return
  }

  for (const job of allJobs()) {
    cron.schedule(job.cron, () => void runJob(job), { timezone: TIMEZONE })
  }
  log.info({ jobs: allJobs().map((j) => j.name) }, '스케줄러 시작')
}

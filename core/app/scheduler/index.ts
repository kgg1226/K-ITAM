// 스케줄러. app 컨테이너 안에서 `node-cron` 으로 돈다 — 컨테이너를 늘리지 않는다
// (05-operations). 작업마다 잠금을 잡고 시작한다.

import { errFields, log } from '@/core/infra/log'
import type { Job } from '@/core/slots'
import { LOCK_LIMIT_MS, withJobLock } from './lock'
import { isFeatureOn } from '@/core/domain/features'
import { featuresNow } from '@/core/app/settings/features'

export const TIMEZONE = 'Asia/Seoul'

/**
 * 한 번 돈다. 잠금을 못 잡으면 건너뛴다.
 * **던지지 않는다** — 한 작업이 깨져도 스케줄러 자체는 살아 있어야 한다.
 */
export async function runJob(job: Job): Promise<void> {
  const started = Date.now()
  try {
    // 꺼진 기능의 작업은 돌지 않는다(03-flows 37). 돌 때마다 읽는다 — 켜고 끄기가 재시작 없이 걸린다.
    // 보관 기간 정리 작업은 예외 — 기능과 관계없이 돈다(03-decisions 13-345)
    if (job.feature && !job.purge && !isFeatureOn(await featuresNow(), job.feature)) {
      log.debug({ job: job.name, feature: job.feature }, '기능이 꺼져 있어 건너뜀')
      return
    }
    const r = await withJobLock(job.name, job.run)
    if (!r.ran) {
      log.debug({ job: job.name }, '다른 인스턴스가 돌고 있어 건너뜀')
      return
    }
    if (r.overran) {
      // 일은 끝났다. 실패로 남기면 끝난 작업을 다시 돌리게 된다(step-9 Q7).
      log.warn(
        { job: job.name, ms: Date.now() - started, limitMs: LOCK_LIMIT_MS, result: r.value },
        '작업이 잠금 상한을 넘김 — 일은 끝났으나 그동안 잠금이 풀려 있었다',
      )
      return
    }
    log.info({ job: job.name, ms: Date.now() - started, result: r.value }, '작업 완료')
  } catch (e) {
    // 오류 본문은 남기지 않는다 — 고유키 충돌이면 충돌한 행의 값이 들어 있다(규칙 9).
    log.error({ job: job.name, ms: Date.now() - started, ...errFields(e) }, '작업 실패')
  }
}

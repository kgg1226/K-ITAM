// 직무의 기본 라이선스 수 — 직무 삭제 확인(confirm-0101 "새로 표시하는 곳", 03-decisions 13-431 · 리뷰 R-389).
// 기본 라이선스(`job_default_plan`)는 account(층 1)의 표이고 직무는 directory(층 0)라 directory 가 직접 읽지 않는다(절대 규칙 3,
// confirm-0101 "영향의 집계") — 공통 유스케이스(core/app)를 거친다. 직무를 지우면 DB 가 이 줄들을 함께 지운다(onDelete: Cascade).
import type { Prisma } from '@prisma/client'

/** 이 직무에 지정한 기본 라이선스 수 */
export async function countJobDefaultPlans(db: Prisma.TransactionClient, jobRoleId: string): Promise<number> {
  return db.jobDefaultPlan.count({ where: { jobRoleId } })
}

import { accountRepo } from '@/core/infra/prisma/account-repo'

/**
 * 비밀번호를 바꾼 직후 강제 변경 표시를 내린다.
 * api 는 Prisma 를 직접 부르지 않으므로 이 함수를 거친다.
 */
export async function markPasswordChanged(userId: string) {
  await accountRepo.clearMustChangePassword(userId)
}

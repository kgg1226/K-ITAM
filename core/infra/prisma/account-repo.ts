import type { AccountRepo } from '@/core/domain/account/repo'
import { prisma } from '@/core/infra/db'

export const accountRepo: AccountRepo = {
  async clearMustChangePassword(userId) {
    await prisma.user.update({
      where: { id: userId },
      data: { mustChangePassword: false },
    })
  },
}

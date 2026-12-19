// 로그인 성공 뒤 비밀번호 해시를 목표 매개변수로 다시 저장한다(03-decisions 13-271, review R-221).
// lib/auth.ts 의 after 훅이 부른다 — 비밀번호 원문은 Better Auth 가 방금 맞춰 본 그 값이다. Better Auth 를 모르게 두고 값만 받는다.
//
// 같은 비밀번호를 새 형식 · 새 값으로 바꿔 적을 뿐이라 변경 이력 · 비밀번호 변경 시각을 남기지 않는다(사람이 한 일이 아니다).
// 그사이 비밀번호가 바뀌었으면(관리자 복구 · 변경) 그 값을 덮지 않는다 — 읽은 해시와 같을 때만 쓴다.
import { prisma } from '@/core/infra/db'
import { hashPassword, needsRehash } from '@/lib/password'

/** 다시 저장했으면 true. 이미 목표 값이거나 비밀번호 계정이 없으면 false */
export async function rehashOnSignIn(userId: string, password: string): Promise<boolean> {
  const acc = await prisma.account.findFirst({
    where: { userId, providerId: 'credential' },
    select: { id: true, password: true },
  })
  if (!acc?.password || !needsRehash(acc.password)) return false
  const next = await hashPassword(password)
  const { count } = await prisma.account.updateMany({ where: { id: acc.id, password: acc.password }, data: { password: next } })
  return count === 1
}

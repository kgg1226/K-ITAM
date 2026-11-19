// 로그인 계정(`user`, Better Auth)을 모듈에 보여 주는 창구. `user` 는 core 소유라 모듈이 prisma 로
// 직접 읽지 않는다(리뷰 01 R-12, 2026-11-09 결정 — 공용으로 열지 않는다). 계정 표에는 이메일·역할이
// 있으므로 **필요한 칸만** 돌려준다.
import { prisma } from '@/core/infra/db'

const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => Boolean(x)))]

/** 이름만. 5년 보관하는 증적 파일처럼 이메일이 나가면 안 되는 자리가 쓴다(03-flows 15). */
export async function listAccountNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, name: true } })
  return new Map(rows.map((u) => [u.id, u.name]))
}

/** 화면에 적을 수행자 표시 — 이름, 이름이 비었으면 이메일. 관리자 화면(분실 처리·접속 통제)이 쓴다. */
export async function listAccountLabels(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, name: true, email: true } })
  return new Map(rows.map((u) => [u.id, u.name || u.email]))
}

/** 이메일. 로그인 이력(시스템 운영자 화면)이 로그인한 계정을 적을 때 쓴다(07-permissions). */
export async function listAccountEmails(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = unique(ids)
  if (want.length === 0) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: want } }, select: { id: true, email: true } })
  return new Map(rows.map((u) => [u.id, u.email]))
}

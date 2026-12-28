// Better Auth 와 시드 스크립트 · 계정 복구가 같은 함수를 쓴다.
// 기본값도 scrypt 지만, 직접 쥐고 있어야 시드에서 같은 방식으로 넣을 수 있다.
//
// 저장 형식(03-decisions 13-271, review R-221) — `scrypt$N$r$p$솔트hex$키hex`. 매개변수를 해시에 적어 두어, 목표 값을 올려도
// 예전 해시는 적힌 값으로 검증하고 로그인 성공 때 새 값으로 다시 저장한다(`needsRehash`). 예전 형식 `솔트hex:키hex` 는
// 매개변수가 없던 때의 해시이며 N=16384 · r=8 · p=1 로 검증한다. 형식을 알 수 없으면 거절한다.
import { randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

type Params = { N: number; r: number; p: number }

const scrypt = promisify(_scrypt) as (
  password: string, salt: Buffer, keylen: number, options: Params & { maxmem: number },
) => Promise<Buffer>

/**
 * 새 해시의 목표 매개변수(05-operations "환경과 비밀"). **N 은 지금 값(2^14)이다** — OWASP 최소(2^17)로 올리는 것은
 * step-9-ec2 6-7 메모리 실측 뒤 이 상수만 바꾼다(13-271). 바꾸면 로그인한 사람부터 새 값으로 다시 저장된다.
 */
export const HASH_TARGET: Readonly<Params> = { N: 16384, r: 8, p: 1 }
/** 매개변수가 해시에 적히기 전(R-221 전)의 해시를 만든 값 — Node 기본값과 같다. */
const LEGACY: Readonly<Params> = { N: 16384, r: 8, p: 1 }
/**
 * 한 번에 도는 해시 계산(만들기 · 검증)의 수. 로그인 제한이 IP 기준이라 서로 다른 IP 의 동시 로그인이 메모리(128·N·r 바이트)를
 * 겹쳐 쓴다 — 겹침을 IP 수가 아니라 이 값으로 묶는다. 넘은 요청은 기다린다(실패로 돌리지 않는다).
 */
export const MAX_CONCURRENT_HASH = 2

const SALT_BYTES = 16
const KEY_BYTES = 64
// 저장값이 망가졌거나 손댄 값일 때 터무니없는 계산을 하지 않는다. 목표를 올려도 이 안이어야 한다(N=2^20 · r=32 는 4GiB)
const LIMIT = { N: 1 << 20, r: 32, p: 16 } as const

/** scrypt 가 쓰는 메모리(128·N·r)에 여유를 더한 상한. Node 기본 maxmem(32MiB)은 N=2^17 · r=8(128MiB)을 거절한다 */
const maxmemOf = ({ N, r, p }: Params) => 128 * N * r + 128 * r * p + 1024 * 1024

// ── 동시 계산 상한 — 차례 대기열 ──
let running = 0
const waiting: (() => void)[] = []
async function limited<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT_HASH) await new Promise<void>((go) => waiting.push(go))
  else running++
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next() // 자리를 넘긴다 — running 은 그대로
    else running--
  }
}

/** 테스트용 — 지금 도는 계산 수. */
export const hashingNow = () => running

function derive(password: string, salt: Buffer, params: Params): Promise<Buffer> {
  return limited(() => scrypt(password, salt, KEY_BYTES, { ...params, maxmem: maxmemOf(params) }))
}

type Parsed = { params: Params; salt: Buffer; key: Buffer; legacy: boolean }

const isPow2 = (n: number) => n > 1 && (n & (n - 1)) === 0

/** 저장된 해시를 읽는다. 알 수 없는 꼴 · 범위를 넘는 매개변수면 null */
function parse(hash: string): Parsed | null {
  const now = /^scrypt\$(\d{1,8})\$(\d{1,3})\$(\d{1,3})\$([0-9a-f]+)\$([0-9a-f]+)$/.exec(hash)
  if (now) {
    const params = { N: Number(now[1]), r: Number(now[2]), p: Number(now[3]) }
    if (!isPow2(params.N) || params.N > LIMIT.N || params.r < 1 || params.r > LIMIT.r || params.p < 1 || params.p > LIMIT.p) return null
    return checked({ params, salt: Buffer.from(now[4]!, 'hex'), key: Buffer.from(now[5]!, 'hex'), legacy: false })
  }
  const old = /^([0-9a-f]+):([0-9a-f]+)$/.exec(hash)
  if (old) return checked({ params: LEGACY, salt: Buffer.from(old[1]!, 'hex'), key: Buffer.from(old[2]!, 'hex'), legacy: true })
  return null
}
const checked = (p: Parsed) => (p.salt.length === SALT_BYTES && p.key.length === KEY_BYTES ? p : null)

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES)
  const { N, r, p } = HASH_TARGET
  const key = await derive(password, salt, HASH_TARGET)
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${key.toString('hex')}`
}

export async function verifyPassword(
  { hash, password }: { hash: string; password: string },
): Promise<boolean> {
  const stored = parse(hash)
  if (!stored) return false
  const key = await derive(password, stored.salt, stored.params)
  return timingSafeEqual(key, stored.key)
}

/** 로그인 성공 뒤 다시 저장해야 하는가 — 예전 형식이거나 목표 매개변수와 다르다. 읽을 수 없는 해시도 다시 저장한다(검증을 통과했다면). */
export function needsRehash(hash: string): boolean {
  const stored = parse(hash)
  if (!stored || stored.legacy) return true
  const { N, r, p } = stored.params
  return N !== HASH_TARGET.N || r !== HASH_TARGET.r || p !== HASH_TARGET.p
}

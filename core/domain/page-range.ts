/**
 * **쪽 구분 셈 하나**(03-decisions ⑩ S-5, step-U U-12c) — 목록 화면이 같은 셈을 쓴다. 화면 조각은 `core/ui/pager.tsx`.
 *
 * - 쪽은 1 부터다. 0 · 음수 · 숫자가 아닌 값은 1쪽, 마지막 쪽을 넘으면 마지막 쪽으로 붙인다(주소를 손으로 고쳐도 빈 쪽이 나오지 않게).
 * - 0건이어도 1쪽이 있다 — "0건" 을 보이는 쪽이다.
 */
export type PageRange = {
  /** 고친 쪽 번호 */
  page: number
  /** 쪽 수(0건이면 1) */
  pages: number
  /** 이 쪽 첫 줄의 순번(1부터). 0건이면 0 */
  from: number
  /** 이 쪽 끝 줄의 순번. 0건이면 0 */
  to: number
  /** 건너뛸 줄 수 — 조회의 `skip` */
  skip: number
}

/** 목록 화면이 함께 쓰는 한 쪽 건수(03-decisions 13-13) — 자산 목록 · 폐기 목록 · 임직원 목록(13-329 · 리뷰 R-280)이 같은 값을 고른다 */
export const LIST_PAGE_SIZES = [10, 25, 50, 100, 250, 500] as const
/** 목록 한 쪽의 기본 건수(13-13) */
export const LIST_PAGE_SIZE = 50

export function pageRange(total: number, size: number, page: number): PageRange {
  const pages = Math.max(1, Math.ceil(Math.max(0, total) / size))
  const asked = Number.isFinite(page) ? Math.trunc(page) : 1
  const p = Math.min(Math.max(1, asked), pages)
  const skip = (p - 1) * size
  return { page: p, pages, skip, from: total > 0 ? skip + 1 : 0, to: Math.min(total, skip + size) }
}

/** 주소의 `page` 글자를 쪽 번호로 — 비었거나 숫자가 아니면 1 */
export function pageParam(v: string | undefined): number {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : 1
}

/**
 * 주소의 `size` 글자를 한 쪽 건수로 — 고를 수 있는 값(`sizes`) 가운데 하나가 아니면 기본값(03-decisions 13-13).
 * 목록에 없는 값을 그대로 받으면 `size=100000` 으로 한 번에 전부를 읽게 된다 — service 도 같은 목록으로 다시 거른다.
 */
export function sizeParam(v: string | number | undefined, sizes: readonly number[], fallback: number): number {
  const n = Number(v)
  return sizes.includes(n) ? n : fallback
}

/**
 * 쪽 이동 줄에 보일 번호. 처음 · 끝 · 지금 쪽 앞뒤 둘은 늘 보이고, 그 사이가 비면 `null`(…)로 한 칸에 접는다.
 * 일곱 쪽 이하이면 모두 보인다.
 */
export function pageNumbers(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const keep = new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2].filter((n) => n >= 1 && n <= pages))
  const sorted = [...keep].sort((a, b) => a - b)
  const out: (number | null)[] = []
  for (const n of sorted) {
    const last = out[out.length - 1]
    if (typeof last === 'number' && n - last > 1) out.push(n - last === 2 ? last + 1 : null)
    out.push(n)
  }
  return out
}

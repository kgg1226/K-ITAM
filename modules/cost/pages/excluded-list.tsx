import Link from 'next/link'

/**
 * 하드웨어 상세의 "셈에서 빠짐 n대" 펼침(screens "재무 상세" 하드웨어 줄, 03-decisions 13-199 ②). 누르면 **표 아래 그 자리에서** 자산 이름 · 빠진 것
 * 줄을 펼치고, 줄의 이름을 누르면 자산 상세로 간다. 브라우저 기본 펼침(`<details>` · `<summary>`)을 쓴다 — 펼침 상태(`aria-expanded`)를 보조 기술에
 * 스스로 알리고, 접힌 줄도 "페이지에서 찾기" 에 걸린다(Modern Web Guidance `search-hidden-content`). 줄은 서버가 숫자와 같은 함수로 만든 것 그대로다(줄 수 = n).
 */
export function ExcludedList({ button, why, rows }: {
  button: string
  why: string
  rows: { id: string; name: string; missing: string; href: string }[]
}) {
  return (
    <details className="fin-page__excluded">
      <summary className="fin-page__note">
        <span className="fin-page__excluded-btn">{button}</span> — {why}
      </summary>
      <ul className="fin-page__excluded-list">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={r.href}>{r.name}</Link>
            <span className="fin-page__muted">{r.missing}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

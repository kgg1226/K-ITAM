/**
 * CSV 가져오기의 형식 태그 줄과 대조 칸(screens/integrity "대조 칸과 형식 태그", 03-decisions 13-387 ② · 리뷰 R-323).
 * 종류마다 안내 문장 대신 값만 넘긴다 — 값 표는 각 모듈 locales 에 두고, 이 조각은 자리 · 순서 · 꾸밈만 정한다.
 * 이 파일은 훅이 없어 서버 화면(자산)과 클라이언트 틀(core/ui/import-flow) 양쪽에서 그린다. 상자 닫기만 클라이언트 조각(`import-guide-dismiss`)이다.
 */

import { ImportTagsDismiss } from './import-guide-dismiss'

/** 형식 태그 — `items` 가 있으면 "이름 n" 숫자 태그이고, 눌러 펼치면 목록이 보인다. `note` 는 목록 끝의 보조 한 줄(개수에 넣지 않는다) */
export type ImportTag = string | { label: string; items: readonly string[]; note?: string }

/** 대조 칸 한 칸 — "조건 → 결과". 결과 이름은 미리보기 건수 줄과 같은 말. `tone` 은 결과 글의 색(오류 붉은색 · 충돌 주황 · 제외 회색) */
export type ImportRule = {
  key: string
  when: string
  mark: 'match' | 'none' | 'bad'
  then: string
  tone?: 'error' | 'warn' | 'muted'
}

export type ImportGuideSpec = { tags: readonly ImportTag[]; rules: readonly ImportRule[] }

const MARK: Record<ImportRule['mark'], string> = { match: '✓', none: '—', bad: '✕' }

/**
 * 형식 태그 줄. 숫자 태그는 `<details>` 라 키보드(Tab · Enter · Space)와 스크린 리더로 목록을 연다 — `title` 에만 두지 않는다(04-ui 접근성).
 * 한 줄 안의 숫자 태그는 같은 `name` 이라 하나를 열면 다른 것은 닫힌다. Esc · 상자 밖 클릭으로 닫는 것은 `ImportTagsDismiss`(리뷰 R-399).
 */
export function ImportTags({ id, tags }: { id: string; tags: readonly ImportTag[] }) {
  return (
    <ul id={id} className="import-guide__tags">
      {tags.map((tag) => typeof tag === 'string' ? <li key={tag}>{tag}</li> : (
        <li key={tag.label}>
          <details className="import-guide__more" name={`${id}-more`}>
            <summary>{tag.label} <span className="num">{tag.items.length}</span></summary>
            <ul>
              {tag.items.map((x) => <li key={x}>{x}</li>)}
              {tag.note && <li className="import-guide__note">{tag.note}</li>}
            </ul>
          </details>
        </li>
      ))}
      {tags.some((tag) => typeof tag !== 'string') && <ImportTagsDismiss listId={id} />}
    </ul>
  )
}

/** 대조 칸 — 두세 칸. 기호(✓ · — · ✕)와 화살표는 꾸밈이라 읽지 않는다 */
export function ImportRules({ rules }: { rules: readonly ImportRule[] }) {
  return (
    <ul className="import-guide__rules">
      {rules.map((r) => (
        <li key={`${r.key}-${r.when}`} className={r.tone ? `import-guide__rule is-${r.tone}` : 'import-guide__rule'}>
          <span className="import-guide__key">{r.key}</span>
          <span className="import-guide__when"><span aria-hidden="true">{MARK[r.mark]} </span>{r.when}</span>
          <b className="import-guide__then"><span aria-hidden="true">→ </span>{r.then}</b>
        </li>
      ))}
    </ul>
  )
}

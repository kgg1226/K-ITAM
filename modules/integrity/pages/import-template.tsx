import Link from 'next/link'
import type { ImportTemplateDto } from '../dto'
import { attrDefsHref } from '@/core/ui/links'
import { ko } from '../locales/ko'

/**
 * 예시 CSV 파일 칸(03-flows 14 "예시 파일", screens "CSV 가져오기"). 고른 분류는 주소(`?class=`)에 고른 순서대로 담는다 —
 * 칩을 누르면 그 분류를 더하거나 빼고, 새로 고쳐도 남는다. 받기는 같은 주소를 `/api/import/template` 로 넘긴다.
 */
export function ImportTemplate({ t, locale, classAddHref = null }: {
  t: ImportTemplateDto; locale: string
  /** 등록된 최하위 분류가 없을 때의 "분류 추가" 링크(13-396 ③ · 리뷰 R-344) — 분류 수정 권한이 있을 때만 온다 */
  classAddHref?: string | null
}) {
  const picked = t.selected.map((c) => c.id)
  const qs = (ids: string[]) => ids.map((id) => `class=${encodeURIComponent(id)}`).join('&')
  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]
    return `/${locale}/import${next.length > 0 ? `?${qs(next)}` : ''}`
  }

  return (
    <section className="card import__template" aria-label={ko.templateTitle}>
      <div className="import__template-head">
        <h2>{ko.templateTitle}</h2>
        <Link href={attrDefsHref(locale)}>{ko.templateManage}</Link>
      </div>

      <div className="import__grid">
        <span className="form-help">{ko.templateClasses}</span>
        {t.choices.length === 0 ? (
          <p className="form-help">
            {ko.templateNoClass}
            {classAddHref && <> <Link className="import__class-add" href={classAddHref}>{ko.templateClassAdd}</Link></>}
          </p>
        ) : (
          <div className="import__chips">
            {t.choices.map((c) => (
              <Link
                key={c.id}
                href={toggle(c.id)}
                scroll={false}
                className={picked.includes(c.id) ? 'import__chip on' : 'import__chip'}
                title={c.code}
              >
                {c.path}
                {picked.includes(c.id) && <span className="sr-only"> ({ko.templateChipOn})</span>}
              </Link>
            ))}
          </div>
        )}
        <span className="form-help">{ko.templateCommon(t.common.length)}</span>
        <div className="import__colchips">{t.common.map((c) => <span key={c}>{c}</span>)}</div>
      </div>

      {t.selected.length === 0 ? <p className="form-help">{ko.templatePick}</p> : (
        <>
          <div className="import__attrs">
            <div className="import__attrs-head">
              <b>{ko.templateAttrs(t.attrs.length)}</b> <span className="form-help">{ko.templateAttrsHelp}</span>
            </div>
            {t.attrs.length === 0 ? <p className="form-help import__attrs-empty">{ko.templateAttrsEmpty}</p> : (
              <div className="table-scroll">
                <table className="import__table">
                  <thead>
                    <tr>
                      <th>{ko.templateColColumn}</th><th>{ko.templateColAttr}</th><th>{ko.templateColFormat}</th>
                      <th>{ko.templateColRequired}</th><th>{ko.templateColSource}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.attrs.map((a) => (
                      <tr key={a.column}>
                        <td className="mono import__attr-col">{a.column}</td>
                        <td>{a.label}</td>
                        <td className="form-help">{a.format}</td>
                        <td>{a.required ? <span className="import__req">{ko.templateRequired}</span> : <span className="form-help">{ko.templateOptional}</span>}</td>
                        <td className="form-help">{a.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <p className="form-help">{ko.templatePreview}</p>
            <pre className="import__csvbox">{t.header.join(',')}{'\n'}{t.example.join(',')}</pre>
          </div>

          <div className="import__download">
            <a className="btn btn--primary" href={`/api/import/template?${qs(picked)}`} download>{ko.templateDownload}</a>
            <span className="form-help mono">{t.filename}</span>
          </div>
        </>
      )}
    </section>
  )
}

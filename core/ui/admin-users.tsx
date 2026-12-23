'use client'

import { useMemo, useState } from 'react'
import { UserDeviceMenu } from './device-admin'
import { useRouter } from 'next/navigation'
import { AREAS, MAX_LEVEL, NO_PERMS, type Area, type Level, type Perms } from '@/core/domain/auth/ctx'
import type { GrantCandidateDto, UserPermDto } from '@/core/app/access/admin'
import type { ManagedItem } from '@/core/slots'
import { AREA_HELP, AREA_LABEL, AREA_SECTIONS, adminText as t } from '@/core/locales/ko'
import { LevelSeg } from './level-seg'
import { personSubText } from '@/core/domain/person-sub'

async function send(url: string, method: string, body: unknown): Promise<{ ok: true; json: unknown } | { ok: false; message: string }> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { message?: string } | null
    return { ok: false, message: j?.message ?? t.failed }
  }
  return { ok: true, json: res.status === 204 ? null : await res.json().catch(() => null) }
}

/** 임시 비밀번호 — 한 번만 보인다(07-permissions "계정은 어디서 생기나"). */
function TempPassword({ value, onClose }: { value: string | null; onClose: () => void }) {
  return (
    <div className="band band--info admin__temp" role="status">
      <div>
        <b>{t.tempTitle}</b>
        {value ? (
          <>
            <p className="admin__temp-value"><code>{value}</code></p>
            <p>{t.tempHelp}</p>
          </>
        ) : (
          <p>{t.tempNone}</p>
        )}
      </div>
      <button type="button" className="btn" onClick={onClose}>{t.close}</button>
    </div>
  )
}

/** 권한 부여 — 임직원을 고르면 로그인 계정을 찾거나 만든다(03-flows 22). */
export function GrantAccount({ locale, candidates, companyLogin = false }: {
  locale: string
  candidates: GrantCandidateDto[]
  /** 회사 계정이 켜진 설치처 — 비밀번호 없이 계정만 만들고 바로 권한 편집으로 간다(13-282 ③) */
  companyLogin?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [personId, setPersonId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<{ userId: string; tempPassword: string | null } | null>(null)

  async function grant(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const r = await send('/api/admin/accounts', 'POST', { personId })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    const made = r.json as { userId: string; tempPassword: string | null; companyLogin?: boolean }
    // 회사 계정 — 전달할 비밀번호가 없다. 권한 그룹을 미리 배정하도록 그 사람의 편집으로 바로 간다
    if (made.companyLogin) {
      setOpen(false)
      setPersonId('')
      router.push(`/${locale}/admin/users?user=${encodeURIComponent(made.userId)}`)
      return
    }
    setMade(made)
  }

  function done() {
    const id = made?.userId
    setMade(null)
    setOpen(false)
    setPersonId('')
    if (id) router.push(`/${locale}/admin/users?user=${encodeURIComponent(id)}`)
  }

  return (
    <>
      <button type="button" className="btn btn--sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{t.grant}</button>
      {open && (
        <div className="admin__grant card">
          {made ? (
            <TempPassword value={made.tempPassword} onClose={done} />
          ) : (
            <form onSubmit={grant}>
              <h2>{t.grantTitle}</h2>
              <p className="form-help">{companyLogin ? t.grantHelpCompany : t.grantHelp}</p>
              <label className="admin__field">
                <span>{t.grantPick}</span>
                <select value={personId} onChange={(e) => setPersonId(e.target.value)} required>
                  <option value="">{t.grantPickNone}</option>
                  {candidates.map((c) => (
                    <option key={c.personId} value={c.personId}>
                      {c.name} · {c.email}{c.org ? ` · ${c.org}` : ''}{c.hasAccount ? ` (${t.grantHasAccount})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {error && <p className="field-error" role="alert">{error}</p>}
              <div className="admin__actions">
                <button type="button" className="btn" onClick={() => setOpen(false)}>{t.cancel}</button>
                <button type="submit" className="btn btn--primary" disabled={busy || !personId}>{t.grantDo}</button>
              </div>
            </form>
          )}
        </div>
      )}
    </>
  )
}

const maxOf = (levels: Perms[]): Perms => {
  const out: Record<Area, Level> = { ...NO_PERMS }
  for (const p of levels) for (const a of AREAS) if (p[a] > out[a]) out[a] = p[a]
  return out
}

/** 사용자별 권한 오른쪽(시안 SuperAdminUsers). 저장은 한 번에 — 바뀐 종류마다 권한 변경 기록 한 줄이 남는다. */
export function UserPermEditor({ dto, managed, multiDevice = false }: {
  dto: UserPermDto
  managed: ManagedItem[]
  /** 멀티 디바이스가 켜져 있으면 머리에 ⋯(기기 등록 코드 발급 · 등록 기기, 13-348 ④ ⑤) */
  multiDevice?: boolean
}) {
  const router = useRouter()
  const [groupIds, setGroupIds] = useState(dto.groups.map((g) => g.id))
  const [own, setOwn] = useState<Perms>(dto.own)
  const [ipRestricted, setIp] = useState(dto.ipRestricted)
  const [superadmin, setSuper] = useState(dto.superadmin)
  const [reason, setReason] = useState('')
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [temp, setTemp] = useState<string | null | undefined>(undefined)

  const fromGroups = useMemo(
    () => maxOf(dto.allGroups.filter((g) => groupIds.includes(g.id)).map((g) => g.levels)),
    [dto.allGroups, groupIds],
  )
  const effective: Perms = useMemo(
    () => (superadmin ? MAX_LEVEL : maxOf([fromGroups, own])),
    [superadmin, fromGroups, own],
  )
  const sourcesOf = (a: Area) => [
    ...dto.allGroups.filter((g) => groupIds.includes(g.id) && g.levels[a] > 0 && g.levels[a] === fromGroups[a] && fromGroups[a] >= own[a]).map((g) => g.name),
    ...(own[a] > fromGroups[a] ? [t.ownGrant] : []),
  ]
  const counts = { delete: 0, edit: 0, read: 0, none: 0 }
  for (const a of AREAS) counts[(['none', 'read', 'edit', 'delete'] as const)[effective[a]]]++

  function reset() {
    setGroupIds(dto.groups.map((g) => g.id))
    setOwn(dto.own)
    setIp(dto.ipRestricted)
    setSuper(dto.superadmin)
    setReason('')
    setError('')
    setDone('')
  }

  function pick(a: Area, lv: Level) {
    setDone('')
    setOwn((o) => ({ ...o, [a]: lv > fromGroups[a] ? lv : 0 }))
  }

  async function save() {
    if (superadmin !== dto.superadmin && !window.confirm(t.superConfirm(dto.name, superadmin))) return
    if (ipRestricted && !dto.ipRestricted && dto.ipWarning && !window.confirm(t.ipOutsideConfirm)) return
    setBusy(true)
    setError('')
    const r = await send('/api/admin/users', 'PUT', {
      userId: dto.userId, groupIds, levels: effective, ipRestricted, superadmin, reason,
      confirmIpOutside: ipRestricted && dto.ipWarning,
    })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    setReason('')
    setDone(t.saved)
    router.refresh()
  }

  async function reissue() {
    if (!window.confirm(t.reissueConfirm)) return
    setBusy(true)
    const r = await send('/api/admin/accounts/password', 'POST', { userId: dto.userId })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    setTemp((r.json as { tempPassword: string }).tempPassword)
    router.refresh()
  }

  const addable = dto.allGroups.filter((g) => !groupIds.includes(g.id))

  return (
    <div className="admin__editor">
      <section className="card admin__who">
        <h2 className="admin__name">
          {/* 같은 이름이면 조직 자리에 "조직 · 직책"(리뷰 R-57) — 조직을 두 번 쓰지 않는다 */}
          {dto.name} <span className="admin__sub">{dto.sub ? `${personSubText(dto.sub)} · ` : dto.org ? `${dto.org} · ` : ''}<span className="mono">{dto.email}</span></span>
          {dto.locked && <span className="tag tag--warn">{t.locked}</span>}
          {dto.mustChangePassword && <span className="tag tag--quiet">{t.mustChange}</span>}
          {multiDevice && <UserDeviceMenu userId={dto.userId} />}
        </h2>
        <div className="admin__line">
          <span className="admin__key">{t.groupsLabel}</span>
          <div className="admin__chips">
            {superadmin ? (
              <span className="tag tag--warn">{t.superadmin}</span>
            ) : (
              <>
                {dto.allGroups.filter((g) => groupIds.includes(g.id)).map((g) => (
                  <span key={g.id} className="admin__chip">
                    {g.name}
                    <button type="button" aria-label={t.removeGroup(g.name)} onClick={() => setGroupIds((ids) => ids.filter((x) => x !== g.id))}>✕</button>
                  </span>
                ))}
                {addable.length > 0 && (
                  <select
                    className="admin__add"
                    aria-label={t.addGroup}
                    value={adding}
                    onChange={(e) => { if (e.target.value) setGroupIds((ids) => [...ids, e.target.value]); setAdding('') }}
                  >
                    <option value="">{t.addGroup}</option>
                    {addable.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                )}
              </>
            )}
          </div>
        </div>
        <div className="admin__line">
          <span className="admin__key" title={t.managerHelp}>{t.managerLabel}</span>
          <div>
            <div className="admin__chips">
              {managed.length === 0 ? <span className="empty">{t.managerNone}</span> : managed.map((m) => (
                <span key={`${m.kind}-${m.id}`} className="tag tag--quiet">{t.managerKind[m.kind]} · {m.label}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="admin__counts" title={t.countsHelp}>
          <div><span>{t.counts.delete}</span><b>{counts.delete}</b></div>
          <div><span>{t.counts.edit}</span><b>{counts.edit}</b></div>
          <div><span>{t.counts.read}</span><b>{counts.read}</b></div>
          <div><span>{t.counts.none}</span><b>{counts.none}</b></div>
        </div>
        {dto.canReissue && (
          <div className="admin__actions admin__actions--start">
            <button type="button" className="btn btn--sm" disabled={busy || dto.locked} onClick={reissue}>{t.reissue}</button>
          </div>
        )}
        {temp !== undefined && <TempPassword value={temp} onClose={() => setTemp(undefined)} />}
      </section>

      <section className="card admin__areas">
        {/* 본문 안내 문단 대신 제목 `title`(03-decisions 13-264 · 리뷰 R-206) */}
        <h2 title={superadmin ? `${t.superAll} ${t.levelsTitle}` : t.levelsTitle}>{t.areaTitle}</h2>
        <div className="table-scroll">
          <table className="admin__table">
            <thead>
              <tr><th>{t.colArea}</th><th>{t.colLevel}</th><th>{t.colSource}</th></tr>
            </thead>
            {AREA_SECTIONS.map((sec) => (
              <tbody key={sec.label}>
                <tr className="admin__sec"><th colSpan={3} scope="colgroup">{sec.label}</th></tr>
                {sec.areas.map((a) => {
                  const src = superadmin ? [t.superadmin] : sourcesOf(a)
                  return (
                    <tr key={a}>
                      <th scope="row">
                        {AREA_LABEL[a]}
                        {AREA_HELP[a] && <span className="admin__help">{AREA_HELP[a]}</span>}
                      </th>
                      <td>
                        <LevelSeg
                          label={AREA_LABEL[a]} value={effective[a]} max={MAX_LEVEL[a]} min={fromGroups[a]}
                          disabled={superadmin} onChange={(lv) => pick(a, lv)}
                        />
                      </td>
                      <td>
                        {src.length === 0 ? '—' : src.map((s) => (
                          <span key={s} className={s === t.ownGrant ? 'tag tag--warn' : 'tag tag--quiet'}>{s}</span>
                        ))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
            <tbody>
              <tr className="admin__sec"><th colSpan={3} scope="colgroup">{t.superOnly}</th></tr>
              <tr>
                <th scope="row">{t.permAdmin}<span className="admin__help">{t.permAdminHelp}</span></th>
                <td colSpan={2}><span className="tag tag--quiet">{t.cannotAssign}</span> <span className="form-help">{t.superOnlyHelp}</span></td>
              </tr>
              <tr>
                <th scope="row">{t.superadmin}<span className="admin__help">{t.superRow}</span></th>
                <td colSpan={2}>
                  <button type="button" className="btn btn--sm" aria-pressed={superadmin} disabled={dto.locked && !dto.superadmin} onClick={() => setSuper((v) => !v)}>
                    {superadmin ? t.unsetSuper : t.setSuper}
                  </button>{' '}
                  <span className="form-help">
                    {superadmin !== dto.superadmin ? (superadmin ? t.superWillSet : t.superWillUnset) : t.superHelp}
                  </span>
                </td>
              </tr>
              <tr>
                <th scope="row">{t.ipRow}<span className="admin__help">{t.ipRowHelp}</span></th>
                <td colSpan={2}>
                  {superadmin ? (
                    <span className="form-help">{t.ipAlways}</span>
                  ) : (
                    <label className="inline-check">
                      <input type="checkbox" checked={ipRestricted} onChange={(e) => setIp(e.target.checked)} />
                      {ipRestricted ? t.ipOn : t.ipOff}
                    </label>
                  )}{' '}
                  {!superadmin && <span className="form-help">{t.ipAlways}</span>}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card admin__save">
        <label className="admin__field">
          <span>{t.reason} <small className="admin__field-tail">{t.reasonKeep}</small></span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonUserPlaceholder} maxLength={200} aria-required="true" />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        {done && <p className="field-done">{done}</p>}
        <div className="admin__actions">
          <button type="button" className="btn" disabled={busy} onClick={reset}>{t.cancel}</button>
          <button type="button" className="btn btn--primary" disabled={busy || reason.trim() === ''} onClick={save}>{t.save}</button>
        </div>
      </section>
    </div>
  )
}

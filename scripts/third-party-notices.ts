/**
 * 운영 이미지에 넣을 제3자 라이선스 고지 파일 둘을 만든다(06-tech-choices "제3자 라이선스", 03-decisions 13-295 · 리뷰 R-249).
 * Dockerfile 빌드 단계가 운영 의존성을 정리한 뒤 부른다 — 사람이 부를 일은 없다.
 *
 *   npm sbom --omit=dev --sbom-format spdx > sbom.json
 *   node --import tsx scripts/third-party-notices.ts sbom.json <내보낼 폴더>
 *
 * - `THIRD_PARTY_NOTICES.spdx.json` — npm 이 만든 SPDX 2.3 목록에서 **폴더가 없는 패키지를 뺀 것**. Dockerfile 이 목록을 만든 뒤
 *   운영에서 쓰지 않는 패키지(elkjs)를 지우므로, 이미지에 실제로 든 것만 남긴다.
 * - `THIRD_PARTY_LICENSES.txt` — 패키지마다 이름 · 판 · 라이선스 · 원본 주소와 폴더의 라이선스 문구. 폴더에 라이선스 파일이
 *   없으면 라이선스 이름 · 원본 주소만 적는다.
 *
 * 새 라이브러리를 쓰지 않는다. 바깥으로 요청하지 않는다. 실패하면 0 이 아닌 값으로 끝나 빌드가 멈춘다.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type SbomPackage = {
  name: string
  SPDXID: string
  versionInfo?: string
  packageFileName?: string
  downloadLocation?: string
  homepage?: string
  licenseDeclared?: string
}
export type Sbom = { packages: SbomPackage[]; relationships?: { spdxElementId: string; relatedSpdxElement: string }[]; documentDescribes?: string[] }

/** 라이선스 문구가 든 파일 이름(대소문자 무시) — LICENSE · LICENCE · COPYING · NOTICE 와 그 뒤에 붙은 꼴(LICENSE.md · LICENSE-MIT) */
const TEXT_FILE = /^(licen[cs]e|copying|notice)([-._].*)?$/i
/** 위 이름으로 시작하는 코드 파일(예 license-checker.js)은 문구가 아니다 */
const CODE_FILE = /\.(c|m)?[jt]sx?$|\.json$|\.map$/i

/** 폴더에 든 라이선스 문구 파일 이름. 하위 폴더는 보지 않는다. */
export function licenseFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((f) => TEXT_FILE.test(f) && !CODE_FILE.test(f) && statSync(join(dir, f)).isFile()).sort()
}

/** 이미지에 실제로 든 패키지만 — 뿌리(K-ITAM 자신)와 폴더가 없는 패키지를 뺀다. 뺀 것의 SPDXID 를 함께 돌려준다. */
export function keepPresent(sbom: Sbom, root: string): { sbom: Sbom; dropped: string[] } {
  const top = new Set(sbom.documentDescribes ?? [])
  const dropped = sbom.packages.filter((p) => !top.has(p.SPDXID) && !existsSync(join(root, p.packageFileName ?? ''))).map((p) => p.SPDXID)
  const gone = new Set(dropped)
  return {
    sbom: {
      ...sbom,
      packages: sbom.packages.filter((p) => !gone.has(p.SPDXID)),
      relationships: sbom.relationships?.filter((r) => !gone.has(r.spdxElementId) && !gone.has(r.relatedSpdxElement)),
    },
    dropped,
  }
}

/** 라이선스 문구 묶음 한 벌 */
export function licensesText(sbom: Sbom, root: string): string {
  const top = new Set(sbom.documentDescribes ?? [])
  const rows = sbom.packages
    .filter((p) => !top.has(p.SPDXID))
    .sort((a, b) => a.name.localeCompare(b.name) || (a.versionInfo ?? '').localeCompare(b.versionInfo ?? ''))
  const out = [
    'K-ITAM 운영 이미지에 든 제3자 패키지의 라이선스 고지입니다.',
    `패키지 ${rows.length}개. 목록은 THIRD_PARTY_NOTICES.spdx.json(SPDX 2.3)과 같습니다.`,
    '',
  ]
  for (const p of rows) {
    const dir = join(root, p.packageFileName ?? '')
    const files = licenseFiles(dir)
    const src = p.homepage && p.homepage !== 'NOASSERTION' ? p.homepage : (p.downloadLocation ?? 'NOASSERTION')
    out.push('='.repeat(72), `${p.name} ${p.versionInfo ?? ''}`.trim(), `라이선스: ${p.licenseDeclared ?? 'NOASSERTION'}`, `원본: ${src}`)
    if (files.length === 0) out.push('(패키지 폴더에 라이선스 파일이 없어 라이선스 이름과 원본 주소로 적습니다)', '')
    for (const f of files) out.push('', `--- ${f}`, readFileSync(join(dir, f), 'utf8').trimEnd(), '')
  }
  return out.join('\n') + '\n'
}

function main(argv: string[]) {
  const [sbomPath, outDir] = argv
  if (!sbomPath || !outDir) {
    console.error('사용법: third-party-notices.ts <sbom.json> <내보낼 폴더>')
    process.exitCode = 2
    return
  }
  const root = process.cwd()
  const { sbom, dropped } = keepPresent(JSON.parse(readFileSync(sbomPath, 'utf8')) as Sbom, root)
  writeFileSync(join(outDir, 'THIRD_PARTY_NOTICES.spdx.json'), JSON.stringify(sbom, null, 2) + '\n')
  writeFileSync(join(outDir, 'THIRD_PARTY_LICENSES.txt'), licensesText(sbom, root))
  console.log(`고지 파일을 만들었습니다 — 패키지 ${sbom.packages.length - (sbom.documentDescribes?.length ?? 0)}개, 이미지에 없어 뺀 것 ${dropped.length}개`)
}

if (process.argv[1]?.endsWith('third-party-notices.ts')) main(process.argv.slice(2))

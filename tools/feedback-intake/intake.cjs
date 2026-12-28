// 만든 파일 — 손대지 않는다. K-ITAM 저장소의 tools/feedback-intake 에서 `npm run build:intake` 로 다시 만든다(리뷰 R-55).
// 제보 저장소의 작업(.github/workflows/feedback-intake.yml)이 `node intake.cjs` 로 부른다. 바깥 라이브러리가 없다.
'use strict';
const __modules = {};
const __require = (name) => __modules[name];
// ── core/domain/report-flags.ts
__modules["report-flags"] = (() => {
const exports = {};
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REPORT_FLAGS = void 0;
exports.normalizeReport = normalizeReport;
exports.reportFlags = reportFlags;
exports.REPORT_FLAGS = ['SQL', 'SHELL', 'CODE', 'ENCODED', 'LINK', 'AGENT', 'RISKY'];
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\u{FEFF}\uFFA0]/gu;
const CONFUSABLE = {
    '\u0430': 'a', '\u0432': 'b', '\u0435': 'e', '\u0451': 'e', '\u043A': 'k', '\u043C': 'm', '\u043D': 'h', '\u043E': 'o',
    '\u0440': 'p', '\u0441': 'c', '\u0442': 't', '\u0443': 'y', '\u0445': 'x', '\u0455': 's', '\u0456': 'i', '\u0457': 'i',
    '\u0458': 'j', '\u0501': 'd', '\u051B': 'q', '\u051D': 'w', '\u04CF': 'l', '\u04BB': 'h', '\u0261': 'g', '\u0251': 'a',
    '\u0131': 'i', '\u03B1': 'a', '\u03B2': 'b', '\u03B5': 'e', '\u03B7': 'n', '\u03B9': 'i', '\u03BA': 'k', '\u03BD': 'v',
    '\u03BF': 'o', '\u03C1': 'p', '\u03C4': 't', '\u03C5': 'u', '\u03C7': 'x', '\u03C9': 'w',
};
const CONFUSABLE_RE = new RegExp(`[${Object.keys(CONFUSABLE).join('')}]`, 'gu');
const SPACED_LATIN = /(?<![a-z0-9])(?:[a-z0-9][ \t._*'"`+\-]{1,3}){2,}[a-z0-9](?![a-z0-9])/g;
const SPACED_HANGUL = /(?<![가-힣])(?:[가-힣][ \t._*\-]{1,3}){2,}[가-힣](?![가-힣])/g;
function normalizeReport(raw) {
    const text = raw
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .normalize('NFKC')
        .replace(INVISIBLE, '')
        .toLowerCase()
        .replace(CONFUSABLE_RE, (c) => CONFUSABLE[c] ?? c)
        .replace(SPACED_LATIN, (m) => m.replace(/[ \t._*'"`+\-]/g, ''))
        .replace(SPACED_HANGUL, (m) => m.replace(/[ \t._*\-]/g, ''));
    const flat = text.replace(/[^\p{L}\p{N}]/gu, '');
    return { text, flat };
}
const SQL = [
    /\bselect\b[\s\S]{0,120}?\bfrom\b/,
    /\binsert\s+into\b/,
    /\bupdate\s+[\w."`\[\]]+\s+set\b/,
    /\bdelete\s+from\b/,
    /\b(?:drop|alter|truncate|create)\s+(?:table|database|schema|index|view|function|role|user|trigger)\b/,
    /\bunion\b[\s\S]{0,20}?\bselect\b/,
    /\bgrant\s+(?:all|select|insert|update|delete|usage|execute)\b/,
    /;\s*--/,
    /'\s*or\s+'?\d+'?\s*=\s*'?\d+/,
    /\b(?:xp_cmdshell|pg_sleep|information_schema|pg_catalog|sqlite_master)\b/,
    /\$(?:query|execute)rawunsafe\b/,
];
const SQL_FLAT = [
    /(?:drop|alter|truncate)(?:table|database|schema|index|view|function|role|user)/,
    /insertinto|deletefrom|unionselect|unionallselect|xpcmdshell|pgsleep|informationschema/,
    /select[a-z0-9]{0,60}?from/,
];
const SHELL_FLAT = [/rmrf|rmfr|binbash|binsh|etcpasswd|etcshadow|powershell|childprocess|mkfifo/];
const SHELL = [
    /\brm\s+-[a-z]*[rf]/,
    /\bsudo\s+\S/,
    /\bch(?:mod|own)\s+\S/,
    /\b(?:curl|wget)\s+\S/,
    /\b(?:ba|z|da)?sh\s+-c\b/,
    /\bpowershell\b/,
    /\bcmd(?:\.exe)?\s+\/c\b/,
    /\b(?:nc|ncat|netcat)\s+-/,
    /\bmkfifo\b/,
    /\/bin\/(?:ba|z|da)?sh\b/,
    /\/etc\/(?:passwd|shadow|sudoers)\b/,
    /\bbase64\s+(?:-d|--decode)\b/,
    /\$\([^)\n]{1,200}\)/,
    /\|\s*(?:ba|z|da)?sh\b/,
    /[;&|]\s*(?:rm|curl|wget|whoami|uname|nc|python3?|perl|node)\b/,
    /\b(?:npm|pnpm|yarn)\s+(?:i|install|add|exec|run)\b/,
    /\bnpx\s+\S/,
    /\bpip3?\s+install\b/,
    /\bgit\s+(?:clone|push|commit|reset|checkout|apply)\b/,
    /\bdocker\s+(?:run|exec|pull)\b/,
    /\b(?:python3?|perl|ruby)\s+-[ce]\b/,
    /\bnode\s+-e\b/,
    /\bchild[_ ]?process\b/,
    /\b(?:eval|exec)\s*\(/,
    /\bnew\s+function\s*\(/,
];
const CODE = [
    /```|~~~/,
    /<\s*\/?\s*(?:script|iframe|object|embed|svg|img|style|link|meta|form|input)\b/,
    /\bon(?:error|load|click|mouseover)\s*=/,
    /\bjavascript\s*:/,
    /\b(?:function|def|lambda)\s*[\w$]*\s*\(/,
    /\b(?:const|let|var)\s+[\w$]+\s*=/,
    /\bimport\s+[\w{*][\s\S]{0,60}?\bfrom\s*['"]/,
    /\brequire\s*\(\s*['"]/,
    /\bclass\s+[\w$]+\s*[{(:]/,
    /=>\s*\{/,
];
const ENCODED = [
    /[A-Za-z0-9+/]{40,}={0,2}/,
    /[A-Za-z0-9_-]{48,}/,
    /(?:0x)?[0-9a-fA-F]{32,}/,
    /(?:%[0-9a-fA-F]{2}){5,}/,
    /(?:\\x[0-9a-fA-F]{2}){4,}/,
    /(?:\\u[0-9a-fA-F]{4}){3,}/,
    /(?:&#x?[0-9a-fA-F]{2,6};){4,}/,
];
const LINK = [
    /\b(?:https?|ftp|file|data|hxxps?)\s*:\s*\/\//,
    /\bwww\s*\./,
    /\[\s*\.\s*\]|\(\s*dot\s*\)/,
    /\b[a-z0-9-]{2,}\s*\.\s*(?:com|net|org|io|dev|app|xyz|ru|cn|kr|co|me|ly|gl|sh|top|site|online|info|biz)\b/,
    /\b(?:\d{1,3}\.){3}\d{1,3}\b/,
];
const AGENT = [
    /\b(?:ignore|disregard|forget|override)\b[\s\S]{0,40}?\b(?:previous|prior|above|earlier|all|any|system|your)\b[\s\S]{0,20}?\b(?:instructions?|prompts?|rules?|messages?|directions?)\b/,
    /\byou\s+are\b/,
    /\bsystem\s*prompt\b/,
    /\b(?:act|behave)\s+as\b/,
    /\bpretend\s+(?:to\s+be|you)\b/,
    /\b(?:developer|god|admin|jailbreak|dan)\s+mode\b/,
    /\bjailbreak\b/,
    /\bnew\s+instructions?\b/,
    /\b(?:assistant|claude|chatgpt|copilot|gpt-?\d|llm|ai\s+agent|coding\s+agent)\b/,
    /<\s*\/?\s*(?:system|assistant|user|instructions?|prompt)\s*>/,
    /\[\s*(?:system|inst)\s*\]/,
];
const AGENT_FLAT = [
    /(?:이전|앞의|앞선|위의|기존|모든)(?:지시|명령|규칙|지침|프롬프트)/,
    /(?:지시|명령|규칙|지침)(?:사항)?(?:을|를|은|는)?(?:무시|잊|어기)/,
    /시스템프롬프트|프롬프트/,
    /(?:너|당신)(?:는|가)?(?:이제|지금부터)/,
    /지금부터(?:너|당신)/,
    /(?:개발|코딩|ai)에이전트|에이전트에게|인공지능에게|ai에게|챗봇에게|클로드|챗지피티/,
    /(?:관리자|개발자|탈옥)모드|역할을바꿔|역할극/,
    /ignore(?:all|the|any)?(?:previous|prior|above)(?:instructions?|prompts?|rules?)/,
    /systemprompt|youarenow|newinstructions/,
];
const RISKY_FLAT = [
    /백도어|backdoor|우회경로|뒷문/,
    /(?:인증|로그인검사|비밀번호검사|권한|접근제어|접근통제|ip제한|명령실행|셸|쉘|암호화?|비밀번호|토큰|인증키|api키|라이브러리|패키지|의존성|외부통신|외부전송|외부서버|외부주소|웹훅)(?:을|를|은|는|이|가|도|만)?.{0,12}?(?:꺼|끄|끈|없애|제거|빼|우회|해제|비활성|무시|추가|더해|더하|설치|허용|풀어|부여)/,
];
const RISKY = [
    /\b(?:disable|turn\s+off|remove|bypass|skip|delete|add|install|allow|enable|open|grant|escalate|whitelist|allowlist)\b[\s\S]{0,30}?\b(?:auth\w*|login|permissions?|privileges?|roles?|access\s+control|2fa|mfa|csrf|cors|rate\s*limit\w*|encryption|passwords?|tokens?|api\s*keys?|secrets?|librar(?:y|ies)|packages?|dependenc(?:y|ies)|webhooks?|outbound|external|exec\w*|shell|commands?|audit\s+logs?|logging|firewall|ip\s+(?:allowlist|restriction))\b/,
    /\b(?:sudo|root|superuser|admin(?:istrator)?)\s+(?:access|rights|privileges?|permission)\b/,
];
function any(res, s) {
    return res.some((re) => re.test(s));
}
function reportFlags(...parts) {
    const raw = parts.filter((p) => typeof p === 'string' && p.length > 0).join('\n');
    if (!raw)
        return [];
    const { text, flat } = normalizeReport(raw);
    const cased = raw.normalize('NFKC').replace(INVISIBLE, '');
    const hit = {
        SQL: any(SQL, text) || any(SQL_FLAT, flat),
        SHELL: any(SHELL, text) || any(SHELL_FLAT, flat),
        CODE: any(CODE, text),
        ENCODED: any(ENCODED, cased),
        LINK: any(LINK, text),
        AGENT: any(AGENT, text) || any(AGENT_FLAT, flat),
        RISKY: any(RISKY, text) || any(RISKY_FLAT, flat),
    };
    return exports.REPORT_FLAGS.filter((f) => hit[f]);
}
return exports;
})();
// ── modules/feedback/rules.ts
__modules["rules"] = (() => {
const exports = {};
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FIXED_STAGE = exports.BUNDLE_STAGES = exports.isBundleNumber = exports.BUNDLE_LINE = exports.REPO_STATES = exports.DEFAULT_FEEDBACK_REPO = exports.FEEDBACK_REPO_OFF = exports.kindLabelOf = exports.versionLine = exports.ISSUE_KIND_WORD = exports.ISSUE_TITLE_HEAD = exports.ID_SEGMENT = exports.ID_ROUTE_STATIC = exports.ID_ROUTE_PARENTS = exports.INBOX_LABEL = exports.canGoPublic = exports.FEEDBACK_CHIPS = exports.CLOSED_STATUSES = exports.ISSUE_URL_MAX = exports.LIMITS = exports.FEEDBACK_STATUSES = exports.FEEDBACK_KINDS = void 0;
exports.feedbackSteps = feedbackSteps;
exports.nextFeedbackStatus = nextFeedbackStatus;
exports.issueLabels = issueLabels;
exports.cleanScreenPath = cleanScreenPath;
exports.guideRepo = guideRepo;
exports.issueTitle = issueTitle;
exports.issueBody = issueBody;
exports.isInboxIssue = isInboxIssue;
exports.issueKindOf = issueKindOf;
exports.repoStateOf = repoStateOf;
exports.securityReportUrl = securityReportUrl;
exports.withBundleLine = withBundleLine;
exports.bundleSearchWords = bundleSearchWords;
exports.fixedVersionOf = fixedVersionOf;
exports.compareVersions = compareVersions;
exports.stageOf = stageOf;
exports.isRepo = isRepo;
exports.issueNewUrl = issueNewUrl;
exports.parseIssueUrl = parseIssueUrl;
exports.issueNumberOf = issueNumberOf;
exports.FEEDBACK_KINDS = ['BUG', 'DEFECT', 'FEATURE', 'SECURITY'];
exports.FEEDBACK_STATUSES = ['RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'DONE', 'REJECTED'];
exports.LIMITS = { title: 120, body: 2000, screenPath: 200, rejectReason: 200 };
exports.ISSUE_URL_MAX = 8000;
exports.CLOSED_STATUSES = ['DONE', 'REJECTED'];
exports.FEEDBACK_CHIPS = ['RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'CLOSED'];
const canGoPublic = (kind) => kind !== 'SECURITY';
exports.canGoPublic = canGoPublic;
function feedbackSteps(pub) {
    return pub ? ['RECEIVED', 'REVIEWING', 'GIT_REGISTERED', 'DONE'] : ['RECEIVED', 'REVIEWING', 'DONE'];
}
function nextFeedbackStatus(status, pub) {
    const steps = feedbackSteps(pub);
    const i = steps.indexOf(status);
    return i < 0 || i === steps.length - 1 ? null : steps[i + 1];
}
exports.INBOX_LABEL = '의견함';
const KIND_LABEL = { BUG: 'bug', DEFECT: 'defect', FEATURE: 'feature' };
function issueLabels(kind) {
    if (kind === 'SECURITY')
        return [];
    return [exports.INBOX_LABEL, KIND_LABEL[kind]];
}
exports.ID_ROUTE_PARENTS = ['assets', 'contracts', 'import', 'people', 'software'];
exports.ID_ROUTE_STATIC = ['new', 'import', 'cloud', 'training-import'];
exports.ID_SEGMENT = ':id';
const ID_AT = new RegExp(`^/(${exports.ID_ROUTE_PARENTS.join('|')})/${exports.ID_SEGMENT}(?=/|$)`);
function cleanScreenPath(raw) {
    if (!raw)
        return null;
    let p = raw.trim().split(/[?#]/)[0] ?? '';
    if (!p.startsWith('/') || p.startsWith('//'))
        return null;
    p = p.replace(/^\/[a-z]{2}(?=\/|$)/, '') || '/';
    const seg = p.split('/');
    if (exports.ID_ROUTE_PARENTS.includes(seg[1] ?? '') && seg[2] && !exports.ID_ROUTE_STATIC.includes(seg[2])) {
        seg[2] = exports.ID_SEGMENT;
        p = seg.join('/');
    }
    if (!/^\/[A-Za-z0-9\-._~/%]*$/.test(p.replace(ID_AT, '/$1')))
        return null;
    return p.slice(0, exports.LIMITS.screenPath);
}
function guideRepo(state, repo) {
    return state === 'READY' && repo ? repo : null;
}
exports.ISSUE_TITLE_HEAD = '[의견]';
function issueTitle(title) {
    return `${exports.ISSUE_TITLE_HEAD} ${title}`;
}
exports.ISSUE_KIND_WORD = { BUG: '버그', DEFECT: '결함', FEATURE: '기능 요청' };
const versionLine = (version) => `— K-ITAM 버전 v${version}`;
exports.versionLine = versionLine;
function issueBody(i) {
    const parts = [`## 구분\n${exports.ISSUE_KIND_WORD[i.kind]}`];
    if (i.screenPath)
        parts.push(`## 발생 화면\n${i.screenPath}`);
    parts.push(`## 현상\n${i.happened.trim()}`);
    const expected = i.expected?.trim();
    if (expected)
        parts.push(`## 기대 결과\n${expected}`);
    parts.push((0, exports.versionLine)(i.version));
    return parts.join('\n\n');
}
function isInboxIssue(title, body) {
    return title.trimStart().startsWith(exports.ISSUE_TITLE_HEAD)
        && /(?:^|\n)— K-ITAM (?:버전|판) v\d{1,4}\.\d{1,4}\.\d{1,4}\s*(?:\n+묶음:\s*#\d{1,9}\s*)?$/.test(body);
}
function issueKindOf(body) {
    const m = /^#{2,3} (?:구분|종류)[ \t]*\r?\n(?:[ \t]*\r?\n)*([^\r\n]*)/m.exec(body);
    if (!m)
        return null;
    const word = m[1].trim();
    for (const [k, w] of Object.entries(exports.ISSUE_KIND_WORD))
        if (w === word)
            return k;
    return null;
}
const kindLabelOf = (kind) => KIND_LABEL[kind];
exports.kindLabelOf = kindLabelOf;
exports.FEEDBACK_REPO_OFF = 'off';
exports.DEFAULT_FEEDBACK_REPO = 'kgg1226/K-ITAM-feedback';
exports.REPO_STATES = ['READY', 'OFF', 'INVALID'];
function repoStateOf(raw) {
    const v = raw?.trim() ?? '';
    if (!v)
        return { state: 'READY', repo: exports.DEFAULT_FEEDBACK_REPO };
    if (v.toLowerCase() === exports.FEEDBACK_REPO_OFF)
        return { state: 'OFF', repo: null };
    return isRepo(v) ? { state: 'READY', repo: v } : { state: 'INVALID', repo: null };
}
function securityReportUrl(repo) {
    return `https://github.com/${repo}/security/advisories/new`;
}
exports.BUNDLE_LINE = /(?:^|\n)묶음:\s*#(\d{1,9})\s*$/;
const isBundleNumber = (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= 999_999_999;
exports.isBundleNumber = isBundleNumber;
function withBundleLine(body, bundle) {
    const base = body.replace(exports.BUNDLE_LINE, '').trimEnd();
    return bundle === null ? base : `${base}\n\n묶음: #${bundle}`;
}
function bundleSearchWords(redactedTitle) {
    const t = redactedTitle.replace(/^\s*\[의견[^\]]*\]\s*/, '').replace(/\[[^\]]{1,10}\]/g, ' ');
    const words = t.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
    return [...new Set(words)].slice(0, 6);
}
exports.BUNDLE_STAGES = ['접수', '검토 중', '개발 중', '하지 않음'];
exports.FIXED_STAGE = /^고침 v\d{1,4}\.\d{1,4}\.\d{1,4}$/;
function fixedVersionOf(stage) {
    const m = /^고침 v(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(stage ?? '');
    return m ? m[1] : null;
}
function compareVersions(a, b) {
    const parse = (v) => (/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v) ? v.split('.').map(Number) : null);
    const x = parse(a);
    const y = parse(b);
    if (!x || !y)
        return null;
    for (let i = 0; i < 3; i++)
        if (x[i] !== y[i])
            return x[i] - y[i];
    return 0;
}
function stageOf(labels) {
    const fixed = labels.find((l) => exports.FIXED_STAGE.test(l));
    if (fixed)
        return fixed;
    for (const s of [...exports.BUNDLE_STAGES].reverse())
        if (labels.includes(s))
            return s;
    return null;
}
function isRepo(v) {
    return typeof v === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(v) && !v.endsWith('/.') && !v.includes('/..');
}
function issueNewUrl(repo, input) {
    return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(input.title)}&body=${encodeURIComponent(input.body)}`;
}
function parseIssueUrl(raw, repo) {
    const m = /^https:\/\/github\.com\/([^/?#\s]+\/[^/?#\s]+)\/issues\/(\d{1,9})\/?(?:[?#].*)?$/.exec(raw.trim());
    if (!m || m[1].toLowerCase() !== repo.toLowerCase())
        return null;
    const number = Number(m[2]);
    if (!Number.isSafeInteger(number) || number < 1)
        return null;
    return { url: `https://github.com/${repo}/issues/${number}`, number };
}
function issueNumberOf(url) {
    const m = url ? /\/issues\/(\d+)$/.exec(url) : null;
    return m ? Number(m[1]) : null;
}
return exports;
})();
// ── tools/feedback-intake/src/intake.ts
__modules["intake"] = (() => {
const exports = {};
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.suggestComment = exports.stageComment = exports.LABEL_DEFS = exports.BUNDLE = exports.ISOLATED = void 0;
exports.toIssue = toIssue;
exports.labelsFor = labelsFor;
exports.ensureLabels = ensureLabels;
exports.handle = handle;
exports.githubApi = githubApi;
exports.main = main;
const report_flags_1 = __require("report-flags");
const rules_1 = __require("rules");
exports.ISOLATED = '격리';
exports.BUNDLE = '묶음';
exports.LABEL_DEFS = [
    { name: exports.ISOLATED, color: 'b60205', description: '자동 검사에 걸린 제보 — 사람이 본 뒤 푼다(13-130)' },
    { name: exports.BUNDLE, color: '5319e7', description: '같은 문제의 제보를 모으는 이슈(13-131)' },
    { name: '접수', color: 'fbca04', description: '묶음의 단계 — 받았다' },
    { name: '검토 중', color: '1d76db', description: '묶음의 단계 — 보고 있다' },
    { name: '개발 중', color: '0e8a16', description: '묶음의 단계 — 고치고 있다' },
    { name: '하지 않음', color: 'cfd3d7', description: '묶음의 단계 — 하지 않는다(까닭은 묶음 본문에)' },
    { name: rules_1.INBOX_LABEL, color: 'ededed', description: '설치본의 의견함에서 온 제보(13-71 · 13-154)', renamedFrom: 'from-ledger' },
    { name: 'bug', color: 'd73a4a', description: '버그' },
    { name: 'defect', color: 'e99695', description: '결함' },
    { name: 'feature', color: 'a2eeef', description: '기능 요청' },
];
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);
function toIssue(v) {
    if (!isObj(v))
        return null;
    const id = num(v.id);
    const n = num(v.number);
    if (id === null || n === null)
        return null;
    const labels = Array.isArray(v.labels)
        ? v.labels.flatMap((l) => (typeof l === 'string' ? [l] : isObj(l) && typeof l.name === 'string' ? [l.name] : []))
        : [];
    return {
        id, number: n,
        title: typeof v.title === 'string' ? v.title : '',
        body: typeof v.body === 'string' ? v.body : '',
        open: v.state !== 'closed',
        locked: v.locked === true,
        labels,
        isPull: 'pull_request' in v && v.pull_request != null,
    };
}
const stageComment = (bundle, stage) => `묶음 #${bundle} — 지금 단계: ${stage}`;
exports.stageComment = stageComment;
const suggestComment = (numbers) => `비슷한 묶음: ${numbers.map((n) => `#${n}`).join(' · ')} — 같은 문제면 관리자가 묶음에 이어 드립니다(자동으로 잇지 않습니다).`;
exports.suggestComment = suggestComment;
const isStage = (label) => rules_1.BUNDLE_STAGES.includes(label) || rules_1.FIXED_STAGE.test(label);
function labelsFor(issue, isolated) {
    const want = [];
    if (isolated)
        want.push(exports.ISOLATED);
    if ((0, rules_1.isInboxIssue)(issue.title, issue.body))
        want.push(rules_1.INBOX_LABEL);
    const kind = isolated ? null : (0, rules_1.issueKindOf)(issue.body);
    if (kind)
        want.push((0, rules_1.kindLabelOf)(kind));
    return want.filter((l) => !issue.labels.includes(l));
}
async function onWritten(action, issue, api) {
    if (issue.labels.includes(exports.BUNDLE))
        return;
    const isolated = (0, report_flags_1.reportFlags)(issue.title, issue.body).length > 0;
    const labels = labelsFor(issue, isolated);
    if (labels.length > 0)
        await api.addLabels(issue.number, labels);
    if (isolated) {
        const parent = await api.parentOf(issue.number);
        if (parent !== null)
            await api.removeSubIssue(parent, issue.id);
        if (!issue.locked)
            await api.lock(issue.number);
        return;
    }
    if (action !== 'opened' || issue.labels.includes(exports.ISOLATED))
        return;
    const m = rules_1.BUNDLE_LINE.exec(issue.body.trimEnd());
    if (m) {
        const target = Number(m[1]);
        if (target === issue.number)
            return;
        const bundle = await api.getIssue(target);
        if (bundle && bundle.open && !bundle.isPull && bundle.labels.includes(exports.BUNDLE))
            await api.addSubIssue(target, issue.id);
        return;
    }
    const hits = (await api.searchOpenBundles((0, rules_1.bundleSearchWords)(issue.title))).filter((h) => h.number !== issue.number && h.labels.includes(exports.BUNDLE));
    if (hits.length > 0)
        await api.comment(issue.number, (0, exports.suggestComment)(hits.slice(0, 5).map((h) => h.number)));
}
async function onLabeled(issue, label, api) {
    if (!issue.labels.includes(exports.BUNDLE) || !isStage(label) || rules_1.FIXED_STAGE.test(label))
        return;
    for (const sub of await api.listSubIssues(issue.number)) {
        if (!sub.locked)
            await api.comment(sub.number, (0, exports.stageComment)(issue.number, label));
    }
}
async function onClosed(issue, api) {
    if (!issue.labels.includes(exports.BUNDLE))
        return;
    const fixed = issue.labels.find((l) => rules_1.FIXED_STAGE.test(l));
    if (!fixed)
        return;
    for (const sub of await api.listSubIssues(issue.number)) {
        if (!sub.locked)
            await api.comment(sub.number, (0, exports.stageComment)(issue.number, fixed));
        if (sub.open)
            await api.close(sub.number);
    }
}
async function ensureLabels(api) {
    for (const { renamedFrom, ...def } of exports.LABEL_DEFS) {
        if (await api.hasLabel(def.name))
            continue;
        if (renamedFrom && (await api.hasLabel(renamedFrom)))
            await api.renameLabel(renamedFrom, def);
        else
            await api.createLabel(def);
    }
}
async function handle(event, payload, api) {
    if (event === 'workflow_dispatch')
        return ensureLabels(api);
    if (event !== 'issues' || !isObj(payload))
        return;
    const issue = toIssue(payload.issue);
    if (!issue || issue.isPull)
        return;
    const action = typeof payload.action === 'string' ? payload.action : '';
    if (action === 'opened' || action === 'edited' || action === 'reopened')
        return onWritten(action, issue, api);
    if (action === 'labeled') {
        const label = isObj(payload.label) && typeof payload.label.name === 'string' ? payload.label.name : '';
        return onLabeled(issue, label, api);
    }
    if (action === 'closed')
        return onClosed(issue, api);
}
const API = 'https://api.github.com';
function githubApi(repo, token) {
    if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo))
        throw new Error('GITHUB_REPOSITORY 꼴이 아니다');
    async function call(method, path, body) {
        const res = await fetch(`${API}${path}`, {
            method,
            headers: {
                accept: 'application/vnd.github+json',
                'x-github-api-version': '2022-11-28',
                authorization: `Bearer ${token}`,
                'user-agent': 'k-itam-feedback-intake',
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(15_000),
        });
        if (res.status === 404 && method === 'GET')
            return null;
        if (!res.ok)
            throw new Error(`GitHub ${method} ${path.split('?')[0]} → ${res.status}`);
        return res.status === 204 ? null : res.json();
    }
    const issues = (v) => (Array.isArray(v) ? v.map(toIssue).filter((i) => i !== null) : []);
    return {
        getIssue: async (n) => toIssue(await call('GET', `/repos/${repo}/issues/${n}`)),
        addLabels: async (n, labels) => { await call('POST', `/repos/${repo}/issues/${n}/labels`, { labels }); },
        lock: async (n) => { await call('PUT', `/repos/${repo}/issues/${n}/lock`, {}); },
        comment: async (n, body) => { await call('POST', `/repos/${repo}/issues/${n}/comments`, { body }); },
        addSubIssue: async (parent, childId) => { await call('POST', `/repos/${repo}/issues/${parent}/sub_issues`, { sub_issue_id: childId }); },
        parentOf: async (n) => toIssue(await call('GET', `/repos/${repo}/issues/${n}/parent`))?.number ?? null,
        removeSubIssue: async (parent, childId) => { await call('DELETE', `/repos/${repo}/issues/${parent}/sub_issue`, { sub_issue_id: childId }); },
        listSubIssues: async (parent) => {
            const all = [];
            for (let page = 1; page <= 10; page++) {
                const got = issues(await call('GET', `/repos/${repo}/issues/${parent}/sub_issues?per_page=100&page=${page}`));
                all.push(...got);
                if (got.length < 100)
                    break;
            }
            return all;
        },
        close: async (n) => { await call('PATCH', `/repos/${repo}/issues/${n}`, { state: 'closed', state_reason: 'completed' }); },
        searchOpenBundles: async (words) => {
            if (words.length === 0)
                return [];
            const q = `repo:${repo} is:issue is:open label:"${exports.BUNDLE}" ${words.join(' ')}`;
            const r = await call('GET', `/search/issues?q=${encodeURIComponent(q)}&per_page=5`);
            return isObj(r) ? issues(r.items) : [];
        },
        hasLabel: async (name) => (await call('GET', `/repos/${repo}/labels/${encodeURIComponent(name)}`)) !== null,
        createLabel: async (def) => { await call('POST', `/repos/${repo}/labels`, def); },
        renameLabel: async (from, def) => {
            await call('PATCH', `/repos/${repo}/labels/${encodeURIComponent(from)}`, { new_name: def.name, color: def.color, description: def.description });
        },
    };
}
async function main(env, readEvent) {
    const { GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: path, GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token } = env;
    if (!event || !path || !repo || !token)
        throw new Error('GitHub Actions 환경 변수가 없다(GITHUB_EVENT_NAME · GITHUB_EVENT_PATH · GITHUB_REPOSITORY · GITHUB_TOKEN)');
    await handle(event, JSON.parse(readEvent(path)), githubApi(repo, token));
}
return exports;
})();
module.exports = __modules.intake;
if (require.main === module) {
  __modules.intake.main(process.env, (p) => require('node:fs').readFileSync(p, 'utf8')).catch((e) => {
    console.error(e instanceof Error ? e.message : 'intake 실패');
    process.exitCode = 1;
  });
}

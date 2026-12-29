/** Everything shown in the office passes through here first. File text is untrusted. */

const CONTROL = /\p{Cc}/gu;
/** Taken out without leaving a gap, so they cannot split a secret in two. */
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const MARKUP = /[`*_#<>]+/g;
const MOST_ROUNDS = 5;
/** Repeats have a limit everywhere, so a hostile text cannot make a pattern slow. */
const SECRET_NAME = String.raw`[\w-]{0,40}(?:password|passwd|passphrase|pwd|secret|token|api[ _-]?key|access[_-]?key|private[_-]?key|credentials?)`;
type Rules = ReadonlyArray<readonly [RegExp, string | ((found: string) => string)]>;
const PEM: Rules = [[/-----BEGIN [A-Z ]{1,40}-----[\s\S]*?(?:-----END [A-Z ]{1,40}-----|$)/g, '[secret]']];
const LINKS: Rules = [[/\b[a-z][\w+.-]{0,30}:\/\/\S+/gi, 'a link']]; // any scheme: database addresses carry passwords too
const LOGINS_IN_LINKS: Rules = [[/\b([a-z][\w+.-]{0,30}:\/\/)[^\s/@]+@/gi, '$1[hidden]@']];
const PASSWORDS: Rules = [
  [/\bauthorization\b["']?\s*:\s*[^\n]+/gi, 'authorization [hidden]'],
  [/\bbearer\s+[\w.~+/=-]{6,}/gi, 'bearer [hidden]'],
  [new RegExp(String.raw`["']?(${SECRET_NAME})["']?\s*[:=]\s*(?:"[^"\n]*"|'[^'\n]*'|\S+)`, 'gi'), '$1 [hidden]'],
  [new RegExp(String.raw`(${SECRET_NAME})\s+(?:is|was)\s+(?=\S*[\d!@#$%^&*])\S+`, 'gi'), '$1 [hidden]'],
  [/(\s(?:-u|--user)[ =]?)[^\s:]+:\S+/g, '$1[hidden]'],
  [/(\bmysql\b[^\n]{0,300}?\s-p)\S+/gi, '$1[hidden]'],
];
const EMAILS: Rules = [[/[\w.+-]{1,64}@[\w-]{1,64}(?:\.[\w-]{1,64})+/g, '[email]']];
const KEYS: Rules = [[/\b(?:sk[-_]|pk[-_]|rk_|gh[opsur]_|github_pat_|xox[abeprs]-|glpat-|npm_|hf_|AKIA|ASIA|AIza|eyJ)[-_A-Za-z0-9.]{8,}/g, '[secret]']];
const LONG_CODES: Rules = [[/[A-Za-z0-9_-]{28,}/g, (found) => (/\d/.test(found) && /[A-Za-z]/.test(found) ? '[id]' : found)]];
const PLACES: Rules = [
  [/\b[A-Za-z]:\\\S+/g, 'a file'],
  [/(?:~|\.{1,2})?(?:\/[\w.@&+-]+){2,}\/?/g, 'a file'],
  [/\b[\w@.-]{1,80}(?:\/[\w@.-]{1,80}){0,12}\/[\w-]{1,80}\.\w{1,6}\b/g, 'a file'],
  [/(?<!\p{Nd})(?!\d{4}-\d{2}-\d{2}\b)\+?\p{Nd}(?:[ .()-]{0,2}\p{Nd}){6,}/gu, '[number]'],
];
const EVERYTHING: Rules = [...PEM, ...LINKS, ...PASSWORDS, ...EMAILS, ...KEYS, ...LONG_CODES, ...PLACES];
const SECRETS: Rules = [...PEM, ...LOGINS_IN_LINKS, ...PASSWORDS, ...KEYS, ...LONG_CODES];
const apply = (rules: Rules, raw: string): string => rules.reduce((text, [pattern, replacement]) => (typeof replacement === 'string' ? text.replace(pattern, replacement) : text.replace(pattern, replacement)), raw);

/** Hides secrets, addresses, long numbers and paths. Patterns cannot catch everything, so nothing is shown that need not be. */
export function redact(raw: string): string {
  return apply(EVERYTHING, raw);
}

/** For a chat someone opened to read: only passwords and keys are hidden, so links and file names stay useful. */
export const hideSecrets = (raw: string): string => apply(SECRETS, raw.replace(INVISIBLE, ''));

/** Text you decide about, exactly as it is. Characters that could disguise it are made visible. */
export const undisguised = (raw: string): string => raw.replace(/[^\P{Cc}\n\t]|[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '\uFFFD');

export function clean(raw: unknown, max = 160): string {
  if (typeof raw !== 'string') return '';
  // Cut before the patterns run so a hostile, huge string cannot make them slow.
  let text = raw.slice(0, 2000).replace(INVISIBLE, '').replace(CONTROL, ' ');
  // Taking out markup can uncover something private, so it goes on until nothing changes.
  for (let i = 0, before = ''; i < MOST_ROUNDS && text !== before; i++) {
    before = text;
    text = redact(text).replace(MARKUP, ' ').replace(/\s+/g, ' ').trim();
  }
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 24)).trimEnd()}…`;
}

const LONGEST_HELD = 2000;
/** Something secret may still follow on this line, so nothing of the line is shown before it is whole. */
const RISKY = new RegExp(String.raw`${SECRET_NAME}|\bauthorization\b|\bbearer\b|\bmysql\b|\s(?:-u|--user)\b|:\/\/`, 'i');
/** A name at the very end, whose value comes on the next line. */
const NAME_AT_END = new RegExp(String.raw`(?:${SECRET_NAME}|\bauthorization|\bbearer)["']?\s*(?:[:=]|\bis\b|\bwas\b)?\s*$`, 'i');
const NAME_REACH = 200;

/** Redacts streamed text a piece at a time. A piece is only let go when no secret can be cut in two by it. */
export class RedactedStream {
  #held = '';
  readonly #hide: (raw: string) => string;
  constructor(hide: (raw: string) => string = redact) { this.#hide = hide; }

  push(piece: string): string {
    this.#held += piece;
    const ready = this.#ready();
    const out = this.#hide(this.#held.slice(0, ready));
    this.#held = this.#held.slice(ready);
    return out;
  }

  /** How much of the held text can be shown. */
  #ready(): number {
    const held = this.#held;
    const lines = held.lastIndexOf('\n') + 1;
    const last = held.slice(lines);
    let end = lines;
    const isValue = NAME_AT_END.test(held.slice(Math.max(0, lines - NAME_REACH), lines)); // the name was on the line before
    if (!isValue && !RISKY.test(last)) {
      const sentence = Math.max(0, ...[...last.matchAll(/[.!?؟]\s/g)].map((m) => m.index + m[0].length));
      end += sentence || (last.length > LONGEST_HELD ? last.search(/\s\S*$/) + 1 : 0);
    }
    const key = held.lastIndexOf('-----BEGIN ', end);
    if (key >= 0 && !held.slice(key, end).includes('-----END ')) end = key;
    const near = Math.max(0, end - NAME_REACH);
    const name = NAME_AT_END.exec(held.slice(near, end));
    return name ? near + name.index : end;
  }

  end(): string {
    const out = this.#hide(this.#held);
    this.#held = '';
    return out;
  }
}

const FAMILY = /(opus|sonnet|haiku|fable)/i;

/** "claude-opus-5-6" -> "Opus 5.6", "claude-haiku-4-5-20251001" -> "Haiku 4.5", "sonnet" -> "Sonnet". */
export function modelName(raw: unknown): string {
  if (typeof raw !== 'string' || !raw || raw === 'inherit' || raw.startsWith('<')) return '';
  const family = FAMILY.exec(raw)?.[1];
  if (!family) return clean(raw, 28);
  const version = /-(\d{1,2})(?:-(\d{1,2}))?(?=-|\[|$)/.exec(raw);
  const label = family[0]!.toUpperCase() + family.slice(1).toLowerCase();
  if (!version) return label;
  return `${label} ${version[1]}${version[2] ? `.${version[2]}` : ''}`;
}

const ACTIVITY: Readonly<Record<string, string>> = {
  Bash: 'Running a command',
  Read: 'Reading',
  Grep: 'Searching the code',
  Glob: 'Looking for files',
  Edit: 'Editing files',
  Write: 'Writing a file',
  NotebookEdit: 'Editing a notebook',
  WebSearch: 'Searching the web',
  WebFetch: 'Reading a web page',
  Agent: 'Briefing a helper',
  Task: 'Briefing a helper',
  Workflow: 'Running a team workflow',
  SendMessage: 'Sending a message',
  Skill: 'Checking the handbook',
  AskUserQuestion: 'Asking you a question',
  ExitPlanMode: 'Showing you a plan',
  TodoWrite: 'Planning the next steps',
};

/** Only the kind of tool is used, never its input. */
export function activityName(tool: string | null): string {
  if (!tool) return 'Thinking';
  if (ACTIVITY[tool]) return ACTIVITY[tool];
  if (tool.endsWith('ask_model')) return 'Asking another AI model';
  if (/browser|chrome|playwright/i.test(tool)) return 'Using the browser';
  if (/slack|teams|outlook/i.test(tool)) return 'Using the team chat';
  return 'Using a tool';
}

/** "shop-team:backend-principal" -> "Backend principal". */
export function roleName(agentType: string | null): string {
  if (!agentType || agentType === 'general-purpose' || agentType === 'claude') return 'All-rounder';
  const last = clean(agentType.split(':').pop(), 40).replace(/-/g, ' ');
  return last ? last[0]!.toUpperCase() + last.slice(1) : 'All-rounder';
}

export const MAX_THOUGHT = 1000;
/** A thought of one's own, as one line. The page shows it with this and the server sends it with this. */
export const tidyThought = (thought: string): string => clean(thought, MAX_THOUGHT);

/** What comes before the documents that go along with a message. */
export const READ_FIRST = 'Read these documents first:';
/** Your own message, with the names of the documents but not the long way to them. */
export function withoutPaths(text: string): string {
  const at = text.lastIndexOf(`\n\n${READ_FIRST}\n`);
  return at === -1 ? text : text.slice(0, at) + text.slice(at).replace(READ_FIRST, 'With these documents:').split('\n').map((line) => (line.startsWith('- ') && line.includes(': /') ? line.slice(0, line.lastIndexOf(': /')) : line)).join('\n');
}

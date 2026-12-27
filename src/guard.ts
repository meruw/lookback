// What strangers could do harm with: keys that anybody can read, in the app itself or in its history, and
// parts of the app with known holes that GitHub warns about. A key is never shown, kept or sent anywhere:
// what leaves this file has only its beginning and its end.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import type { Project } from './github.ts';
import type { Repo } from './repo.ts';
import type { Source } from './source.ts';
import type { Album, Origin } from './timeline.ts';
import type { Pull } from './tryouts.ts';
import { get, isOpen, onward } from './web.ts';

/** A part of the app with a known hole, as GitHub tells it. */
export type Hole = {
  name: string;
  level: string;
  what: string;
  fixed: string | null;
  url: string;
  making: boolean;
  date: string;
};
/** What GitHub says, or why it says nothing: `off` when nobody turned it on, `closed` when this person may not see it. */
export type Told<T> = { state: 'on' | 'off' | 'closed'; all: T[] };
export type Found = { name: string; url: string; date: string };
/** The part of GitHub that this needs. */
export interface Desk {
  holes(): Promise<Told<Hole>>;
  keys(): Promise<Told<Found>>;
}

/** `reach` is who can read it: everybody who opens the app, everybody on GitHub, or those who can open the project. */
export type Leak = {
  id: string;
  what: string;
  mask: string;
  can: string;
  renew: string | null;
  reach: 'visitors' | 'everybody' | 'members';
  file: string;
  /** The branch it is on, when that is not the main one. */ branch: string | null;
  /** Whether it is only in older versions by now. */ past: boolean;
  since: Origin | null;
  gone: Origin | null;
  loud: boolean;
};
export type Part = {
  name: string;
  level: string;
  loud: boolean;
  what: string;
  fixed: string | null;
  url: string;
  making: boolean;
  more: number;
  pull: { number: number; title: string } | null;
};
export type Report = {
  leaks: Leak[];
  /** Files with settings that are on GitHub, and the names of what looks secret in them. */ settings: {
    file: string;
    names: string[];
    since: Origin | null;
  }[];
  parts: Told<Part>;
  keys: Told<Found>;
  /** Whether the website itself was read too. */ online: string | null;
  /** What could not be looked at. */ blind: string[];
};

type Find = {
  key: string;
  /** The parts of it that the pattern names. */ parts: string[];
  /** What stands around it. */ around: string;
};
type Kind = {
  what: string;
  test: RegExp;
  can: string;
  renew: string | null;
  /** Whether it is a real key, and one that is meant to be secret. */ real?: (f: Find) => boolean;
};
const SPEND = 'use the service in your name, and you pay for it';
const KINDS: Kind[] = [
  {
    what: 'Anthropic key',
    test: /\bsk-ant-[\w-]{24,}/g,
    can: SPEND,
    renew: 'https://console.anthropic.com/settings/keys'
  },
  {
    what: 'OpenAI key',
    test: /\bsk-(?:proj-|svcacct-|admin-)[\w-]{24,}|\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/g,
    can: SPEND,
    renew: 'https://platform.openai.com/api-keys'
  },
  {
    what: 'OpenRouter key',
    test: /\bsk-or-v1-[0-9a-f]{40,}/g,
    can: SPEND,
    renew: 'https://openrouter.ai/settings/keys'
  },
  // The keys of Firebase and of maps look the same, and those are meant to be in the page.
  {
    what: 'Google key for Gemini',
    test: /\bAIza[\w-]{35}/g,
    can: SPEND,
    renew: 'https://aistudio.google.com/apikey',
    real: f =>
      /generativelanguage|gemini|GoogleGenAI|GoogleGenerativeAI/i.test(f.around) &&
      !/authDomain|messagingSenderId|storageBucket|maps\.googleapis/i.test(f.around)
  },
  { what: 'Groq key', test: /\bgsk_[A-Za-z0-9]{40,}/g, can: SPEND, renew: 'https://console.groq.com/keys' },
  {
    what: 'Hugging Face key',
    test: /\bhf_[A-Za-z0-9]{30,}/g,
    can: SPEND,
    renew: 'https://huggingface.co/settings/tokens'
  },
  {
    what: 'Replicate key',
    test: /\br8_[A-Za-z0-9]{36,}/g,
    can: SPEND,
    renew: 'https://replicate.com/account/api-tokens'
  },
  {
    what: 'Stripe key',
    test: /\b[sr]k_live_[A-Za-z0-9]{20,}/g,
    can: 'see what your customers paid, and send money back',
    renew: 'https://dashboard.stripe.com/apikeys'
  },
  {
    what: 'GitHub key',
    test: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{60,})/g,
    can: 'read and change your projects',
    renew: 'https://github.com/settings/tokens'
  },
  // Its first half is only a name. The second half next to it opens the door.
  {
    what: 'Amazon key',
    test: /\bAKIA[A-Z0-9]{16}\b/g,
    can: 'use your account at Amazon, and you pay for it',
    renew: 'https://console.aws.amazon.com/iam/home#/security_credentials',
    real: f =>
      (f.around.match(/(?<![\w/+-])[A-Za-z0-9/+]{40}(?![\w/+=-])/g) ?? []).some(
        s => /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s)
      )
  },
  {
    what: 'Slack key',
    test: /\bxox[abprs]-[\w-]{20,}/g,
    can: 'read and write messages',
    renew: 'https://api.slack.com/apps'
  },
  {
    what: 'SendGrid key',
    test: /\bSG\.[\w-]{20,}\.[\w-]{30,}/g,
    can: 'send mail in your name',
    renew: 'https://app.sendgrid.com/settings/api_keys'
  },
  {
    what: 'Resend key',
    test: /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}/g,
    can: 'send mail in your name',
    renew: 'https://resend.com/api-keys'
  },
  {
    what: 'Telegram key',
    test: /\b\d{8,10}:AA[\w-]{33}\b/g,
    can: 'speak as your bot',
    renew: 'https://t.me/BotFather'
  },
  {
    what: 'Supabase secret key',
    test: /\bsb_secret_[\w-]{20,}/g,
    can: 'read, change and delete everything in your database',
    renew: 'https://supabase.com/dashboard/project/_/settings/api-keys'
  },
  // Every copy of Supabase on somebody's own computer has the same one.
  {
    what: 'Supabase service key',
    test: /\beyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{20,}/g,
    can: 'read, change and delete everything in your database',
    renew: 'https://supabase.com/dashboard/project/_/settings/api-keys',
    real: f => {
      try {
        const { role, iss } = JSON.parse(Buffer.from(f.parts[0]!, 'base64url').toString()) as {
          role?: string;
          iss?: string;
        };
        return role === 'service_role' && iss !== 'supabase-demo';
      } catch {
        return false;
      }
    }
  },
  // A password may have any sign in it, also the one that ends it.
  {
    what: 'Address of a database, with its password',
    test: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?|amqps?):\/\/([^\s:@/'"`<>]*):([^\s'"`<>{}]{5,})@(\[[0-9a-f:.]+\]|[A-Za-z0-9.-]+)(?=[:/?,;\s'"`<>)\\]|$)/g,
    can: 'read, change and delete everything in it',
    renew: null,
    real: ({ parts: [user, word, host] }) =>
      isOpen(host!) &&
      !/(^|\.)(hostname|host|yourhost|server)\.\w+$|^cluster0?\.mongodb\.net$|example/i.test(host!) &&
      !/passw|^(pwd|pass|secret|postgres|root|admin|user|test)\d*$|%s/i.test(word!) &&
      !/^\$(\(|[A-Z_]{2})/.test(word!) &&
      word!.toLowerCase() !== user!.toLowerCase()
  },
  {
    what: 'Private key',
    test: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----(?:\\[rn]|[\s"',+])*([A-Za-z0-9+/]{40,})/g,
    can: 'pretend to be you, wherever this key opens something',
    renew: null
  }
];
/** Something in the text that begins like one of them. Git looks for this, and then every find is read. */
const HINT =
  '(^|[^A-Za-z0-9_-])(sk-ant-|sk-or-v1-|sk-proj-|sk-svcacct-|sk-admin-|AIza|gsk_[A-Za-z0-9]{20}|hf_[A-Za-z0-9]{20}|r8_[A-Za-z0-9]{20}|[sr]k_live_|gh[pousr]_[A-Za-z0-9]{20}|github_pat_|AKIA[A-Z0-9]{16}|xox[abprs]-|SG\\.[A-Za-z0-9_-]{16}|re_[A-Za-z0-9]{8}_[A-Za-z0-9]{10}|[0-9]{8,10}:AA[A-Za-z0-9_-]{30}|sb_secret_|eyJ[A-Za-z0-9_-]{10,}\\.eyJ)|T3BlbkFJ|(postgres|postgresql|mysql|mongodb|mongodb\\+srv|redis|rediss|amqp|amqps)://[^/]*:|PRIVATE KEY-----';
const LOCKS = [
  ':(exclude)*package-lock.json',
  ':(exclude)*pnpm-lock.yaml',
  ':(exclude)*yarn.lock',
  ':(exclude)*node_modules/*',
  ':(exclude)*.map'
];
/** Made up for a guide or a test. */
const SAMPLE =
    /x{4,}|your|example|placeholder|dummy|fake|sample|change[_-]?me|replace|\.\.\.|\*{3}|1234567|abcdefg|(.)\1{6}/i,
  madeUp = (key: string) => SAMPLE.test(key) || new Set(key.replace(/^\w{2,8}[_-]/, '')).size < 10;
/** What people see of a key. Of an address with a password nothing is certain but its beginning. */
const mask = (key: string) =>
  key.startsWith('-----')
    ? '-----BEGIN PRIVATE KEY-----…'
    : key.includes('://')
      ? `${key.slice(0, key.indexOf('://'))}://…`
      : `${key.slice(0, Math.min(8, key.length >> 2))}…${key.slice(-3)}`;
const printOf = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 12);
/** How far around a key another word still says what it is for. */
const NEAR = 260;

type Hit = { key: string; kind: Kind };
/** Every key in a text. */
export function keysIn(text: string): Hit[] {
  const out = new Map<string, Hit>();
  for (const kind of KINDS) {
    kind.test.lastIndex = 0;
    for (let m = kind.test.exec(text); m; m = kind.test.exec(text)) {
      const key = m[0],
        parts = m.slice(1).map(p => p ?? '');
      // People choose their passwords themselves, so those may be short.
      if (
        out.has(key) ||
        (kind.what.startsWith('Address')
          ? SAMPLE.test(`${parts[1]}@${parts[2]}`)
          : madeUp(kind.what === 'Private key' ? parts[0]! : key))
      )
        continue;
      if (
        kind.real &&
        !kind.real({ key, parts, around: text.slice(Math.max(0, m.index - NEAR), m.index + key.length + NEAR) })
      )
        continue;
      out.set(key, { key, kind });
    }
  }
  return [...out.values()];
}

const SETTINGS = /(^|\/)\.env(\.(?!example|sample|template|dist|defaults?|test|ci|vault)[\w-]+)?$/i,
  SECRET = /SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN|SERVICE_ROLE|API_?KEY|DATABASE_URL|CREDENTIAL/i,
  OPEN =
    /^(VITE|NEXT_PUBLIC|PUBLIC|REACT_APP|NUXT_PUBLIC|EXPO_PUBLIC|GATSBY|VUE_APP)_|PUBLISHABLE|ANON|PUBLIC_KEY|MAX_|EXPIR|_TTL|TIMEOUT|LENGTH|_ID$|SENTRY|DOTENV_/i;
/** Whether a setting holds something that nobody else may know, going by its name and by what it is. */
export function isSecret(name: string, value: string): boolean {
  if (!SECRET.test(name) || OPEN.test(name) || value.length < 6 || SAMPLE.test(value)) return false;
  if (
    /^(true|false|null|none|undefined|[\d.,_-]+|(encrypted|op|file|vault|doppler|aws-sm):.*|\$.*|<.*|\{\{.*)$/i.test(
      value
    )
  )
    return false;
  if (/^[a-z][\w+.-]*:\/\//i.test(value)) return keysIn(value).length > 0;
  return !/^\S*passw(or)?d\S*$/i.test(value) || (/\d/.test(value) && value.length > 11);
}
const RANK = ['critical', 'high', 'medium', 'low'];
const MOST = 40,
  /** Letters of one file, and of a website, that are read. */ FILE = 12_000_000,
  HEAVY = 40_000_000,
  /** The longest that a look at the website and at the history may take. */ LONG = 60_000;

export class Guard {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #source: Source;
  readonly #album: Album;
  readonly #desk: Desk;
  readonly #pulls: () => Promise<Pull[]>;
  readonly #address: () => Promise<string | null>;
  readonly #get: typeof get;
  now: Report = {
    leaks: [],
    settings: [],
    parts: { state: 'closed', all: [] },
    keys: { state: 'closed', all: [] },
    online: null,
    blind: []
  };
  read = false;
  problem: string | null = null;
  head: string | null = null;
  #job: Promise<void> | null = null;
  readonly #end = new AbortController();
  constructor(parts: {
    project: Project;
    repo: Repo;
    source: Source;
    album: Album;
    desk: Desk;
    pulls: () => Promise<Pull[]>;
    address: () => Promise<string | null>;
    get?: typeof get;
  }) {
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#source = parts.source;
    this.#album = parts.album;
    this.#desk = parts.desk;
    this.#pulls = parts.pulls;
    this.#address = parts.address;
    this.#get = parts.get ?? get;
  }

  get busy() {
    return this.#job !== null;
  }
  async stop(): Promise<void> {
    this.#end.abort();
    await this.#job;
  }
  look(): Promise<void> {
    const head = this.#project.commits.at(-1)!.sha;
    // Also when it went wrong: asking again right away would go wrong again.
    return (this.#job ??= this.#look(head)
      .then(
        () => {
          this.problem = null;
        },
        () => {
          this.problem = 'Something could not be read. Check your connection, and look again.';
        }
      )
      .finally(() => {
        this.head = head;
        this.read = true;
        this.#job = null;
      }));
  }

  async #look(head: string): Promise<void> {
    const blind: string[] = [],
      none = { state: 'closed' as const, all: [] },
      or = <T>(job: Promise<T>, name: string, otherwise: T) =>
        job.catch(() => {
          if (!this.#end.signal.aborted) blind.push(name);
          return otherwise;
        });
    const [past, now, others, settings, here, there, holes, keys, pulls] = await Promise.all([
      or(this.#past(), 'the history', new Map<string, Seen>()),
      or(this.#code(head), 'the code', []),
      or(this.#branches(head), 'the other branches', []),
      or(this.#settings(head), 'the settings', []),
      or(this.#here(), 'what the app sends', []),
      or(this.#there(), 'your website', { online: null, hits: [], folder: null }),
      or(this.#desk.holes(), 'the warnings of GitHub', none),
      or(this.#desk.keys(), 'the keys that GitHub found', none),
      this.#pulls().catch(() => [])
    ]);
    if (this.#end.signal.aborted) return;
    type One = { hit: Hit; code: string | null; sent: string | null; branch: string | null; seen: Seen | null };
    const all = new Map<string, One>(),
      of = (hit: Hit) => {
        const id = printOf(hit.key);
        let one = all.get(id);
        if (!one) all.set(id, (one = { hit, code: null, sent: null, branch: null, seen: past.get(hit.key) ?? null }));
        return one;
      };
    for (const { hit } of past.values()) of(hit);
    for (const { hit, file } of now) of(hit).code ??= file;
    for (const { hit, file, branch } of others) {
      const one = of(hit);
      if (!one.code) {
        one.code = file;
        one.branch = branch;
      }
    }
    for (const { hit, file } of [...here, ...there.hits]) of(hit).sent ??= file;
    // Whoever publishes a folder as it is publishes everything in it, also what no page asks for.
    if (there.folder && (await this.#source.ready(this.#album.newest ?? head)))
      for (const one of all.values()) {
        const { folder } = this.#project;
        if (one.sent || !one.code || one.branch || (folder && !one.code.startsWith(`${folder}/`))) continue;
        const at = new URL(
          (folder ? one.code.slice(folder.length + 1) : one.code).split('/').map(encodeURIComponent).join('/'),
          there.folder
        );
        if ((await this.#ask(at, there.folder).catch(() => null))?.text.includes(one.hit.key)) one.sent = one.code;
      }
    const order = new Map(this.#project.commits.map((c, i) => [c.sha, i]));
    const leaks = [...all]
      .map(
        ([
          id,
          {
            hit: { key, kind },
            code,
            sent,
            branch,
            seen
          }
        ]): Leak => {
          const reach = sent ? 'visitors' : this.#project.hidden ? 'members' : 'everybody',
            past = !sent && !code;
          return {
            id,
            what: kind.what,
            mask: mask(key),
            can: kind.can,
            renew: kind.renew,
            reach,
            branch,
            past,
            file: code ?? sent ?? seen?.file ?? '',
            since: seen?.since ?? null,
            gone: past ? (seen?.gone ?? null) : null,
            loud: reach !== 'members'
          };
        }
      )
      .sort(
        (a, b) =>
          Number(b.loud) - Number(a.loud) ||
          Number(a.past) - Number(b.past) ||
          (order.get(b.since?.sha ?? '') ?? 0) - (order.get(a.since?.sha ?? '') ?? 0)
      )
      .slice(0, MOST);
    this.now = {
      leaks,
      settings,
      keys,
      parts: { state: holes.state, all: gather(holes.all, pulls) },
      online: there.online,
      blind
    };
  }

  /** Every key that was ever written down, on any branch, and the commit that did it. A history may be far larger
   * than the memory of a computer, so it is read commit by commit. */
  async #past(): Promise<Map<string, Seen>> {
    // Nothing in a project can be called like this, so nothing in it is taken for the beginning of a commit.
    const mark = `lookback-${randomBytes(12).toString('hex')} `,
      out = new Map<string, Seen>();
    const child = spawn(
      'git',
      [
        '-C',
        this.#repo.dir,
        '-c',
        'core.quotePath=false',
        'log',
        '--all',
        '--reverse',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--no-renames',
        '--diff-merges=first-parent',
        '-U0',
        '-p',
        '-G',
        HINT,
        `--format=${mark}%H%x00%cI%x00%s`,
        '--',
        '.',
        ...LOCKS
      ],
      {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
        signal: AbortSignal.any([this.#end.signal, AbortSignal.timeout(LONG)])
      }
    );
    const end = new Promise<number | null>((done, fail) => {
      child.on('error', fail);
      child.on('close', done);
    });
    end.catch(() => {
      /* Told below. */
    });
    let rest = '';
    child.stdout.setEncoding('utf8');
    for await (const part of child.stdout as AsyncIterable<string>) {
      rest += part;
      for (let next = rest.indexOf(`\n${mark}`, 1); next >= 0; next = rest.indexOf(`\n${mark}`, 1)) {
        this.#commit(rest.slice(0, next), mark, out);
        rest = rest.slice(next + 1);
      }
      // One commit with more than this is a dump of data. What came before the limit is read.
      if (rest.length > HEAVY) {
        this.#commit(rest, mark, out);
        rest = rest.slice(0, rest.indexOf('\n') + 1);
      }
    }
    if (rest) this.#commit(rest, mark, out);
    if ((await end) !== 0) throw new Error('Git did not read the history to its end.');
    return out;
  }
  #commit(text: string, mark: string, out: Map<string, Seen>): void {
    const head = /^\s*(\S+ )([0-9a-f]{40,64})\0([^\0\n]*)\0([^\n]*)/.exec(text);
    if (!head || head[1] !== mark) return;
    const from: Origin = { sha: head[2]!, date: head[3]!, title: head[4]! },
      added = new Set<string>(),
      taken = new Set<string>();
    for (const file of text
      .slice(head[0].length)
      .split(/^diff --git /m)
      .slice(1)) {
      const path = /^\+\+\+ "?b\/(.*?)"?\t?$/m.exec(file)?.[1] ?? /^--- "?a\/(.*?)"?\t?$/m.exec(file)?.[1] ?? '',
        lines = file.split('\n').filter(l => !/^(\+\+\+|---) /.test(l)),
        side = (sign: string) =>
          lines
            .filter(l => l.startsWith(sign))
            .map(l => l.slice(1))
            .join('\n');
      for (const hit of keysIn(side('+'))) {
        added.add(hit.key);
        const old = out.get(hit.key);
        if (old) old.gone = null;
        else out.set(hit.key, { hit, since: from, gone: null, file: path });
      }
      for (const { key } of keysIn(side('-'))) taken.add(key);
    }
    // A line that was only edited, or moved to another file, still has it.
    for (const key of taken)
      if (!added.has(key)) {
        const old = out.get(key);
        if (old) old.gone ??= from;
      }
  }

  /** The keys in the files of a commit. */
  async #code(sha: string): Promise<{ hit: Hit; file: string }[]> {
    const { stdout } = await this.#repo
      .git('grep', '-I', '-l', '-z', '-E', '-e', HINT, sha, '--', '.', ...LOCKS)
      .catch((e: { code?: number }) => {
        if (e.code === 1) return { stdout: '' };
        throw e;
      });
    const out: { hit: Hit; file: string }[] = [];
    for (const file of stdout
      .split('\0')
      .filter(Boolean)
      .map(f => f.slice(sha.length + 1)))
      for (const hit of keysIn((await this.#repo.text(sha, file)).slice(0, FILE))) out.push({ hit, file });
    return out;
  }
  /** The same for work that is not in the app yet. */
  async #branches(head: string): Promise<{ hit: Hit; file: string; branch: string }[]> {
    const { stdout } = await this.#repo.git(
        'for-each-ref',
        '--sort=-committerdate',
        '--count=40',
        '--format=%(objectname) %(refname:lstrip=2)',
        'refs/heads'
      ),
      tips = stdout
        .split('\n')
        .filter(Boolean)
        .map(l => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)] as const)
        .filter(([sha, name]) => sha !== head && name !== this.#project.branch),
      out: { hit: Hit; file: string; branch: string }[] = [];
    for (const [sha, branch] of tips) {
      if (this.#end.signal.aborted) break;
      out.push(...(await this.#code(sha)).map(h => ({ ...h, branch })));
    }
    return out;
  }

  async #settings(head: string): Promise<Report['settings']> {
    const files = [...(await this.#repo.files(head)).keys()].filter(
        p => SETTINGS.test(p) && !p.includes('node_modules/')
      ),
      out: Report['settings'] = [];
    for (const file of files) {
      const names = (await this.#repo.text(head, file)).split(/\r?\n/).flatMap(l => {
        const [, name, value = ''] = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(l) ?? [];
        return name &&
          isSecret(
            name,
            value
              .trim()
              .replace(/^(["'])(.*?)\1.*$/, '$2')
              .replace(/\s+#.*$/, '')
          )
          ? [name]
          : [];
      });
      if (!names.length) continue;
      const { stdout } = await this.#repo.git(
          'log',
          '--diff-filter=A',
          '--format=%H%x00%cI%x00%s',
          '-1',
          head,
          '--',
          file
        ),
        [sha = '', date = '', title = ''] = stdout.trim().split('\0');
      out.push({ file, names, since: sha ? { sha, date, title } : null });
    }
    return out;
  }

  /** What a browser gets from the version on this computer. */
  async #here(): Promise<{ hit: Hit; file: string }[]> {
    const { newest } = this.#album;
    if (!newest) return [];
    return (
      await this.#follow(new URL(`http://app.invalid${this.#project.base}`), async (url, first) => {
        const got = await this.#source.read(newest, url.pathname, first);
        return got && /html|javascript|json|text\/plain/.test(got.type) ? got.body.toString('utf8') : null;
      })
    ).hits;
  }
  /** What a browser gets from the website itself. */
  async #there(): Promise<{ online: string | null; folder: URL | null; hits: { hit: Hit; file: string }[] }> {
    const address = await this.#address().catch(() => null);
    if (!address) return { online: null, folder: null, hits: [] };
    // Many addresses only lead to another one, such as the same with a lock or without "www".
    const first = await this.#ask(new URL(address), null);
    if (!first) throw new Error('It did not answer.');
    const home = new URL('./', first.at),
      { hits } = await this.#follow(first.at, async url =>
        url.href === first.at.href ? first.text : ((await this.#ask(url, home))?.text ?? null)
      );
    return { online: first.at.href, folder: home, hits };
  }
  /** Asks for one file on the web, and only where everybody can. Whoever wrote the app may have put any address
   * in it, also one that leads into somebody's home. With `home`, it has to stay on that website. */
  async #ask(url: URL, home: URL | null): Promise<{ text: string; at: URL } | null> {
    for (let at = url, hop = 0; hop < 6; hop++) {
      if (at.username || at.password || (home && at.origin !== home.origin)) return null;
      const got = await this.#get(at.href, {
          signal: AbortSignal.any([this.#end.signal, AbortSignal.timeout(15_000)]),
          outside: true,
          most: FILE
        }),
        next = onward(got);
      if (next) {
        at = new URL(next);
        continue;
      }
      return got.status === 200 && /html|javascript|ecmascript|json|text\/plain/.test(got.headers['content-type'] ?? '')
        ? { text: got.body.toString('utf8'), at }
        : null;
    }
    return null;
  }
  /** Reads a page, its scripts, and the scripts that those load when they are needed. */
  async #follow(
    home: URL,
    read: (url: URL, first: boolean) => Promise<string | null>
  ): Promise<{ hits: { hit: Hit; file: string }[] }> {
    const hits: { hit: Hit; file: string }[] = [],
      queue = [home],
      known = new Set([home.href]),
      until = Date.now() + LONG;
    let weight = 0;
    // A few at the same time. One that does not answer keeps nobody else from being read.
    for (let i = 0; i < queue.length && i < 80 && weight < HEAVY && Date.now() < until && !this.#end.signal.aborted;) {
      const some = queue.slice(i, i + (i ? 6 : 1)),
        texts = await Promise.all(some.map((url, n) => read(url, i + n === 0).catch(() => null)));
      for (const [n, text] of texts.entries()) {
        const at = some[n]!;
        if (text === null) continue;
        weight += text.length;
        for (const hit of keysIn(text))
          hits.push({ hit, file: i + n ? decode(at.pathname.slice(1)) : 'the page itself' });
        for (const [, url] of text.matchAll(/["'`(=]\s*((?:https?:\/)?[\w./~%@+-]*\.m?js)(?:\?[^"'`)\s>]*)?["'`)\s>]/g))
          for (const base of [at, home]) {
            if (!URL.canParse(url!, base)) continue;
            const next = new URL(url!, base);
            if (next.origin === home.origin && !known.has(next.href)) {
              known.add(next.href);
              queue.push(next);
            }
          }
      }
      i += some.length;
    }
    return { hits };
  }
}
type Seen = { hit: Hit; since: Origin; gone: Origin | null; file: string };
const decode = (path: string) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/** One entry for each part of the app, with the worst that is known about it. */
function gather(all: Hole[], pulls: Pull[]): Part[] {
  const rank = (level: string) => {
      const at = RANK.indexOf(level);
      return at < 0 ? RANK.length : at;
    },
    groups = Map.groupBy(all, h => h.name);
  return [...groups]
    .map(([name, some]): Part => {
      const [worst] = some.toSorted((a, b) => Number(a.making) - Number(b.making) || rank(a.level) - rank(b.level)) as [
          Hole,
          ...Hole[]
        ],
        short = name.split('/').at(-1)!.toLowerCase();
      const pull = pulls.find(
        p =>
          p.own &&
          p.branch.startsWith('dependabot/') &&
          new RegExp(`(^|[/-])${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(-|$)`).test(
            p.branch.toLowerCase().split('/').slice(2).join('/')
          )
      );
      const making = some.every(h => h.making),
        fixed =
          some
            .map(h => h.fixed)
            .filter(v => v !== null)
            .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0] ?? null;
      return {
        name,
        level: worst.level,
        loud: !making && rank(worst.level) < 2,
        what: worst.what,
        fixed: some.some(h => h.fixed === null) ? null : fixed,
        url: worst.url,
        making,
        more: some.length - 1,
        pull: pull ? { number: pull.number, title: pull.title } : null
      };
    })
    .sort(
      (a, b) => Number(a.making) - Number(b.making) || rank(a.level) - rank(b.level) || a.name.localeCompare(b.name)
    );
}

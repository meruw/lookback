// Changes made by hand: other words, another picture, a better name in the tab. People point at a thing,
// and Lookback finds the place in the code where it comes from, changes only that, and takes a picture of
// the result. Only when the picture shows what was asked for, it is offered to be kept.
import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { Script } from 'node:vm';
import type { Card } from './card.ts';
import { pair, clip, type Box, type Item, type Page } from './diff.ts';
import type { Project } from './github.ts';
import type { Repo } from './repo.ts';
import type { Source } from './source.ts';
import type { Album } from './timeline.ts';
import { quiet } from './restore.ts';
import { Refusal } from './turn.ts';

export type File = { path: string; data: Buffer };
/** What could be written, and how to know from the pictures that it was the right place. */
export type Attempt = {
  files: File[];
  /** Whether the thing that was meant is as people asked. */ right: (view: number) => boolean | Promise<boolean>;
};
export type Plan = {
  tries: Attempt[];
  message: string;
  /** What to say when no place was the right one. */ otherwise: string;
  /** What people should know before they say yes. */ careful?: string;
};

type Range = [from: number, to: number];
/** Where the words of a thing are written. Every word has its own place, because there may be tags in between.
 * `cores` are the words without what stands around them, such as the dot at the end of "terms." */
export type Place = {
  path: string;
  words: Range[];
  cores: Range[];
  /** How sure it is that people see this one. */ rank: number;
  /** The code decides something with it, as in `tab === 'Prices'`. */
  decides: boolean;
};

const PROSE = /\.(html?|xhtml|vue|svelte|astro|hbs|handlebars|mustache|ejs|njk|liquid|mdx?|markdown)$/i,
  CODE = /\.([cm]?[jt]sx?|json|jsonc|json5|ya?ml|toml)$/i,
  SCRIPT = /\.[cm]?[jt]sx?$/i;
/** Files that a tool wrote, or that no visitor ever sees. */
const ASIDE =
  /(^|\/)(node_modules|\.next|\.nuxt|\.svelte-kit|\.output|coverage|__tests__|__mocks__|__snapshots__|e2e|cypress|\.storybook|\.github|\.vscode)\/|\.(test|spec|stories|d)\.\w+$|\.min\.\w+$|\.map$|(^|\/)(package(-lock)?|composer|tsconfig[\w.]*|components|vercel|turbo|manifest-lock)\.json$|(^|\/)(pnpm-lock|pnpm-workspace)\.yaml$|(^|\/)(README|LICENSE|CHANGELOG|CONTRIBUTING|AGENTS|CLAUDE|GEMINI)(\.\w+)*$/i;
const BUILT = /(^|\/)(dist|build|out|_site|www)\//;
const MOST = 12,
  LONGEST = 1500,
  /** Names of things are cut after this many letters. */ CUT = 300;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
/** Letters that have a name in HTML. */
const NAMED: Record<string, string> = {
  '&': 'amp',
  '<': 'lt',
  '>': 'gt',
  '"': 'quot',
  '–': 'ndash',
  '—': 'mdash',
  '…': 'hellip',
  '©': 'copy',
  '®': 'reg',
  '™': 'trade',
  '€': 'euro',
  '£': 'pound',
  '¥': 'yen',
  '°': 'deg',
  '·': 'middot',
  '•': 'bull',
  '×': 'times',
  '→': 'rarr',
  '←': 'larr',
  '↑': 'uarr',
  '↓': 'darr',
  '«': 'laquo',
  '»': 'raquo',
  '¿': 'iquest',
  '¡': 'iexcl',
  '’': 'rsquo',
  '‘': 'lsquo',
  '”': 'rdquo',
  '“': 'ldquo',
  ß: 'szlig',
  æ: 'aelig',
  Æ: 'AElig',
  ø: 'oslash',
  Ø: 'Oslash',
  å: 'aring',
  Å: 'Aring',
  ç: 'ccedil',
  Ç: 'Ccedil',
  ...Object.fromEntries(
    [
      ['acute', '\u0301', 'aeiouyAEIOUY'],
      ['grave', '\u0300', 'aeiouAEIOU'],
      ['circ', '\u0302', 'aeiouAEIOU'],
      ['uml', '\u0308', 'aeiouyAEIOU'],
      ['tilde', '\u0303', 'anoANO']
    ].flatMap(([name, mark, letters]) => [...letters!].map(c => [`${c}${mark}`.normalize('NFC'), `${c}${name}`]))
  )
};
const NAMES = new Map(
  Object.entries({ ...Object.fromEntries(Object.entries(NAMED).map(([c, n]) => [n, c])), apos: "'", nbsp: ' ' })
);
/** The many ways to write one letter in code. */
function letter(c: string): string {
  if (/[A-Za-z0-9]/.test(c)) return c;
  const code = c.codePointAt(0)!,
    numbers = (n: number) => `&#(?:0*${n}|[xX]0*${n.toString(16)});`;
  if (/['’‘]/.test(c)) return `(?:\\\\?['’‘]|${numbers(39)}|${numbers(8217)}|&(?:apos|[rl]squo);)`;
  if (/["“”]/.test(c)) return `(?:\\\\?["“”]|${numbers(34)}|&(?:quot|[rl]dquo);)`;
  const ways = [
    escape(c),
    numbers(code),
    ...(NAMED[c] ? [`&${NAMED[c]};`] : []),
    ...(code > 126 ? [`\\\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`] : []),
    ...(c === '…' ? ['\\.\\.\\.'] : [])
  ];
  return `(?:${ways.join('|')})`;
}
const TAG = '</?[a-zA-Z][^<>]{0,400}>';
/** What may be between two words: spaces, a new line, or tags that only change how they look. */
const GAP = `(?:\\s|&nbsp;|&#160;|\\\\n|\\{["'\`]\\s*["'\`]\\}|${TAG}|\\{/\\*[^*]*\\*/\\}|<!--(?:[^-]|-(?!->)){0,200}-->)+`;
const split = (s: string) => s.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
/** A word without what stands around it. Of "(terms)." that is "terms". A sign alone is all there is. */
function core(word: string): [before: string, word: string, after: string] {
  const [, before = '', inner = '', after = ''] = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su.exec(word) ?? [];
  return inner ? [before, inner, after] : ['', word, ''];
}

/** Functions that show what they are given. What any other one gets may be a name that only the code knows. */
const SHOWS =
  /^(t|\$t|_|__|tr|i18n|gettext|translate|msg|alert|confirm|prompt|write|writeln|createTextNode|append|prepend|before|after|text|html|toast|success|error|info|warning|warn|message|notify|say|title|label|String)$/;
/** Every place in a file where these words are, as people see them or in capitals that a style makes. */
export function find(path: string, text: string, wanted: string): Place[] {
  const words = split(wanted);
  if (!words.length) return [];
  // A tag may end before the dot: "Read our <a>terms</a>."
  const spell = (s: string) => [...s].map(letter).join(''),
    all: Place[] = [],
    search = new RegExp(
      words
        .map(w => {
          const [a, b, c] = core(w);
          return `(${a && `${spell(a)}(?:${TAG})*`}(${spell(b)})${c && `(?:${TAG})*${spell(c)}`})`;
        })
        .join(GAP),
      'gdi'
    );
  const markup = PROSE.test(path),
    config = /\.(ya?ml|toml)$/i.test(path);
  for (let m = search.exec(text); m; m = search.exec(text)) {
    const ranges = m.indices!.slice(1) as Range[],
      places = ranges.filter((_, i) => i % 2 === 0),
      cores = ranges.filter((_, i) => i % 2 === 1),
      from = places[0]![0],
      to = places.at(-1)![1];
    search.lastIndex = from + 1;
    const before = text.slice(Math.max(0, from - 300), from),
      after = text.slice(to, to + 80),
      line = before.slice(before.lastIndexOf('\n') + 1);
    // Part of a longer word is another word.
    if (
      (/[\p{L}\p{N}_]$/u.test(before) && /^[\p{L}\p{N}]/u.test(wanted)) ||
      (/^[\p{L}\p{N}_]/u.test(after) && /[\p{L}\p{N}]$/u.test(wanted))
    )
      continue;
    // Notes about the code, and names of things in it, are not what people read.
    const far = text.slice(Math.max(0, from - 4000), from);
    if (
      (!markup && (/(^|\s)\/\/[^\n"'`]*$/.test(line) || far.lastIndexOf('/*') > far.lastIndexOf('*/'))) ||
      (config && /(^|\s)#[^"']*$/.test(line)) ||
      far.lastIndexOf('<!--') > far.lastIndexOf('-->')
    )
      continue;
    if (
      /(\b(class|className|id|href|src|key|htmlFor|for|type|name|rel|data-[\w-]+|variant|icon|slug)\s*=\s*\{?|\b(class|className|id|href|src|key|type|slug|icon|variant|path|route|url)["']?\s*:|\b(import|from|require)\s*\(?)\s*["'`]$/.test(
        before
      ) ||
      (/^["'`]\s*:/.test(after) && /["'`]$/.test(before))
    )
      continue;
    // Compared with something, looked up, sent, or given to code that does who knows what with it.
    const [, called] = /([\w$]+)\(\s*["'`]$/.exec(before) ?? [],
      decides =
        /([=!]==?|\bcase)\s*["'`]$|[\w$\])]\[\s*["'`]$|\b(value|defaultValue|defaultChecked|on\w+)\s*=\s*\{?\s*["'`]$|\bvalue["']?\s*:\s*["'`]$/.test(
          before
        ) ||
        /^["'`]\s*[=!]==?/.test(after) ||
        (called !== undefined && !SHOWS.test(called));
    const open =
        /(["'`>}]|^|\n)\s*$/.test(before) ||
        (markup && /\n\s*([-*#>|]|\d+\.)*\s*$/.test(before)) ||
        (/:\s+$/.test(before) && /\.(ya?ml|mdx?)$/i.test(path)),
      shut = /^\s*(["'`<{]|$|\r?\n)/.test(after),
      exact = text.slice(from, to).replace(/\s+/g, ' ') === wanted.replace(/\s+/g, ' ');
    all.push({
      path,
      words: places,
      cores,
      decides,
      rank: decides ? 0 : (open ? 2 : 0) + (shut ? 2 : 0) + (exact ? 1 : 0)
    });
  }
  return all;
}

const UNSAFE =
  'This text has signs that mean something else in the code there, such as { } < > \\ or a colon. Leave them out.';
/** Curved quotes instead of straight ones, for those that the code would take for its own. */
const curved = (s: string, only = /./) =>
  (
    [
      [/(^|[\s([{])"/g, '$1“', '"'],
      [/"/g, '”', '"'],
      [/(^|[\s([{])'/g, '$1‘', "'"],
      [/'/g, '’', "'"],
      [/`/g, '’', '`']
    ] as const
  ).reduce((t, [from, to, sign]) => (only.test(sign) ? t.replace(from, to) : t), s);
const odd = (text: string, sign: string) => (text.replace(/\\./g, '').split(sign).length - 1) % 2 === 1;
/** The new words as they have to be written at this place. Straight quotes become curved ones where the code
 * uses straight ones for itself. */
export function write(words: string, path: string, text: string, at: number, whole: number): string {
  const html = words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const start = text.slice(0, whole).trimEnd().at(-1) ?? '',
    before = text.slice(0, at);
  if (/\.json[c5]?$/i.test(path)) return JSON.stringify(start === "'" ? curved(words, /'/) : words).slice(1, -1);
  // Some pages begin with a part that is code, or a list of settings.
  const front = /^\uFEFF?---\r?\n/.test(text) && text.indexOf('\n---', 4) > at,
    inside = before.lastIndexOf('<script') > before.lastIndexOf('</script') && !/<script[^>]*$/.test(before),
    script = PROSE.test(path) && (inside || (front && /\.astro$/i.test(path))),
    list = /\.(ya?ml|toml)$/i.test(path) || (front && !script);
  if (PROSE.test(path) && !script && !list) {
    if (/\.html?$/i.test(path))
      return before.lastIndexOf('<') > before.lastIndexOf('>')
        ? html.replace(/"/g, '&quot;').replace(/'/g, '&#39;')
        : html;
    if (/[{}]/.test(words)) throw new Refusal(UNSAFE);
    // Inside of a tag, or of a piece of code in the page, a quote would end what is written there.
    return before.lastIndexOf('<') > before.lastIndexOf('>') || /["'`]/.test(start) ? curved(html) : html;
  }
  if (/\\/.test(words)) throw new Refusal(UNSAFE);
  const code = inside && script ? before.slice(before.lastIndexOf('<script')) : before,
    line = code.slice(code.lastIndexOf('\n') + 1);
  if ((script || SCRIPT.test(path)) && (start === '>' || start === '}')) {
    // Tags may also be written inside of a string, and then a quote would end that. A curved one never does.
    const around = ["'", '"'].filter(q => odd(line, q)),
      template = odd(code, '`');
    if (template && /\$\{/.test(words)) throw new Refusal(UNSAFE);
    // After a value that is put into a text, there are only words.
    if (template && start === '}') return curved(words, /`/);
    return curved(
      html.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;'),
      new RegExp(`^[${[...around, ...(template ? ['`'] : [])].join('')}]$`.replace('[]', '(?!)'))
    );
  }
  if (/["'`]/.test(start)) {
    if (start === '`' && /\$\{/.test(words)) throw new Refusal(UNSAFE);
    return curved(words, new RegExp(start));
  }
  if (
    /[{}<>]/.test(words) ||
    (list && /: |:$|^[-?!&*%@|>]| #|^(yes|no|on|off|true|false|null|~|[\d.,+-]+)$/i.test(words))
  )
    throw new Refusal(UNSAFE);
  return curved(words);
}

/** Where two texts begin and end to be the same, in words. */
function differ(old: string[], now: string[]): [from: number, left: number] {
  let a = 0,
    b = 0;
  while (a < old.length && a < now.length && old[a] === now[a]) a++;
  while (b < old.length - a && b < now.length - a && old.at(-1 - b) === now.at(-1 - b)) b++;
  return [a, b];
}
/** The file with other words at this place. Only what is different is touched, so what is bold stays bold. */
export function reword(text: string, place: Place, was: string, wanted: string): string {
  const old = split(was),
    now = split(wanted),
    { words, cores, path } = place,
    [a, b] = differ(old, now),
    fresh = now.slice(a, now.length - b);
  const gone = old.length - a - b,
    put = (from: number, to: number, what: string) => text.slice(0, from) + what + text.slice(to),
    as = (what: string, at: number) => write(what, path, text, at, words[0]![0]);
  if (!gone) {
    if (!fresh.length) throw new Refusal('It says that already.');
    if (!a) return put(words[0]![0], words[0]![0], `${as(fresh.join(' '), words[0]![0])} `);
    // Where the space is, so that a new word next to something bold is not bold too.
    const last = words[a - 1]![1],
      space =
        a < words.length
          ? text
              .slice(last, words[a]![0])
              .replace(/<[^<>]*>|\{[^{}]*\}/g, t => '.'.repeat(t.length))
              .search(/\s/)
          : 0,
      at = last + Math.max(0, space);
    return put(at, at, ` ${as(fresh.join(' '), at)}`);
  }
  let from = words[a]![0],
    to = words[a + gone - 1]![1];
  if (fresh.length) {
    // The dot after a link stays outside of it.
    const first = core(old[a]!),
      start = core(fresh[0]!),
      last = core(old[a + gone - 1]!),
      end = core(fresh.at(-1)!);
    if (first[0] && first[0] === start[0]) {
      from = cores[a]![0];
      fresh[0] = fresh[0]!.slice(first[0].length);
    }
    if (last[2] && last[2] === end[2]) {
      to = cores[a + gone - 1]![1];
      fresh.push(fresh.pop()!.slice(0, -last[2].length));
    }
  }
  if (/[<>]|\{/.test(text.slice(from, to).replace(/&#?\w+;/g, '')))
    throw new Refusal(
      'A part of these words looks different from the rest, for example because it is bold. Change the words before it or after it one at a time.'
    );
  if (fresh.length) return put(from, to, as(fresh.join(' '), from));
  if (a + gone < old.length) {
    const next = words[a + gone]![0];
    return /^\s*$/.test(text.slice(to, next)) ? put(from, next, '') : put(from, to, '');
  }
  if (a) {
    const last = words[a - 1]![1];
    return /^\s*$/.test(text.slice(last, from)) ? put(last, to, '') : put(from, to, '');
  }
  throw new Refusal('Write something, or ask for it to be taken away.');
}

const decode = (s: string) =>
  s
    .replace(new RegExp(TAG, 'g'), '')
    .replace(/&(\w+);/g, (all, n: string) => NAMES.get(n) ?? all)
    .replace(/&#(?:(\d+)|[xX]([0-9a-f]+));/gi, (_, n: string | undefined, hex: string) =>
      String.fromCodePoint(n ? Number(n) : parseInt(hex, 16))
    )
    .replace(/\\u([0-9a-f]{4})/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/\\(['"`])/g, '$1');
/** What the words of a place look like without code. */
const spoken = (text: string, place: Place) => place.words.map(([from, to]) => decode(text.slice(from, to))).join(' ');

/** Whether a script can still be read. Nobody would notice in a picture when one of another page cannot. */
function sound(path: string, before: string, after: string): boolean {
  if (!/\.c?js$/i.test(path)) return true;
  const reads = (text: string) => {
    try {
      new Script(text);
      return true;
    } catch {
      return false;
    }
  };
  // Modules are more than this can read, and then nothing is known.
  return !reads(before) || reads(after);
}

const even = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const FORMS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif'
};
/** What kind of picture this is, from its first bytes. */
export function form(data: Buffer): string | null {
  const head = data.subarray(0, 12).toString('latin1');
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  if (/^....ftypavi[fs]/s.test(head)) return 'image/avif';
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(
    data.subarray(0, 4000).toString('utf8')
  )
    ? 'image/svg+xml'
    : null;
}

/** The thing that people pointed at, as far as Lookback can change it. */
export type Subject =
  | { kind: 'words'; words: string; places: number; /** Whether only the beginning of it is known. */ long: boolean }
  | {
      kind: 'picture';
      path: string;
      type: string;
      width: number;
      height: number;
      places: number;
      /** Whether sharper screens get another file. */ sets: boolean;
    };
type Found = { place: Place; text: string };
const said = (item: Item) => item.shown ?? item.name;

export class Editor {
  readonly #project: Project;
  readonly #repo: Repo;
  readonly #source: Source;
  readonly #album: Album;
  constructor(parts: { project: Project; repo: Repo; source: Source; album: Album }) {
    this.#project = parts.project;
    this.#repo = parts.repo;
    this.#source = parts.source;
    this.#album = parts.album;
  }

  get #head() {
    return this.#project.commits.at(-1)!.sha;
  }
  /** The version on screen that is the newest one. Commits after it changed nothing that people see. */
  #thing(view: number, box: Box): { item: Item; page: Page } {
    const last = this.#album.timeline.versions.at(-1),
      page = last && this.#album.page(last.sha, view),
      item = last && this.#album.itemAt(last.sha, view, box);
    if (!page || !item) throw new Refusal('Lookback does not see that in your app of now. Click on it again.');
    return { item, page };
  }

  readonly #texts = new Map<string, Promise<string | null>>();
  /** Files that have a word in them. */
  readonly #having = new Map<string, Promise<string[]>>();
  /** A file as text, or nothing when it is something else. */
  async #text(sha: string, path: string): Promise<string | null> {
    const id = (await this.#repo.files(sha)).get(path)!;
    let text = this.#texts.get(id);
    if (!text)
      this.#texts.set(
        id,
        (text = this.#repo.bytes(sha, path).then(data => {
          const t = data.toString('utf8');
          return data.length < 2_000_000 && !t.includes('\0') && Buffer.from(t).equals(data) ? t : null;
        }))
      );
    return text;
  }

  /** Every place where these words are written for people, the likeliest first. */
  async #places(wanted: string): Promise<Found[]> {
    const sha = this.#head,
      ready = await this.#source.ready(sha),
      { folder } = this.#project;
    // The longest plain word finds the files, and then every one is read.
    const word = (wanted.match(/[A-Za-z0-9]{2,}/g) ?? split(wanted)).sort((a, b) => b.length - a.length)[0];
    if (!word) return [];
    const key = `${sha} ${word.toLowerCase()}`,
      known = this.#having.get(key) ?? this.#repo.grep(sha, word);
    this.#having.set(key, known);
    const some = (await known).filter(p => (PROSE.test(p) || CODE.test(p)) && !ASIDE.test(p)).slice(0, 400),
      own = (p: string) => (ready ? !folder || p.startsWith(`${folder}/`) : !BUILT.test(p)),
      found: Found[] = [],
      origins: Found[] = [];
    for (const path of some) {
      const text = await this.#text(sha, path);
      if (text !== null)
        (own(path) ? found : origins).push(...find(path, text, wanted).map(place => ({ place, text })));
    }
    // A website in a folder may be made from other files, and then the next build brings the old words back.
    if (
      ready &&
      folder &&
      found.length &&
      origins.some(o => o.place.rank >= 4 && !BUILT.test(o.place.path)) &&
      [...(await this.#repo.files(sha)).keys()].some(p => /(^|\/)package\.json$/.test(p))
    )
      throw new Refusal(
        `Your website in “${folder}” is made from other files of the project, and these words are there too. A change here would be lost with the next build. Ask for a change instead.`
      );
    const best = Math.max(0, ...found.map(f => f.place.rank));
    // Where the words stand alone somewhere, a longer sentence that has them too is something else.
    return found
      .filter(f => best < 4 || f.place.rank >= 4 || f.place.decides)
      .sort(
        (a, b) =>
          b.place.rank - a.place.rank ||
          a.place.path.localeCompare(b.place.path) ||
          a.place.words[0]![0] - b.place.words[0]![0]
      );
  }
  /** Those that people see, and whether the code also decides something with the same words. */
  async #seen(wanted: string): Promise<{ found: Found[]; decides: boolean }> {
    const all = await this.#places(wanted),
      found = all.filter(f => !f.place.decides);
    return found.length
      ? {
          found,
          decides: all.some(f => f.place.decides && spoken(f.text, f.place) === spoken(found[0]!.text, found[0]!.place))
        }
      : { found: all, decides: all.length > 0 };
  }
  /** Places that say exactly the same, for a change everywhere. */
  #same(found: Found[]): Found[] {
    const [first] = found;
    return first
      ? found.filter(f => f.place.rank >= 4 && spoken(f.text, f.place) === spoken(first.text, first.place))
      : [];
  }

  /** Every place where a part of these words is written alone, because the app puts them together: "This made me"
   * and "think of you". A part has to have everything between two words, by their number, and the longest comes first. */
  async #parts(wanted: string, from: number, to: number): Promise<(Found & { from: number; to: number })[]> {
    const words = split(wanted),
      found: (Found & { from: number; to: number })[] = [];
    if (words.length > 14) return [];
    for (let long = words.length - 1; long >= Math.max(1, to - from) && found.length < MOST; long--) {
      for (let first = Math.max(0, to - long); first <= from && first + long <= words.length; first++) {
        const part = words.slice(first, first + long).join(' ');
        // One short word alone is everywhere.
        if (part.replace(/[^\p{L}\p{N}]/gu, '').length < 4) continue;
        for (const f of await this.#places(part))
          if (f.place.rank >= 4) found.push({ ...f, from: first, to: first + long });
      }
    }
    return found.slice(0, MOST);
  }
  /** Whether every word belongs to a part that is written alone. */
  async #split(wanted: string): Promise<boolean> {
    const words = split(wanted),
      n = words.length;
    if (n < 2 || n > 14) return false;
    for (let at = 0; at < n;) {
      const [part] = await this.#parts(wanted, at, at + 1),
        end = part && part.from <= at ? part.to : at;
      if (end <= at) return false;
      at = end;
    }
    return true;
  }
  /** Names are cut after some letters, and then the last word may not be whole. */
  #known(name: string): { words: string; long: boolean } {
    const long = name.length >= CUT;
    return { words: long ? split(name).slice(0, -1).join(' ') : split(name).join(' '), long };
  }

  /** What can be changed about a thing, before anybody changes it. */
  async ask(view: number, box: Box): Promise<Subject> {
    const { item } = this.#thing(view, box);
    if (item.kind === 'picture') {
      const { data, all } = await this.#picture(item),
        path = all[0]!,
        type = FORMS[extname(path).toLowerCase()];
      if (!type) throw new Refusal('This is no kind of picture that Lookback can replace.');
      return { kind: 'picture', path, type, ...size(data), places: all.length, sets: item.sets === true };
    }
    if (!said(item))
      throw new Refusal(
        'There are no words to see here, only a description for people who listen to the page. Ask for a change instead.'
      );
    const { words, long } = this.#known(said(item)),
      { found } = await this.#seen(words),
      [first] = found;
    // When the app puts it together, a part of it may still be written somewhere.
    if (!first) {
      if (await this.#split(words)) return { kind: 'words', words, places: 1, long };
      throw new Refusal(NOWHERE);
    }
    return {
      kind: 'words',
      words: spoken(first.text, first.place),
      places: Math.max(1, this.#same(found).length),
      long
    };
  }

  /** Other words for a thing. Without `all`, only this one gets them, also when others say the same. */
  async words(view: number, box: Box, wanted: string, all: boolean): Promise<Plan> {
    const { item, page } = this.#thing(view, box),
      now = split(wanted).join(' ');
    if (!said(item)) throw new Refusal('There are no words to see here. Ask for a change instead.');
    if (!now) throw new Refusal('Write something, or ask for it to be taken away.');
    if (now.length > LONGEST) throw new Refusal('That is too long for one text.');
    const { words, long } = this.#known(said(item)),
      { found, decides } = await this.#seen(words);
    if (!found.length) return this.#piece(item, page, words, now);
    const was = spoken(found[0]!.text, found[0]!.place),
      right = this.#says(item, page, was, now, long, all);
    if (now === was) throw new Refusal('It says that already.');
    // Two of the same on a page are often written one after the other in the code as well.
    const turn = found.length > 1 ? page.items.filter(i => said(i) === said(item)).indexOf(item) : 0,
      order = turn > 0 && turn < found.length ? [found[turn]!, ...found.filter((_, i) => i !== turn)] : found;
    const change = (some: Found[]): Attempt => {
      // From the end to the beginning, so that the places before stay where they are.
      const files = new Map<string, { before: string; after: string }>();
      for (const { place, text } of some.toSorted((a, b) => b.place.words[0]![0] - a.place.words[0]![0])) {
        const one = files.get(place.path) ?? { before: text, after: text };
        one.after = reword(one.after, place, spoken(text, place), now);
        files.set(place.path, one);
      }
      for (const [path, { before, after }] of files)
        if (!sound(path, before, after))
          throw new Refusal('With these words, the code could no longer be read. Leave out quotes and other signs.');
      return { files: [...files].map(([path, { after }]) => ({ path, data: Buffer.from(after) })), right };
    };
    const tries: Attempt[] = [];
    let no: Error | null = null;
    for (const some of all ? [this.#same(found)] : order.slice(0, MOST).map(f => [f]))
      try {
        if (some.length) tries.push(change(some));
      } catch (e) {
        no = e as Error;
      }
    if (!tries.length) {
      if (no) throw no;
      throw new Refusal(NOWHERE);
    }
    return {
      tries,
      message: titled(was, now),
      otherwise: `Lookback changed ${tries.length === 1 ? 'the place' : `each of the ${tries.length} places`} where these words are written, and none of them is the one people see here. They may come from somewhere else. Ask for a change instead.`,
      ...(decides && {
        careful:
          'The code also uses these words to decide something, such as which part of the page to show. Open the app and try it before you keep this.'
      })
    };
  }
  /** Changes only the part that is different, where the app puts the words together. */
  async #piece(item: Item, page: Page, words: string, now: string): Promise<Plan> {
    const old = split(words),
      fresh = split(now),
      [a, b] = differ(old, fresh);
    if (a === old.length && a === fresh.length) throw new Refusal('It says that already.');
    // New words between two others belong to the one before them or to the one after.
    const to = old.length - b,
      around =
        to > a
          ? [[a, to]]
          : [
              [a - 1, a],
              [a, a + 1]
            ].filter(([f, t]) => f! >= 0 && t! <= old.length);
    const found = (await Promise.all(around.map(([f, t]) => this.#parts(words, f!, t!)))).flat(),
      right = this.#says(item, page, words, now, false, false),
      tries: Attempt[] = [];
    for (const f of found) {
      const next = fresh.slice(f.from, fresh.length - (old.length - f.to)).join(' ');
      if (!next) continue;
      try {
        const after = reword(f.text, f.place, spoken(f.text, f.place), next);
        if (sound(f.place.path, f.text, after))
          tries.push({ files: [{ path: f.place.path, data: Buffer.from(after) }], right });
      } catch {
        /* Another part may do. */
      }
    }
    if (!tries.length) throw new Refusal(NOWHERE);
    return { tries: tries.slice(0, MOST), message: titled(words, now), otherwise: NOWHERE };
  }
  /** Whether the thing has the new words. Of several that say the same, exactly the one that was meant has to be
   * different, or all of them: another one that changed instead is the wrong place. */
  #says(item: Item, before: Page, was: string, wanted: string, long: boolean, all: boolean): (view: number) => boolean {
    const old = said(item),
      goal = even(wanted),
      same = (name: string, to: string) =>
        long
          ? name.length >= to.length
            ? name.startsWith(to)
            : to.startsWith(name) && name.length >= CUT - 1
          : name === to;
    // A style may write everything in capitals, or the first letter of every word.
    const styled =
        even(old) !== even(was)
          ? [
              goal.toUpperCase(),
              goal.toLowerCase(),
              goal.replace(/(^|[\s(-])(\p{Ll})/gu, (_, a: string, c: string) => a + c.toUpperCase())
            ]
          : [],
      fits = (i: Item) => said(i) !== old && [goal, ...styled].some(g => same(even(said(i)), g));
    const line = (page: Page) => page.items.filter(i => i.kind === item.kind && (said(i) === old || fits(i))),
      was2 = line(before),
      at = was2.indexOf(item),
      goalLine = was2.map((i, n) => (all ? said(i) === old : n === at) || fits(i));
    return view => {
      const page = this.#after?.page(view);
      if (!page) return false;
      const now = line(page).map(fits);
      return now.length === goalLine.length && now.every((is, i) => is === goalLine[i]);
    };
  }
  /** How the app looks with the attempt that is being looked at. */
  #after: { sha: string; page: (view: number) => Page | null | undefined } | null = null;
  looking(sha: string): void {
    this.#after = { sha, page: view => this.#album.drafted(sha, view) };
  }

  /** Another name for the app, other words about it, or a picture for chats. They are not on the page, so what
   * tells whether it worked is how the page introduces itself afterwards. */
  async card(
    view: number,
    what: 'title' | 'about' | 'picture',
    wanted: string | Buffer,
    address: string | null
  ): Promise<Plan> {
    const card = this.#album.trail(view).findLast(s => !s.dark)?.page?.card,
      v = this.#album.timeline.views[view];
    if (!card || !v) throw new Refusal('Lookback does not know how this page introduces itself.');
    const sha = this.#head,
      now = typeof wanted === 'string' ? split(wanted).join(' ') : '',
      site = await this.#source.page(sha, v.page),
      right = (ok: (c: Card) => boolean) => (at: number) => {
        const after = this.#after?.page(at)?.card;
        return !!after && ok(after);
      };
    if (typeof wanted !== 'string') {
      if (!site)
        throw new Refusal(
          'This app puts its pages together from code, so Lookback cannot add the picture by itself. Ask for a change instead.'
        );
      if (!address)
        throw new Refusal(
          'Chats need the full address of the picture, and Lookback does not know where your app is. Write its address in the About box on GitHub, or in the room Online.'
        );
      const files = await this.#repo.files(sha),
        ours = card.share.picture?.url.split(/[?#]/)[0]!.split('/').at(-1),
        at = (name: string) => `${site.open ? `${site.open}/` : ''}${name}`;
      // A file that somebody uses for something else stays as it is.
      const name = [
          'share.jpg',
          'link-preview.jpg',
          ...Array.from({ length: 20 }, (_, i) => `link-preview-${i + 2}.jpg`)
        ].find(n => n === ours || !files.has(at(n)))!,
        url = new URL(name, address.replace(/\/?$/, '/')).href,
        text = await this.#text(sha, site.html);
      if (text === null) throw new Refusal('Lookback cannot read the page.');
      const { width, height } = size(wanted);
      // Every new line goes to the top, so the most important one comes last.
      let html = drop(text, [
        'twitter:image',
        'twitter:image:src',
        'og:image:secure_url',
        'og:image:type',
        'og:image:url'
      ]);
      for (const [name, value, by] of [
        ['twitter:card', 'summary_large_image', 'name'],
        ['og:image:height', String(height), 'property'],
        ['og:image:width', String(width), 'property'],
        ['og:image', url, 'property']
      ] as const)
        html = meta(html, name, value, by);
      return {
        tries: [
          {
            files: [
              { path: at(name), data: wanted },
              { path: site.html, data: Buffer.from(html) }
            ],
            right: right(
              c =>
                c.share.picture?.url === url && c.share.picture.here !== null && c.share.picture.bytes === wanted.length
            )
          }
        ],
        message: 'Add a picture for link previews\n\nMade by hand with Lookback.',
        otherwise: 'The picture did not arrive where chats look for it. Ask for a change instead.'
      };
    }
    if (!now) throw new Refusal('Write something first.');
    if (now.length > 300)
      throw new Refusal('That is too long. Google shows about 60 letters of a name and 155 of a description.');
    const was = what === 'title' ? card.tab || card.title : card.about || card.share.about,
      fits = right(c =>
        what === 'title' ? even(c.tab) === even(now) : [c.about, c.share.about].some(a => even(a) === even(now))
      ),
      message = `${what === 'title' ? `Call the page “${clip(quiet(now), 60)}”` : 'Say what the app is'}\n\nMade by hand with Lookback.`,
      otherwise = 'Something in the app writes other words there. Ask for a change instead.';
    if (now === was) throw new Refusal('It says that already.');
    if (site) {
      const text = await this.#text(sha, site.html);
      if (text === null) throw new Refusal('Lookback cannot read the page.');
      let html: string;
      if (what === 'title') {
        const code = now.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
          [top, rest] = heads(text);
        html = /<title[^>]*>[\s\S]*?<\/title>/i.test(top)
          ? top.replace(/(<title[^>]*>)[\s\S]*?(<\/title>)/i, (_, a: string, b: string) => a + code + b) + rest
          : head(text, `<title>${code}</title>`);
        for (const name of ['og:title', 'twitter:title']) if (has(html, name)) html = meta(html, name, now, 'property');
      } else {
        html = meta(text, 'description', now, 'name');
        for (const name of ['og:description', 'twitter:description'])
          if (has(html, name)) html = meta(html, name, now, 'property');
      }
      return { tries: [{ files: [{ path: site.html, data: Buffer.from(html) }], right: fits }], message, otherwise };
    }
    // Other apps keep it in their code, as "title: '…'". Without anything there, somebody has to add it.
    const found = was ? (await this.#seen(was)).found.filter(f => !PROSE.test(f.place.path)) : [],
      tries: Attempt[] = [];
    for (const { place, text } of found.slice(0, MOST))
      try {
        tries.push({
          files: [{ path: place.path, data: Buffer.from(reword(text, place, spoken(text, place), now)) }],
          right: fits
        });
      } catch {
        /* It may be written in another place too. */
      }
    if (!tries.length)
      throw new Refusal(
        was
          ? NOWHERE
          : 'This app puts its pages together from code, so Lookback cannot add this by itself. Ask for a change instead.'
      );
    return { tries: tries.slice(0, 4), message, otherwise };
  }

  /** The files a picture may come from, the likeliest first. A build gives it another name, but its content stays
   * the same. */
  async #picture(item: Item): Promise<{ data: Buffer; all: string[] }> {
    if (!item.src)
      throw new Refusal(
        'This is drawn by the app itself or comes from another website, so there is no file to replace. Ask for a change instead.'
      );
    const sha = this.#head,
      { folder, base } = this.#project,
      last = this.#album.timeline.versions.at(-1)!.sha,
      served = await this.#source.read(last, item.src, false),
      name = served && decodeURIComponent(item.src),
      files = await this.#repo.files(sha);
    if (served && name !== null) {
      // As it is published, its address says which file it is.
      if (await this.#source.ready(sha)) {
        const path = await this.#repo.where(sha, folder, base, item.src);
        if (path) return { data: served.body, all: [path] };
      }
      const print = createHash('sha1').update(`blob ${served.body.length}\0`).update(served.body).digest('hex'),
        short = (p: string) =>
          p
            .split('/')
            .at(-1)!
            .toLowerCase()
            .replace(/\.\w+$/, ''),
        sure = (p: string) =>
          `/${p}`.toLowerCase().endsWith(name.toLowerCase()) ? 2 : short(name).startsWith(short(p)) ? 1 : 0;
      const all = [...files]
        .filter(([p, id]) => id === print && !/(^|\/)node_modules\//.test(p) && !BUILT.test(p))
        .map(([p]) => p)
        .sort((a, b) => sure(b) - sure(a));
      if (all.length) return { data: served.body, all };
    }
    throw new Refusal(
      'This picture is made from another one while the app is built, so there is no file to replace. Ask for a change instead.'
    );
  }

  /** Another picture in the place of this one. */
  async picture(view: number, box: Box, data: Buffer): Promise<Plan> {
    const { item, page } = this.#thing(view, box),
      { all, data: old } = await this.#picture(item),
      type = FORMS[extname(all[0]!).toLowerCase()],
      is = form(data);
    if (!is) throw new Refusal('That file is no picture.');
    if (is !== type)
      throw new Refusal(
        `The old picture is a file of the kind ${extname(all[0]!)}, so the new one has to be the same.`
      );
    if (data.equals(old)) throw new Refusal('That is the same picture.');
    // What is sent at this place has to be the new one. A small picture may be put into the page itself.
    const right = async (v: number) => {
      const now = this.#after,
        after = now?.page(v),
        next = after && pair(page.items, after.items).pairs.find(([a]) => a === item)?.[1];
      if (!now || !next || next.kind !== 'picture') return false;
      return next.src
        ? !!(await this.#source.read(now.sha, next.src, false).catch(() => null))?.body.equals(data)
        : all.length === 1;
    };
    return {
      tries: all.slice(0, 4).map(path => ({ files: [{ path, data }], right })),
      message: `Replace the picture ${quiet(all[0]!.split('/').at(-1)!)}\n\nMade by hand with Lookback.`,
      otherwise: 'With the new picture, the app does not show it at this place. Ask for a change instead.'
    };
  }
}

const titled = (was: string, now: string) =>
  `Change “${clip(quiet(was), 60)}” to “${clip(quiet(now), 60)}”\n\nMade by hand with Lookback.`;
/** The head of a page and the rest of it. A drawing in the page may have a title of its own. */
function heads(html: string): [head: string, rest: string] {
  const end = html.search(/<\/head\s*>|<body[\s>]/i);
  return end < 0 ? [html, ''] : [html.slice(0, end), html.slice(end)];
}
/** A tag may have any sign in what it says, also the one that ends a tag. */
const META = /<meta\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const about = (tag: string, name: string) =>
  new RegExp(`\\b(?:name|property)\\s*=\\s*(?:"${escape(name)}"|'${escape(name)}'|${escape(name)}[\\s/>])`, 'i').test(
    tag
  );
const has = (html: string, name: string) => (heads(html)[0].match(META) ?? []).some(t => about(t, name));
const drop = (html: string, names: string[]) => {
  const [top, rest] = heads(html);
  return (
    top.replace(new RegExp(`[ \\t]*${META.source}[ \\t]*(\\r?\\n)?`, 'gi'), all =>
      names.some(n => about(all, n)) ? '' : all
    ) + rest
  );
};
/** Puts a line into the head of a page, below its name, with the same space in front of it. */
function head(html: string, line: string): string {
  const [top, rest] = heads(html),
    after = [/<\/title\s*>/i, /<meta\s+charset[^>]*>/i, /<head[^>]*>/i].map(r => r.exec(top)).find(m => m !== null);
  if (!after) throw new Refusal('This page has no head to write that in. Ask for a change instead.');
  const at = after.index + after[0].length,
    space = /(\r?\n[ \t]*)[^\n]*$/.exec(top.slice(0, after.index + 1))?.[1] ?? '\n';
  return top.slice(0, at) + space + line + top.slice(at) + rest;
}
/** Says something about a page: in the place where it was said before, or in a new line. */
function meta(html: string, name: string, value: string, by: 'name' | 'property'): string {
  const code = value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    [top, rest] = heads(html);
  if (!has(html, name)) return head(html, `<meta ${by}="${name}" content="${code}">`);
  let done = false;
  return (
    top.replace(META, t => {
      if (done || !about(t, name)) return t;
      done = true;
      return /\bcontent\s*=/i.test(t)
        ? t.replace(/\bcontent\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, () => `content="${code}"`)
        : t.replace(/\s*\/?>$/, () => ` content="${code}">`);
    }) + rest
  );
}

const NOWHERE =
  'These words are not written in the code as you see them here. The app may put them together from parts, or get them from somewhere else. Ask for a change instead.';

/** How large a picture is, in its own points. Nothing for those that have no size. */
export function size(data: Buffer): { width: number; height: number } {
  const type = form(data);
  if (type === 'image/png') return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (type === 'image/gif') return { width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  if (type === 'image/jpeg')
    for (let i = 2; i + 9 < data.length;) {
      if (data[i] !== 0xff) {
        i++;
        continue;
      }
      const mark = data[i + 1]!;
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
        return { width: data.readUInt16BE(i + 7), height: data.readUInt16BE(i + 5) };
      i += mark === 0xff ? 1 : (mark >= 0xd0 && mark <= 0xd8) || mark === 1 ? 2 : 2 + data.readUInt16BE(i + 2);
    }
  if (type === 'image/webp') {
    const kind = data.subarray(12, 16).toString('latin1');
    if (kind === 'VP8X') return { width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) };
    if (kind === 'VP8L') {
      const n = data.readUInt32LE(21);
      return { width: 1 + (n & 0x3fff), height: 1 + ((n >> 14) & 0x3fff) };
    }
    if (kind === 'VP8 ') return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }
  return { width: 0, height: 0 };
}

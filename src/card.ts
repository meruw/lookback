// How an app introduces itself where people meet it before they open it: in a tab, on Google, in a chat and
// on the screen of a phone. Tools fill this in with their own name, and nobody looks at it again.
import type { Page } from './diff.ts';

/** `here` is its path on the same website, when it exists there. Nobody here can tell about other ones. */
export type Sign = { url: string; here: string | null; width: number; height: number; bytes: number };
export type Card = {
  /** What the page is called in the file that is sent, and what the tab says once it runs. */ title: string;
  tab: string;
  about: string;
  icon: Sign | null;
  /** The one that phones put on their screen. */ touch: Sign | null;
  name: string;
  share: { title: string; about: string; picture: Sign | null; url: string };
  /** Whether it asks search engines to leave it out. */
  hidden: boolean;
};

/** Runs inside the page. `sent` is the page as it arrived: chats and most search engines read that, and do
 * not wait for what scripts make of it. */
export async function readCard(sent: string): Promise<Card> {
  const clean = (s: string | null | undefined, most = 300) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, most),
    raw = sent ? new DOMParser().parseFromString(sent, 'text/html') : document;
  const meta = (on: Document, ...names: string[]) => {
    for (const n of names)
      for (const m of on.querySelectorAll('meta'))
        if (
          (m.getAttribute('property') ?? m.getAttribute('name') ?? '').toLowerCase() === n &&
          m.getAttribute('content')?.trim()
        )
          return m.getAttribute('content')!.trim();
    return '';
  };
  const sign = async (url: string): Promise<Sign | null> => {
    if (!url || !URL.canParse(url, document.baseURI)) return null;
    const at = new URL(url, document.baseURI),
      out: Sign = { url: url.slice(0, 500), here: null, width: 0, height: 0, bytes: 0 };
    // An empty one only keeps the browser from asking.
    if (at.protocol === 'data:')
      return url.length < 40 ? null : { ...out, url: url.slice(0, 40), here: url.length < 60_000 ? url : '' };
    // The address of the finished website, as pictures for chats need it, is of no use here. Its path is.
    const local = new URL(`${at.pathname}${at.search}`, location.origin);
    try {
      // Whoever gets no answer at all does not know whether it is there.
      const got = await fetch(local, { credentials: 'omit' }).catch(() => null);
      if (!got) return { ...out, here: '' };
      const blob = got.ok ? await got.blob() : null;
      if (!blob || /html/.test(blob.type)) return out;
      Object.assign(out, { here: local.pathname, bytes: blob.size });
      const picture = new Image(),
        held = URL.createObjectURL(blob);
      await new Promise(done => {
        picture.onload = picture.onerror = done;
        picture.src = held;
      });
      URL.revokeObjectURL(held);
      return { ...out, width: picture.naturalWidth, height: picture.naturalHeight };
    } catch {
      return out;
    }
  };
  // Browsers take the last one that fits, and a drawing over a picture.
  const icons = [...document.querySelectorAll<HTMLLinkElement>('link[rel~=icon][href]')].filter(
      l => !l.media || matchMedia(l.media).matches
    ),
    best =
      icons.findLast(l => /svg/.test(l.type || l.getAttribute('href')!)) ??
      icons.findLast(l => /(32|48|64|96|192)x/.test(l.sizes.value)) ??
      icons.at(-1);
  const touch = document.querySelector<HTMLLinkElement>('link[rel^=apple-touch-icon][href]'),
    picture = meta(raw, 'og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src');
  const usual = best ? null : await sign('/favicon.ico');
  const robots = `${meta(raw, 'robots')} ${meta(raw, 'googlebot')}`;
  return {
    title: clean(raw.title),
    tab: clean(document.title),
    about: clean(meta(raw, 'description')),
    icon: best ? await sign(best.getAttribute('href')!) : usual?.here ? usual : null,
    touch: touch && (await sign(touch.getAttribute('href')!)),
    name: clean(meta(raw, 'og:site_name', 'apple-mobile-web-app-title', 'application-name'), 80),
    share: {
      title: clean(meta(raw, 'og:title', 'twitter:title')),
      about: clean(meta(raw, 'og:description', 'twitter:description')),
      picture: picture ? await sign(picture) : null,
      url: meta(raw, 'og:url').slice(0, 500)
    },
    hidden: /noindex|none/i.test(robots)
  };
}

export type Flaw =
  | 'title'
  | 'tool'
  | 'late'
  | 'about'
  | 'icon'
  | 'lost'
  | 'picture'
  | 'relative'
  | 'home'
  | 'gone'
  | 'heavy'
  | 'small'
  | 'hidden';
/** Something that people see and that says nothing of the app, or the wrong thing. */
export type Remark = { kind: Flaw; text: string; why: string; wish: string; loud: boolean };
type Origin = { sha: string; date: string; title: string };
type Step = { version: number; from: Origin; page: Page | null; dark?: boolean };
/** What it said before, and until when. */
export type Past = { value: string; since: Origin; version: number };
export type Shown = {
  view: number;
  name: string;
  /** The commit it was read from. */ sha: string;
  card: Card;
  address: string | null;
  remarks: (Remark & { since: Origin; version: number; always: boolean })[];
  /** Every title and every picture it had, the newest first. */
  titles: Past[];
  pictures: Past[];
};

/** What the tools that people begin with call every app. */
const TOOLS =
  /^(vite( \+ [\w.]+)*( \+ (ts|typescript))?( app)?|react app|create next app|next\.?js( app)?|webpack app|parcel( app)?|nuxt( app)?|astro( basics| description| starter.*)?|svelte(kit)?( app)?|vue( app| 3)?|welcome to \w+|ionic app|expo app|angular( app)?|gatsby( starter.*)?|remix app|new remix app|v0 app|v0 by vercel|lovable( app)?|lovable generated project|bolt( app)?|replit app|my v0 project|tanstack start( starter)?)$/i;
const EMPTY =
  /^(document|untitled( document)?|index(\.html)?|title|page title|test|app|my app|home|home ?page|new project|website|web ?site)$/i;
const ours = (url: string, address: string | null) => {
  try {
    return !!address && new URL(url).hostname.replace(/^www\./, '') === new URL(address).hostname.replace(/^www\./, '');
  } catch {
    return false;
  }
};
const machine = (url: string) => {
  try {
    return /^(localhost|127\.|0\.0\.0\.0|\[::1\]|192\.168\.|10\.)/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};
/** WhatsApp leaves out larger ones, and those that are narrower: see "Link previews" in its documentation. */
const WEIGHT = 600_000,
  WIDTH = 300;
const q = (s: string) => `“${s.length > 70 ? `${s.slice(0, 69)}…` : s}”`;

/** What is not right with it. `address` is where visitors find the app. */
export function judge(card: Card, address: string | null): Remark[] {
  const out: Remark[] = [],
    say = (kind: Flaw, loud: boolean, text: string, why: string, wish: string) => {
      out.push({ kind, text, why, wish, loud });
    },
    { title, tab, share } = card;
  const bare = (s: string) => !s || TOOLS.test(s) || EMPTY.test(s);
  if (!tab && !title)
    say(
      'title',
      true,
      'No title',
      'Tabs, bookmarks and Google show the URL instead.',
      'Add a <title> with the name of the app and what it’s for.'
    );
  else if (TOOLS.test(tab || title))
    say(
      'tool',
      true,
      `The title is ${q(tab || title)}`,
      'This is the default title of the framework.',
      `Change the page’s <title>. It’s still the default, ${q(tab || title)}. Use the name of the app and what it’s for.`
    );
  else if (EMPTY.test(tab || title))
    say(
      'title',
      true,
      `The title is ${q(tab || title)}`,
      'This is too generic to recognize in a list of tabs.',
      `Change the page’s <title>. It’s ${q(tab || title)} now. Use the name of the app and what it’s for.`
    );
  else if (bare(title) && bare(share.title))
    say(
      'late',
      false,
      `Chat apps show ${title ? q(title) : 'the URL'} as the title`,
      `The title ${q(tab)} is set by JavaScript, which chat apps don’t run.`,
      `Put the title ${q(tab)} in the HTML. It’s currently set by JavaScript, which chat apps don’t run.`
    );
  if (!card.icon) say('icon', false, 'No icon', 'The browser tab shows a default icon.', 'Add a favicon.');
  else if (card.icon.here === null && !/^https?:/.test(card.icon.url))
    say(
      'lost',
      false,
      'The icon doesn’t load',
      `${card.icon.url} doesn’t exist.`,
      `Add the missing favicon, ${card.icon.url}.`
    );
  else if (/(^|\/)(vite|react|next|vue|svelte|astro|nuxt|angular)(-?logo)?\.(svg|png|ico)$/i.test(card.icon.url))
    say(
      'tool',
      false,
      'Default icon',
      'This is the logo of the tool the app was made with.',
      `Replace the favicon, ${card.icon.url}. It’s the logo of the tool the app was made with.`
    );
  if (!card.about && !share.about)
    say(
      'about',
      false,
      'No description',
      'Google and chat apps show nothing, or random text from the page.',
      'Add a meta description: one or two sentences about what the app does and who it’s for.'
    );
  const p = share.picture;
  if (!p)
    say(
      'picture',
      false,
      'No preview image',
      'Links in chats show only text.',
      'Add a preview image (og:image), 1200 × 630 px, with its full URL.'
    );
  else if (machine(p.url))
    say(
      'home',
      true,
      'The preview image is on localhost',
      `${new URL(p.url).origin} only works on your computer.`,
      `The preview image (og:image) is ${p.url}. Use the public URL instead.`
    );
  else if (!/^(https?:)?\/\//i.test(p.url) && !p.url.startsWith('data:'))
    say(
      p.here === null ? 'gone' : 'relative',
      true,
      p.here === null ? 'The preview image doesn’t load' : 'Chat apps can’t load the preview image',
      p.here === null ? `${p.url} doesn’t exist.` : `It needs a full URL, not ${p.url}.`,
      p.here === null
        ? `The preview image (og:image), ${p.url}, doesn’t exist. Add it and use its full URL.`
        : `Use the full URL of the preview image (og:image)${address ? `, ${new URL(p.url, address).href}` : ''}. It’s ${p.url} now.`
    );
  else if (p.here === null && ours(p.url, address))
    say(
      'gone',
      true,
      'The preview image doesn’t load',
      `${p.url} doesn’t exist.`,
      `The preview image (og:image), ${p.url}, doesn’t exist. Add it.`
    );
  else if (p.bytes > WEIGHT)
    say(
      'heavy',
      false,
      `The preview image is too large: ${(p.bytes / 1e6).toFixed(1)} MB`,
      'WhatsApp only shows images under 0.6 MB.',
      `Make the preview image (og:image) smaller than 600 KB. It’s ${Math.round(p.bytes / 1000)} KB now.`
    );
  else if (p.width && p.width < WIDTH)
    say(
      'small',
      false,
      `The preview image is too small: ${p.width} px wide`,
      'Chat apps show it as a small square or not at all.',
      `Make the preview image (og:image) larger, 1200 × 630 px. It’s ${p.width} × ${p.height} now.`
    );
  if (card.hidden)
    say('hidden', false, 'Hidden from Google', 'The page has a “noindex” tag.', 'Remove "noindex" from the page.');
  return out;
}

/** Where the app is, as far as it says so itself: the address of a picture that is among its own files. */
export function claimed(cards: (Card | undefined)[]): string | null {
  for (const p of cards.map(c => c?.share.picture))
    if (p?.here && /^https:\/\//.test(p.url) && !machine(p.url)) return new URL('/', p.url).href;
  return null;
}

/** How a page introduces itself today, what is not right, and since when. */
export function introduce(steps: readonly Step[], view: number, name: string, address: string | null): Shown | null {
  const known = steps.filter(s => !s.dark),
    newest = known.at(-1),
    last = newest?.page?.card;
  if (!newest || !last) return null;
  const pages = known.filter(s => s.page?.card),
    remarks = new Map<Step, Remark[]>(pages.map(s => [s, judge(s.page!.card!, address)]));
  const past = (of: (c: Card) => string): Past[] => {
    const all: Past[] = [];
    for (const s of pages) {
      const value = of(s.page!.card!);
      if (all.at(-1)?.value !== value) all.push({ value, since: s.from, version: s.version });
    }
    return all.reverse();
  };
  return {
    view,
    name,
    sha: newest.from.sha,
    card: last,
    address,
    titles: past(c => c.tab || c.title),
    pictures: past(c => c.share.picture?.url ?? ''),
    remarks: judge(last, address)
      .map(r => {
        let first = pages.length - 1;
        while (first > 0 && remarks.get(pages[first - 1]!)!.some(o => o.kind === r.kind && o.text === r.text)) first--;
        return { ...r, since: pages[first]!.from, version: pages[first]!.version, always: first === 0 };
      })
      .sort((a, b) => Number(b.loud) - Number(a.loud))
  };
}

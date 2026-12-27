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
      'It has no name',
      'The tab, Google and every bookmark show an address instead.',
      'Give the page a title: the name of the app, and in a few words what it is for.'
    );
  else if (TOOLS.test(tab || title))
    say(
      'tool',
      true,
      `It is called ${q(tab || title)}`,
      'That is the name of the tool it was made with. Nobody can tell what it is about.',
      `Change the title of the page. It is ${q(tab || title)} now, which the tool wrote there. Use the name of the app, and in a few words what it is for.`
    );
  else if (EMPTY.test(tab || title))
    say(
      'title',
      true,
      `It is called ${q(tab || title)}`,
      'That could be any page. People do not find it among their tabs.',
      `Change the title of the page. It is ${q(tab || title)} now. Use the name of the app, and in a few words what it is for.`
    );
  else if (bare(title) && bare(share.title))
    say(
      'late',
      false,
      `Chats call it ${title ? q(title) : 'by its address'}`,
      `People see ${q(tab)}, but only once the app runs. Chats do not run it.`,
      `Write the title ${q(tab)} into the page that the server sends. Now a script puts it there, and chats do not run scripts.`
    );
  if (!card.icon)
    say(
      'icon',
      false,
      'It has no icon',
      'Its tab shows the same empty sign as every other page without one.',
      'Add an icon for the browser tab.'
    );
  else if (card.icon.here === null && !/^https?:/.test(card.icon.url))
    say(
      'lost',
      false,
      'Its icon does not exist',
      `The page asks for ${card.icon.url}, and nothing is there.`,
      `The icon of the page, ${card.icon.url}, does not exist. Add it.`
    );
  else if (/(^|\/)(vite|react|next|vue|svelte|astro|nuxt|angular)(-?logo)?\.(svg|png|ico)$/i.test(card.icon.url))
    say(
      'tool',
      false,
      'Its icon is the one of a tool',
      'People find it among their tabs by its icon, and this one belongs to somebody else.',
      `Replace the icon of the page, ${card.icon.url}. It is the logo of the tool the app was made with.`
    );
  if (!card.about && !share.about)
    say(
      'about',
      false,
      'It does not say what it is',
      'Below its name, Google and chats show nothing, or some words they find on the page.',
      'Add a description to the page: one or two sentences about what the app does and for whom.'
    );
  const p = share.picture;
  if (!p)
    say(
      'picture',
      false,
      'A link to it shows no picture',
      'In a chat it is a line of text that is easy to miss.',
      'Add a picture for link previews (og:image), 1200 by 630 points, with its full address.'
    );
  else if (machine(p.url))
    say(
      'home',
      true,
      'Its picture is only on the computer of whoever made it',
      `The address begins with ${new URL(p.url).origin}, which nobody else can open.`,
      `The picture for link previews has the address ${p.url}. Use the public address of the app instead.`
    );
  else if (!/^(https?:)?\/\//i.test(p.url) && !p.url.startsWith('data:'))
    say(
      p.here === null ? 'gone' : 'relative',
      true,
      p.here === null ? 'Its picture does not exist' : 'Chats do not find its picture',
      p.here === null
        ? `The page asks for ${p.url}, and nothing is there.`
        : `They need the full address. The page only says ${p.url}.`,
      p.here === null
        ? `The picture for link previews, ${p.url}, does not exist. Add it, and use its full address.`
        : `Use the full address of the picture for link previews${address ? `, ${new URL(p.url, address).href}` : ''}. Now it is only ${p.url}, and chats do not accept that.`
    );
  else if (p.here === null && ours(p.url, address))
    say(
      'gone',
      true,
      'Its picture does not exist',
      `The page asks for ${p.url}, and nothing is there.`,
      `The picture for link previews, ${p.url}, does not exist. Add it.`
    );
  else if (p.bytes > WEIGHT)
    say(
      'heavy',
      false,
      `Its picture is too heavy: ${(p.bytes / 1e6).toFixed(1)} MB`,
      'WhatsApp only promises to show pictures of less than 0.6 MB.',
      `Make the picture for link previews smaller than 600 KB. It has ${Math.round(p.bytes / 1000)} KB now.`
    );
  else if (p.width && p.width < WIDTH)
    say(
      'small',
      false,
      `Its picture is too small: ${p.width} points wide`,
      'Chats show it as a tiny square, or not at all.',
      `Make the picture for link previews larger, 1200 by 630 points. It is ${p.width} by ${p.height} now.`
    );
  if (card.hidden)
    say(
      'hidden',
      false,
      'Google is asked to leave it out',
      'The page says “noindex”. That is right for something private, and wrong for everything else.',
      'Remove "noindex" from the page, so that search engines can show it.'
    );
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

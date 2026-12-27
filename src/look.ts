// Runs inside of a page and lists what people can see on it, and where its links lead.
import type { Item, Kind, Page } from './diff.ts';

/** Where the page is after everything settled, what it is called, and where its links lead on the same website. */
export type Ways = { at: string; title: string; out: { url: string; name: string }[] };

/** Runs inside the page. */
export function waysOut(): Ways {
  const out = new Map<string, string>(),
    clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    // Links in a menu that is still closed count too: people open it.
    if (a.origin !== location.origin || !/^https?:$/.test(a.protocol) || a.hasAttribute('download')) continue;
    // Some apps keep the address of a screen behind a hash. Any other hash is a place on the same page.
    const url = /^#!?\//.test(a.hash) ? a.href : a.href.replace(/#.*$/, ''),
      name =
        clean(a.getAttribute('aria-label')) ||
        clean(a.innerText) ||
        clean(a.textContent) ||
        clean(a.querySelector('img')?.alt) ||
        clean(a.title);
    if (!out.get(url)) out.set(url, name.slice(0, 120));
  }
  return {
    at: location.href,
    title: clean(document.title).slice(0, 200),
    out: [...out].slice(0, 200).map(([url, name]) => ({ url, name }))
  };
}

/** Runs inside the page. Lists what people can see on it, or only what begins between two heights and was
 * not in the list yet. */
export function look(
  between: [from: number, to: number] | null
): Omit<Page, 'fold' | 'tall' | 'errors' | 'missing' | 'blocked' | 'problems' | 'weight' | 'text' | 'style' | 'card'> {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  /** Kept for what else has to be asked about the same things. */
  const own = window as unknown as Record<symbol, unknown>,
    kept = (between ? own[Symbol.for('lookback seen')] : []) as [HTMLElement, Kind, string][],
    tops = (between ? own[Symbol.for('lookback tops')] : []) as number[],
    before = new Set(kept.map(k => k[0]));
  if (!between)
    for (const [name, value] of [
      ['lookback seen', kept],
      ['lookback tops', tops]
    ] as const)
      Object.defineProperty(window, Symbol.for(name), { value, configurable: true });
  const items: Item[] = [],
    down = between ? (own[Symbol.for('lookback down')] as () => number)() : scrollY,
    solid = (c: string) => c !== 'transparent' && !/, 0\)$/.test(c);
  /** What is left of a place after everything around it cut away what sticks out, as a box that is closed does. */
  const rules = new Map<Element, CSSStyleDeclaration>(),
    ruleOf = (e: Element) => {
      let rule = rules.get(e);
      if (!rule) rules.set(e, (rule = getComputedStyle(e)));
      return rule;
    };
  const left = (el: Element, r: DOMRect, self: boolean) => {
    let [x, y, right, bottom] = [r.left, r.top, r.right, r.bottom],
      out = self ? 'static' : ruleOf(el).position;
    for (
      let e = self ? el : el.parentElement;
      e && e !== document.body && e !== document.documentElement;
      e = e.parentElement
    ) {
      const c = ruleOf(e),
        holds =
          c.transform !== 'none' ||
          c.filter !== 'none' ||
          c.perspective !== 'none' ||
          /paint|layout|strict|content/.test(c.contain);
      // What is placed on the page by itself is only cut by what it is placed in.
      if (!holds && (out === 'fixed' || (out === 'absolute' && c.position === 'static'))) continue;
      out = c.position;
      if (/^(inline|contents)$/.test(c.display)) continue;
      const box = e.getBoundingClientRect();
      if (/hidden|clip/.test(c.overflowX)) {
        x = Math.max(x, box.left);
        right = Math.min(right, box.right);
      }
      if (/hidden|clip/.test(c.overflowY)) {
        y = Math.max(y, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
    }
    // A thin rest of something says nothing to anybody.
    return right - x < Math.min(r.width, 24) / 2 || bottom - y < Math.min(r.height, 24) / 2
      ? null
      : new DOMRect(x, y, right - x, bottom - y);
  };
  // What the page is dressed in is only asked of what people see.
  Object.defineProperty(window, Symbol.for('lookback left'), { value: left, configurable: true });
  const all =
    'button,[role=button],input,select,textarea,h1,h2,h3,[role=heading],a[href],img,svg[role=img],canvas,video,p,li,blockquote,figcaption';
  for (const el of document.querySelectorAll<HTMLElement>(all)) {
    const r = el.getBoundingClientRect(),
      css = getComputedStyle(el);
    if (between && (r.bottom + down < between[0] || r.top + down >= between[1])) continue;
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      continue;
    if (r.right <= 0 || r.bottom + down <= 0 || r.left >= innerWidth || before.has(el)) continue;
    const shown = left(el, r, false);
    if (!shown) continue;
    const tag = el.tagName.toLowerCase(),
      type = (el as HTMLInputElement).type;
    if (type === 'hidden') continue;
    const press =
      tag === 'button' ||
      el.getAttribute('role') === 'button' ||
      (tag === 'input' && /^(submit|button|reset|image)$/.test(type));
    const framed = solid(css.backgroundColor) || parseFloat(css.borderTopWidth) > 0;
    let kind: Kind;
    if (press || (tag === 'a' && framed && parseFloat(css.paddingLeft) >= 6 && r.height < 90)) kind = 'button';
    else if (/^(input|select|textarea)$/.test(tag)) kind = 'field';
    else if (/^h[1-3]$/.test(tag) || el.getAttribute('role') === 'heading') kind = 'heading';
    else if (tag === 'a') kind = 'link';
    else if (/^(img|svg|canvas|video)$/.test(tag)) {
      if (r.width < 24 || r.height < 24) continue;
      // An empty drawing is no picture.
      if (tag === 'svg' && !(el as unknown as SVGSVGElement).getBBox().width) continue;
      kind = 'picture';
    } else {
      if (el.closest('button,a,label') || el.querySelector('p,li,h1,h2,h3,button')) continue;
      // A line that is nothing but a link is already listed as that link.
      if ([...el.querySelectorAll('a')].some(a => clean(a.innerText) === clean(el.innerText))) continue;
      kind = 'text';
    }
    if (kind === 'link' && el.querySelector('h1,h2,h3')) continue;
    // A label may hold its own field, and what is chosen there is not part of the name.
    const tagged = 'labels' in el ? (el as HTMLInputElement).labels?.[0] : null;
    const label = clean(
      tagged?.contains(el)
        ? [...tagged.childNodes]
            .filter(n => !n.contains(el))
            .map(n => n.textContent)
            .join(' ')
        : tagged?.innerText
    );
    const name =
      clean(el.getAttribute('aria-label')) ||
      label ||
      (press && tag === 'input' ? clean((el as HTMLInputElement).value) : '') ||
      clean(el.getAttribute('alt')) ||
      clean(el.innerText) ||
      clean(el.getAttribute('placeholder')) ||
      clean(el.getAttribute('title'));
    if (!name && kind !== 'picture' && kind !== 'button' && kind !== 'field') continue;
    let covered = false;
    if ((kind === 'button' || kind === 'field') && r.top >= 0 && r.bottom <= innerHeight) {
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      covered = !!top && !el.contains(top) && !top.contains(el) && !top.closest('label')?.contains(el);
    }
    // Paragraphs and titles are as wide as their column: measure the words instead.
    let area = shown;
    if (kind === 'text' || kind === 'heading') {
      const words = document.createRange();
      words.selectNodeContents(el);
      const w = words.getBoundingClientRect();
      if (w.width > 0 && w.height > 0) area = left(el, w, true) ?? shown;
    }
    // A name for those who listen to the page may be another one than the words on it.
    const seen =
      kind === 'picture'
        ? name
        : press && tag === 'input'
          ? clean((el as HTMLInputElement).value)
          : kind === 'field'
            ? label || clean(el.getAttribute('placeholder'))
            : clean(el.innerText);
    const href = tag === 'a' ? ((el as HTMLAnchorElement).getAttribute('href') ?? '') : '';
    const top = Math.round(area.top + down);
    if (between && (top < between[0] || top >= between[1])) continue;
    kept.push([el, kind, name]);
    tops.push(top);
    // Which picture it is, wherever it comes from, and whether it arrived.
    const from = tag === 'img' || tag === 'video' ? (el as HTMLImageElement | HTMLVideoElement).currentSrc : '',
      file = from.startsWith('data:') ? `data ${from.length} ${from.slice(-40)}` : from.replace(/[?#].*$/, ''),
      lacks =
        tag === 'img'
          ? (el as HTMLImageElement).complete && !(el as HTMLImageElement).naturalWidth
          : tag === 'video' && !(el as HTMLVideoElement).readyState;
    items.push({
      kind,
      name: name.slice(0, 300),
      box: [Math.round(area.left), top, Math.round(area.width), Math.round(area.height)],
      size: parseFloat(css.fontSize),
      color: css.color,
      back: solid(css.backgroundColor) ? css.backgroundColor : '',
      key: el.id || href,
      covered,
      ...(tag === 'img' &&
        (el as HTMLImageElement).currentSrc.startsWith(`${location.origin}/`) && {
          src: new URL((el as HTMLImageElement).currentSrc).pathname,
          ...(((el as HTMLImageElement).srcset || el.parentElement?.localName === 'picture') && { sets: true })
        }),
      ...(file && { file: file.replace(location.origin, '').slice(-200) }),
      ...(lacks && { lacks }),
      ...(seen !== name && { shown: seen.slice(0, 300) })
    });
    if (kept.length >= 600) break;
  }
  const body = getComputedStyle(document.body),
    root = getComputedStyle(document.documentElement);
  return {
    items,
    lang: document.documentElement.lang,
    back: solid(body.backgroundColor)
      ? body.backgroundColor
      : solid(root.backgroundColor)
        ? root.backgroundColor
        : 'rgb(255, 255, 255)',
    font: body.fontFamily.split(',')[0]!.replace(/["']/g, '').toLowerCase(),
    // What the picture shows. A page that sticks out is wider than that, and one for computers is shrunk.
    width: Math.round(visualViewport?.width ?? innerWidth),
    height: document.documentElement.scrollHeight
  };
}

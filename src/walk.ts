// Goes to a screen that has no address, as a person would: by clicking on things and writing in fields.
import type { Page as BrowserPage } from 'playwright-core';
import { calm } from './scroll.ts';

/** Does what a person would do to reach a screen that has no address: click on one thing after the
 * other, and write in fields, as in "Your name: Ana". Answers with the name of what could not be found,
 * or with nothing. What was meant to be written there is part of no answer. */
export async function walk(
  page: BrowserPage,
  steps: string[],
  typing: (value: string) => void
): Promise<string | null> {
  for (let i = 0; i < steps.length;) {
    // Something that was closed once, such as a welcome, may be missing. What comes after it counts.
    let spot: { x: number; y: number } | null = null,
      next = i,
      wrote = false;
    for (; next < steps.length && !spot && !wrote; next++) {
      const step = steps[next]!,
        { field, value } = entry(step),
        find = (exact: boolean) => spotOf(page, step, exact);
      // A button may have a colon in its name, or be called "Enter". Then it is that button.
      if (field !== null || PRESS.test(step)) spot = await find(true);
      if (field !== null && !spot) {
        typing(value);
        wrote = await write(page, field, value);
        if (!wrote) spot = await find(false);
        if (!wrote && !spot) return field;
      } else if (!spot && PRESS.test(step)) {
        await page.keyboard.press('Enter');
        wrote = true;
      } else {
        // "Open #2" is the second one that is called "Open".
        const [, name, n] = /^(.+?) #(\d{1,2})$/.exec(step) ?? [];
        if (n) spot ??= (await find(true)) ?? (await spotOf(page, name!, true, Number(n)));
        spot ??= await find(false);
      }
    }
    if (!spot && !wrote) return entry(steps[i]!).field ?? steps[i]!;
    if (spot) await page.mouse.click(spot.x, spot.y);
    await calm(page, () => page.clock.runFor(1_500));
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 4_000 }).catch(() => {});
    i = next;
  }
  // Boxes are counted from the top of the page, so pictures start there too.
  await calm(page, () =>
    page.evaluate(() => {
      scrollTo({ top: 0, left: 0, behavior: 'instant' });
      for (const el of document.querySelectorAll('*'))
        if (el.scrollTop > 0 && el.clientHeight > innerHeight / 2) el.scrollTo({ top: 0, behavior: 'instant' });
    })
  );
  return null;
}

const PRESS = /^enter$/i;

/** Where to click for something with this name. It comes into view first. */
async function spotOf(
  page: BrowserPage,
  name: string,
  exact: boolean,
  n = 0
): Promise<{ x: number; y: number } | null> {
  const found = (
    await calm(page, () => page.evaluateHandle(thingOf, [name, exact, n] as [string, boolean, number]))
  ).asElement();
  if (!found) return null;
  try {
    return await found.evaluate(el => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  } catch {
    // It went away in the meantime.
    return null;
  } finally {
    await found.dispose().catch(() => {});
  }
}

/** "Your name: Ana" is something to write. Everything else is something to click on. */
export const entry = (step: string): { field: string; value: string } | { field: null; value: null } => {
  const [, field, value] = /^(.+?)\s*:\s+(.*)$/s.exec(step) ?? [];
  return field === undefined ? { field: null, value: null } : { field, value: value! };
};

/** The way to a screen, as somebody else would have to go. */
export const told = (steps: string[], say = (s: string) => s) =>
  steps
    .map(s => {
      const { field, value } = entry(s);
      return field !== null
        ? `write “${say(value)}” in “${say(field)}”`
        : PRESS.test(s)
          ? 'press Enter'
          : `click “${say(s)}”`.replace(/ #(\d+)”$/, (_, n: string) => `” number ${n}`);
    })
    .join(', then ');

/** Writes in the field with this name, or chooses there. Answers whether there is one. */
async function write(page: BrowserPage, name: string, value: string): Promise<boolean> {
  const found = (await calm(page, () => page.evaluateHandle(fieldOf, name))).asElement();
  if (!found) return false;
  try {
    const kind = await found.evaluate(el =>
      el.localName === 'select'
        ? 'list'
        : el.localName === 'input' && /^(checkbox|radio)$/.test((el as HTMLInputElement).type)
          ? 'tick'
          : 'text'
    );
    if (kind === 'list')
      await found
        .selectOption({ label: value }, { timeout: 3_000 })
        .catch(() => found.selectOption(value, { timeout: 3_000 }));
    else if (kind === 'tick') await found.setChecked(!/^(no|off|false|0)$/i.test(value), { timeout: 3_000 });
    else await found.fill(value, { timeout: 3_000 });
    return true;
  } catch {
    return false;
  } finally {
    await found.dispose().catch(() => {});
  }
}

/** Runs inside the page. The field that people would call like this. */
export function fieldOf(name: string): HTMLElement | null {
  const plain = (s: unknown) =>
      String(s ?? '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim(),
    wanted = plain(name);
  let best: HTMLElement | null = null,
    score = 0;
  for (const el of document.querySelectorAll<HTMLElement>(
    'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]),textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=searchbox]'
  )) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.matches(':disabled,[readonly]')) continue;
    const by = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map(id => document.getElementById(id)?.innerText)
      .join(' ');
    const names = [
      el.getAttribute('aria-label'),
      by,
      ...[...((el as HTMLInputElement).labels ?? [])].map(l => l.innerText),
      el.getAttribute('placeholder'),
      el.getAttribute('title'),
      el.getAttribute('name'),
      el.id
    ]
      .map(plain)
      .filter(Boolean);
    // "Name" may be written "Name *", or "Your name".
    for (const n of names) {
      const s = n === wanted ? 2 : ` ${n} `.includes(` ${wanted} `) ? 1 + wanted.length / n.length / 2 : 0;
      if (s > score) {
        score = s;
        best = el;
      }
    }
  }
  return best;
}

/** Runs inside the page. The thing to click that has this name, or one that is almost the same. With a number, it is that
 * one of all that have exactly this name. */
export function thingOf([name, exact, nth = 0]: [name: string, exact: boolean, nth?: number]): Element | null {
  // Some buttons are only a sign, such as × or ☰.
  const plain = (s: unknown) => {
      const text = String(s ?? '')
        .toLowerCase()
        .trim();
      return text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || text;
    },
    wanted = plain(name);
  // "Start demo" is "Start the demo". But "Delete it" is not "Create it", so what to do comes first.
  const like = (a: string, b: string) => {
    const x = a.split(' '),
      y = b.split(' ');
    return x[0] === y[0] ? (2 * x.filter(w => y.includes(w)).length) / (x.length + y.length) : 0;
  };
  let best: Element | null = null,
    score = exact ? 2 : 0.6;
  const all: Element[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(
    'button,a,summary,label,input,select,[role],[onclick],[tabindex],li,div,span,img'
  )) {
    const handy = el.matches(
      'button,a,summary,label,input,select,[role=button],[role=tab],[role=menuitem],[role=link],[onclick]'
    );
    if (!handy && getComputedStyle(el).cursor !== 'pointer') continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      continue;
    const names = [
      el.getAttribute('aria-label'),
      el.innerText,
      el.matches('input[type=button],input[type=submit],input[type=reset]') ? (el as HTMLInputElement).value : '',
      el.getAttribute('title'),
      el.getAttribute('alt')
    ]
      .map(plain)
      .filter(Boolean);
    // Between equals the innermost one wins, because it comes last.
    for (const n of names) {
      const s = n === wanted ? 2 : like(n, wanted);
      if (s < score) continue;
      score = s;
      best = el;
      if (all.at(-1) !== el) all.push(el);
    }
  }
  return nth ? (all.filter(a => !all.some(b => a !== b && a.contains(b)))[nth - 1] ?? null) : best;
}

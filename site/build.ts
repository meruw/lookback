// Builds the website: copies the files of this folder and turns docs/*.md into the guide.
// Usage: node site/build.ts <folder> [folder with a shared history for the demo] [folder with the film]
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = dirname(fileURLToPath(import.meta.url));
const DOCS = join(SITE, '..', 'docs');
const REPO = 'https://github.com/meruw/lookback';
/** Pages of the guide, and the files they come from. */
const GUIDE = [
  {
    file: 'guide.md',
    path: 'guide/',
    name: 'Guide',
    about: 'How to install Lookback, compare versions of your app, find what broke and undo it.'
  },
  {
    file: 'automation.md',
    path: 'guide/action/',
    name: 'GitHub Action',
    about: 'Before and after screenshots on pull requests, a weekly email and a README screenshot.'
  },
  {
    file: 'options.md',
    path: 'guide/options/',
    name: 'Options',
    about: 'All command-line options of Lookback.'
  }
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The same anchors as on GitHub. */
export const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-');

/** Links between the docs become links between pages. Everything else in the repo is on GitHub. */
export function link(to: string, up: string): string {
  if (/^(https?:|mailto:|#)/.test(to)) return to;
  const [path = '', hash] = to.split('#');
  const page = GUIDE.find(g => g.file === path);
  const anchor = hash ? `#${hash}` : '';
  if (page) return `${up}${page.path}${anchor}`;
  return `${REPO}/blob/main/${path.startsWith('../') ? path.slice(3) : `docs/${path}`}${anchor}`;
}

function inline(text: string, up: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\u0000${kept.push(html) - 1}\u0000`;
  return esc(text)
    .replace(/`([^`]+)`/g, (_, code: string) => keep(`<code>${code}</code>`))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, words: string, to: string) => `<a href="${link(to, up)}">${words}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<=[a-z])'(?=[a-z])/g, '’')
    .replace(/\u0000(\d+)\u0000/g, (_, n: string) => kept[Number(n)]!);
}

type Size = { width: number; height: number };
/** Width and height of a WebP file, so that the page does not jump while its images load. */
function sizeOf(file: Buffer): Size {
  const kind = file.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { width: 1 + file.readUIntLE(24, 3), height: 1 + file.readUIntLE(27, 3) };
  if (kind === 'VP8 ') return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
  const bits = file.readUInt32LE(21);
  return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
}

export type Heading = { level: number; text: string; id: string };
/** Understands the part of Markdown that the docs use. */
export function render(source: string, up: string, sizes: Map<string, Size>): { html: string; headings: Heading[] } {
  const lines = source.replace(/<!-- contents -->[\s\S]*?<!-- \/contents -->\n*/, '').split(/\r?\n/);
  const headings: Heading[] = [];
  const out: string[] = [];
  const picture = (alt: string, file: string) => {
    const size = sizes.get(file);
    if (!size) throw new Error(`There is no docs/${file}.`);
    return `<figure><img src="${up}guide/img/${file}" width="${size.width}" height="${size.height}" loading="lazy" alt="${esc(alt)}" /></figure>`;
  };
  const cells = (line: string) =>
    line
      .replace(/^\||\|\s*$/g, '')
      .split('|')
      .map(c => c.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line);
    const html = /<img src="([^"]+)"[^>]*alt="([^"]*)"/.exec(line);
    if (heading) {
      const [, marks, text] = heading as unknown as [string, string, string];
      headings.push({ level: marks.length, text, id: slug(text) });
      out.push(`<h${marks.length} id="${slug(text)}">${inline(text, up)}</h${marks.length}>`);
    } else if (line.startsWith('```')) {
      const code: string[] = [];
      while (!lines[++i]!.startsWith('```')) code.push(lines[i]!);
      out.push(
        `<div class="code"><pre><code>${esc(code.join('\n'))}</code></pre><button type="button">Copy</button></div>`
      );
    } else if (image) out.push(picture(image[1]!, image[2]!));
    else if (html) out.push(picture(html[2]!, html[1]!));
    else if (line.startsWith('- ')) {
      const items = [line];
      while (lines[i + 1]?.startsWith('- ')) items.push(lines[++i]!);
      out.push(`<ul>${items.map(t => `<li>${inline(t.slice(2), up)}</li>`).join('')}</ul>`);
    } else if (line.startsWith('|')) {
      const rows = [line];
      while (lines[i + 1]?.startsWith('|')) rows.push(lines[++i]!);
      const [head, , ...body] = rows.map(cells);
      out.push(
        `<div class="table"><table><thead><tr>${head!.map(c => `<th>${inline(c, up)}</th>`).join('')}</tr></thead><tbody>${body
          .map(r => `<tr>${r.map(c => `<td>${inline(c, up)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      );
    } else {
      const words = [line];
      while (lines[i + 1]?.trim() && !/^(#|```|- |\||!\[)/.test(lines[i + 1]!)) words.push(lines[++i]!);
      out.push(`<p>${inline(words.join(' '), up)}</p>`);
    }
  }
  return { html: out.join('\n'), headings };
}

/** The groups of the guide are in its list of contents. */
function contents(source: string, headings: Heading[]): { name: string | null; links: Heading[] }[] {
  const list = /<!-- contents -->([\s\S]*?)<!-- \/contents -->/.exec(source)?.[1] ?? '';
  const byId = new Map(headings.map(h => [h.id, h]));
  const groups = list
    .split('\n')
    .filter(l => l.startsWith('- '))
    .map(l => ({
      name: /\*\*([^*]+):\*\*/.exec(l)?.[1] ?? null,
      links: [...l.matchAll(/\]\(#([^)]+)\)/g)].map(m => {
        const there = byId.get(m[1]!);
        if (!there) throw new Error(`The contents lead to #${m[1]}, which does not exist.`);
        return there;
      })
    }));
  return groups.length ? groups : [{ name: null, links: headings.filter(h => h.level === 2) }];
}

const fill = (page: string, values: Record<string, string>) =>
  page.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    if (values[name] === undefined) throw new Error(`Nothing to put in {{${name}}}.`);
    return values[name];
  });

export async function build(folder: string, history?: string, film?: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  await cp(SITE, folder, {
    recursive: true,
    filter: from => !['build.ts', 'pages'].includes(basename(from))
  });
  const read = (name: string) => readFile(join(SITE, 'pages', name), 'utf8');
  const [page, demo] = await Promise.all([read('guide.html'), read('demo.html')]);

  const sources = await Promise.all(GUIDE.map(g => readFile(join(DOCS, g.file), 'utf8')));
  const sizes = new Map<string, Size>();
  await mkdir(join(folder, 'guide', 'img'), { recursive: true });
  for (const name of new Set(sources.flatMap(s => [...s.matchAll(/[\w-]+\.webp(?=[")])/g)].map(m => m[0])))) {
    const file = await readFile(join(DOCS, name)).catch(() => null);
    // An example in the text may name a picture that is not ours.
    if (!file) continue;
    sizes.set(name, sizeOf(file));
    await writeFile(join(folder, 'guide', 'img', name), file);
  }
  for (const [i, g] of GUIDE.entries()) {
    const up = '../'.repeat(g.path.split('/').length - 1);
    const { html, headings } = render(sources[i]!, up, sizes);
    const title = headings[0]!.text;
    await mkdir(join(folder, g.path), { recursive: true });
    await writeFile(
      join(folder, g.path, 'index.html'),
      fill(page, {
        title: g.path === 'guide/' ? 'Lookback guide' : `${title} – Lookback guide`,
        about: esc(g.about),
        path: g.path,
        up,
        source: `${REPO}/blob/main/docs/${g.file}`,
        pages: GUIDE.map(o => `<a href="${up}${o.path}"${o === g ? ' aria-current="page"' : ''}>${o.name}</a>`).join(
          ''
        ),
        contents: contents(sources[i]!, headings)
          .map(
            c =>
              `${c.name ? `<h2>${c.name}</h2>` : ''}<ul>${c.links.map(h => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ul>`
          )
          .join(''),
        html
      })
    );
  }
  await mkdir(join(folder, 'demo'), { recursive: true });
  await writeFile(join(folder, 'demo', 'index.html'), fill(demo, { up: '../' }));
  if (history) await cp(history, join(folder, 'demo', 'history'), { recursive: true });
  // The film is too large for the repo, which everybody downloads who runs Lookback.
  if (film) await cp(film, join(folder, 'film'), { recursive: true });
  await writeFile(join(folder, '.nojekyll'), '');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [folder, history, film] = process.argv.slice(2);
  if (!folder) throw new Error('Usage: node site/build.ts <folder> [history] [film]');
  await build(folder, history, film);
  console.log(`The website is in ${resolve(folder)}.`);
}

// Builds the website and follows every link in it, so that the guide never leads to a page or a section that is gone.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, before, test } from 'node:test';
import { build, link, render, slug } from '../site/build.ts';

const out = mkdtempSync(join(tmpdir(), 'pages-'));
const pages = () => (readdirSync(out, { recursive: true }) as string[]).filter(f => f.endsWith('.html'));
before(() => build(out));
after(() => rmSync(out, { recursive: true, force: true }));

test('every link and image on the website leads somewhere', () => {
  assert.equal(pages().length, 5);
  const wrong: string[] = [];
  for (const page of pages()) {
    const html = readFileSync(join(out, page), 'utf8');
    for (const [, to] of html.matchAll(/(?:href|src)="([^"]*)"/g)) {
      if (/^(https?:|mailto:|data:)/.test(to!)) continue;
      const [path = '', hash] = to!.split('#');
      // The history of the demo is added when the website is published.
      if (path === 'history/') continue;
      let file = path ? join(out, dirname(page), path) : join(out, page);
      if (path.endsWith('/') || path === './') file = join(file, 'index.html');
      if (!existsSync(file)) wrong.push(`${page}: ${to}`);
      else if (hash && !readFileSync(file, 'utf8').includes(`id="${hash}"`))
        wrong.push(`${page}: ${to} has no such section`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('links between the docs lead to sections that exist', () => {
  const root = join(import.meta.dirname, '..');
  const wrong: string[] = [];
  for (const file of [
    'README.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    ...readdirSync(join(root, 'docs')).map(f => `docs/${f}`)
  ]) {
    if (!file.endsWith('.md')) continue;
    const text = readFileSync(join(root, file), 'utf8');
    for (const [, to] of text.replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:)/.test(to!)) continue;
      const [path = '', hash] = to!.split('#');
      const target = path ? join(root, dirname(file), path) : join(root, file);
      if (!existsSync(target)) wrong.push(`${file}: ${to}`);
      else if (hash && target.endsWith('.md')) {
        const ids = [...readFileSync(target, 'utf8').matchAll(/^#{1,4} (.+)$/gm)].map(m => slug(m[1]!));
        if (!ids.includes(hash)) wrong.push(`${file}: ${to} has no such section`);
      }
    }
  }
  assert.deepEqual(wrong, [], relative(root, root));
});

test('the docs become a page, and nothing in them becomes code', () => {
  const { html, headings } = render(
    '# Title\n\nUse `<b>` and **bold** [words](options.md#x).\n\n- one\n- two\n\n```sh\nnpx a <b>\n```\n\n| A | B |\n| --- | --- |\n| 1 | `2` |\n',
    '../',
    new Map()
  );
  assert.deepEqual(headings, [{ level: 1, text: 'Title', id: 'title' }]);
  assert.equal(
    html.replace(/\n/g, ''),
    '<h1 id="title">Title</h1><p>Use <code>&lt;b&gt;</code> and <strong>bold</strong> <a href="../guide/options/#x">words</a>.</p>' +
      '<ul><li>one</li><li>two</li></ul><div class="code"><pre><code>npx a &lt;b&gt;</code></pre><button type="button">Copy</button></div>' +
      '<div class="table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><code>2</code></td></tr></tbody></table></div>'
  );
  assert.equal(link('../action.yml', '../'), 'https://github.com/meruw/lookback/blob/main/action.yml');
  assert.equal(
    link('how-it-works.md#limits', '../'),
    'https://github.com/meruw/lookback/blob/main/docs/how-it-works.md#limits'
  );
});

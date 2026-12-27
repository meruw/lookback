// A small app with a known history, for tests: a real repository in a folder, its pictures, and the
// local page of Lookback on top of it.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium, type Page as Tab } from 'playwright-core';
import assert from 'node:assert/strict';
import { Builder } from '../src/build.ts';
import { Camera } from '../src/capture.ts';
import type { Commit, Project } from '../src/github.ts';
import { Repo } from '../src/repo.ts';
import { serve, type Extras, type Host } from '../src/server.ts';
import { Source } from '../src/source.ts';
import { Album, viewsOf } from '../src/timeline.ts';

export type Files = Record<string, string | Buffer | null>;
const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com'
};

export class Site {
  readonly dir = mkdtempSync(join(tmpdir(), 'lb-'));
  readonly work = join(this.dir, 'work');
  readonly origin = join(this.dir, 'origin.git');
  project!: Project;
  repo!: Repo;
  source!: Source;
  album!: Album;
  camera!: Camera;
  host!: Host;

  git(...args: string[]) {
    return execFileSync('git', ['-C', this.work, '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...IDENTITY }
    }).trim();
  }
  /** Changes files, or deletes those without content, and answers with the commit. */
  put(message: string, files: Files): string {
    for (const [name, text] of Object.entries(files)) {
      const path = join(this.work, name);
      mkdirSync(dirname(path), { recursive: true });
      if (text === null) rmSync(path);
      else writeFileSync(path, text);
    }
    this.git('add', '--all');
    this.git('commit', '--quiet', '--allow-empty', '--message', message);
    return this.git('rev-parse', 'HEAD');
  }

  /** Takes the pictures of all steps. Every commit is one day later than the one before. */
  static async make(
    steps: [message: string, files: Files][],
    {
      pages,
      phone = false,
      also,
      extras
    }: {
      pages?: string[];
      phone?: boolean;
      also?: { dark?: boolean; languages?: string[] };
      extras?: (site: Site) => Extras;
    } = {}
  ): Promise<Site> {
    const site = new Site();
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', site.work]);
    const commits = steps.map(([message, files], i): Commit => ({
      sha: site.put(message, files),
      date: new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString(),
      message,
      author: 'Test'
    }));
    execFileSync('git', ['clone', '--quiet', '--bare', site.work, site.origin]);
    site.project = {
      repo: 'test/app',
      branch: 'main',
      folder: '',
      base: '/',
      writable: true,
      hidden: true,
      url: null,
      live: null,
      commits,
      links: new Map()
    };
    [site.repo, site.camera] = await Promise.all([
      Repo.open(site.origin, join(site.dir, 'repo.git')),
      Camera.open('en-US')
    ]);
    site.source = new Source(
      site.project,
      site.repo,
      viewsOf(pages).map(v => v.page),
      new Builder(site.repo, site.dir)
    );
    site.album = new Album(join(site.dir, 'shots'), viewsOf(pages, phone, also));
    site.host = await serve(site.project, site.source, site.album, { studio: () => Camera.open(), ...extras?.(site) });
    await site.album.fill(site.project, site.source, site.camera);
    return site;
  }
  /** What changed in a version, in words. */
  said(version: number, view = 0) {
    return this.album.timeline.versions[version]?.looks[view]?.changes.map(c => `${c.type}: ${c.text}`);
  }
  async close() {
    this.host?.close();
    await this.camera?.close();
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5 });
  }

  /** Opens Lookback as a person does. An error of the page fails the test. */
  async visit(
    job: (at: Tab) => Promise<void>,
    viewport = { width: 1280, height: 860 },
    address = `http://localhost:${this.host.port}`
  ) {
    const browser = await chromium.launch({ channel: 'msedge' }).catch(() => chromium.launch({ channel: 'chrome' })),
      wrong: string[] = [];
    try {
      const at = await browser.newPage({ viewport });
      at.setDefaultTimeout(45_000);
      at.on('pageerror', e => {
        wrong.push(e.message);
      });
      at.on('response', r => {
        if (r.status() >= 500) wrong.push(`${r.status()} ${r.url()}`);
      });
      await at.goto(address);
      await job(at).catch((e: unknown) => {
        throw wrong.length ? new Error(`The page failed: ${wrong.join('; ')}`, { cause: e }) : e;
      });
      assert.deepEqual(wrong, []);
    } finally {
      await browser.close();
    }
  }
}

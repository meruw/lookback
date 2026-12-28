// Builds one commit on this computer. This runs the project's own code, so it only happens when
// the person asks for it, and only makes sense for repositories they trust.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { constants, setPriority, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import type { App } from './apps.ts';
import type { Repo } from './repo.ts';

/** npm comes with Node.js, but every system keeps it somewhere else. */
const NPM = (() => {
  const at = dirname(process.execPath),
    folders = [
      join(at, 'node_modules'),
      join(at, '..', 'lib', 'node_modules'),
      '/opt/homebrew/lib/node_modules',
      '/usr/local/lib/node_modules',
      '/usr/lib/node_modules',
      '/usr/share/nodejs'
    ];
  const all = folders.map(f => join(f, 'npm', 'bin', 'npm-cli.js'));
  return all.find(f => existsSync(f)) ?? all[0]!;
})();
const OUTPUTS = ['dist', 'build', 'out', '_site', 'public', '.output/public', 'www'];
const MINUTE = 60_000,
  BUILD = 3 * MINUTE;
const TOO_LONG = 'It took too long.';
/** Reasons that have nothing to do with the code. */
const PASSING =
  /took too long|ENOTFOUND|ETIMEDOUT|ECONNRE|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|socket hang up|fetch failed|network|ENOSPC|EBUSY|out of memory|ENOMEM/i;

/** The project's own code is at fault, so trying again gives the same result. */
export class BuildError extends Error {}

export type Running = { url: string; stop: () => Promise<void> };

/** Everything that was started here and still runs. Nothing of it may go on when Lookback ends. */
const ALIVE = new Set<number>();
/** Ends all of it at once, without waiting, because this program is just ending too. */
export function endAll(): void {
  for (const pid of ALIVE) {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        /* Already gone. */
      }
  }
  ALIVE.clear();
}
/** Ends a program together with everything it started. */
function end(pid: number | undefined): Promise<void> {
  if (!pid) return Promise.resolve();
  if (process.platform !== 'win32') {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      /* Already gone. */
    }
    return Promise.resolve();
  }
  return new Promise(done =>
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      .on('close', () => done())
      .on('error', () => done())
  );
}

const runs = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

export class Builder {
  readonly #repo: Repo;
  readonly #dir: string;
  readonly #envFile: string | undefined;
  readonly #trees = new Map<number, Promise<string>>();

  /** Workers whose folder is in use, because the app of that version is running in it. */
  readonly #serving = new Set<number>();
  /** Programs that are building right now. */
  readonly #running = new Set<number>();
  #stopped = false;
  /** Ends every build at once, because nobody waits for them any more. */
  async stop(): Promise<void> {
    this.#stopped = true;
    await Promise.all([...this.#running].map(end));
  }

  /** Tells builds of different apps, or with different settings, apart. Empty when there are none. */
  readonly tag: string;

  constructor(repo: Repo, dir: string, envFile?: string, folder = '') {
    this.#repo = repo;
    this.#dir = dir;
    this.#envFile = envFile;
    this.tag =
      envFile || folder
        ? createHash('sha256')
            .update(folder)
            .update(envFile ? readFileSync(envFile) : '')
            .digest('hex')
            .slice(0, 8)
        : '';
  }

  site(sha: string) {
    return join(this.#dir, this.tag ? `sites-${this.tag}` : 'sites', sha);
  }
  has(sha: string) {
    return existsSync(join(this.site(sha), 'index.html'));
  }

  /** Forgets a commit that nobody will look at again. */
  async drop(sha: string): Promise<void> {
    for (const path of [this.site(sha), `${this.site(sha)}.txt`])
      await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }

  /** What a build gets to see: enough to run, and none of this computer's tokens or settings. */
  #env(folders: string[], more: Record<string, string> = {}): NodeJS.ProcessEnv {
    const home = join(this.#dir, 'home'),
      keep = [
        'SystemRoot',
        'SystemDrive',
        'ComSpec',
        'PATHEXT',
        'NUMBER_OF_PROCESSORS',
        'PROCESSOR_ARCHITECTURE',
        'LANG'
      ];
    const env: NodeJS.ProcessEnv = Object.fromEntries(keep.filter(k => process.env[k]).map(k => [k, process.env[k]]));
    const npmCache =
      process.env.npm_config_cache ??
      (process.platform === 'win32'
        ? join(process.env.LOCALAPPDATA ?? tmpdir(), 'npm-cache')
        : join(process.env.HOME ?? tmpdir(), '.npm'));
    return {
      ...env,
      PATH: [
        ...folders.map(f => join(f, 'node_modules', '.bin')),
        dirname(process.execPath),
        process.env.PATH ?? ''
      ].join(delimiter),
      HOME: home,
      USERPROFILE: home,
      APPDATA: home,
      LOCALAPPDATA: home,
      TEMP: tmpdir(),
      TMP: tmpdir(),
      TMPDIR: tmpdir(),
      npm_config_cache: npmCache,
      CI: '1',
      NEXT_TELEMETRY_DISABLED: '1',
      ASTRO_TELEMETRY_DISABLED: '1',
      BROWSER: 'none',
      ...more
    };
  }

  #run(args: string[], cwd: string, env: NodeJS.ProcessEnv, limit: number): Promise<void> {
    return new Promise((done, fail) => {
      if (this.#stopped) {
        fail(new Error('Lookback was closed.'));
        return;
      }
      const child = spawn(process.execPath, args, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32'
      });
      let tail = '',
        late = false;
      const hear = (b: Buffer) => {
        tail = (tail + b.toString()).slice(-6000);
      };
      child.stdout.on('data', hear);
      child.stderr.on('data', hear);
      const { pid } = child;
      if (pid) {
        this.#running.add(pid);
        ALIVE.add(pid);
      }
      try {
        if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        /* Not essential. */
      }
      const timer = setTimeout(() => {
        late = true;
        void end(child.pid);
      }, limit);
      child.on('error', fail);
      child.on('close', code => {
        clearTimeout(timer);
        if (pid) {
          this.#running.delete(pid);
          ALIVE.delete(pid);
        }
        code === 0 ? done() : fail(new Error(late ? TOO_LONG : reason(tail), { cause: tail }));
      });
    });
  }

  /** Every worker keeps one folder and moves it from commit to commit, so packages are reused. */
  async #checkout(worker: number, sha: string): Promise<string> {
    if (this.#stopped) throw new Error('Lookback was closed.');
    let tree = this.#trees.get(worker);
    if (!tree) {
      tree = (async () => {
        // Lookback may be open twice with the same project. Each one has folders of its own, and clears away those of
        // one that ended without doing it.
        const dir = join(this.#dir, `w${worker}-${process.pid}`);
        for (const name of await readdir(this.#dir).catch(() => [])) {
          const [, pid] = /^w\d+(?:-(\d+))?$/.exec(name) ?? [];
          if (
            /^w\d+(-\d+)?$/.test(name) &&
            !(pid && runs(Number(pid)) && Number(pid) !== process.pid) &&
            !this.#trees.has(Number(/^w(\d+)/.exec(name)![1]))
          )
            await rm(join(this.#dir, name), { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
        }
        await rm(dir, { recursive: true, force: true, maxRetries: 5 });
        await this.#repo.git('worktree', 'prune');
        await this.#repo.git(
          '-c',
          'core.longpaths=true',
          '-c',
          'core.hooksPath=/dev/null',
          'worktree',
          'add',
          '--quiet',
          '--detach',
          '--force',
          dir,
          sha
        );
        return dir;
      })();
      this.#trees.set(worker, tree);
    }
    const dir = await tree;
    await this.#repo.gitIn(
      dir,
      '-c',
      'core.longpaths=true',
      '-c',
      'core.hooksPath=/dev/null',
      'checkout',
      '--quiet',
      '--detach',
      '--force',
      sha
    );
    await this.#repo.gitIn(
      dir,
      '-c',
      'core.longpaths=true',
      'clean',
      '-ffdxq',
      '-e',
      'node_modules',
      '-e',
      '.lookback-installed'
    );
    return dir;
  }

  async #install(tree: string, app: App): Promise<void> {
    const root = join(tree, app.root),
      name = app.lock?.split('/').at(-1);
    const print = createHash('sha256')
        .update(await readFile(app.lock ? join(tree, app.lock) : join(root, 'package.json')))
        .digest('hex'),
      mark = join(root, '.lookback-installed');
    if (existsSync(join(root, 'node_modules')) && (await readFile(mark, 'utf8').catch(() => '')) === print) return;
    await rm(mark, { force: true });
    // Install scripts stay off: almost no app needs them to build, and they are the usual way in for malware.
    const env = this.#env([root]),
      quiet = ['--no-audit', '--no-fund', '--loglevel=error', '--ignore-scripts', '--prefer-offline'];
    if (name === 'pnpm-lock.yaml')
      await this.#run(
        [NPM, 'exec', '--yes', '--', 'pnpm@10', 'install', '--frozen-lockfile', '--ignore-scripts', '--prefer-offline'],
        root,
        env,
        5 * MINUTE
      );
    else if (name === 'yarn.lock')
      await this.#run(
        [
          NPM,
          'exec',
          '--yes',
          '--',
          'yarn@1',
          'install',
          '--frozen-lockfile',
          '--ignore-scripts',
          '--prefer-offline',
          '--non-interactive'
        ],
        root,
        env,
        5 * MINUTE
      );
    else {
      try {
        await this.#run([NPM, name ? 'ci' : 'install', ...quiet], root, env, 5 * MINUTE);
      } catch {
        await this.#run([NPM, 'install', '--no-package-lock', '--legacy-peer-deps', ...quiet], root, env, 5 * MINUTE);
      }
    }
    await writeFile(mark, print);
  }

  #tool(tree: string, app: App, path: string): string | null {
    for (const at of [app.folder, app.root, '']) {
      const file = join(tree, at, 'node_modules', path);
      if (existsSync(file)) return file;
    }
    return null;
  }

  /** Leaves the finished site in its own folder, or starts it when it needs a server. A version that
   * does not build is remembered: trying again takes long and ends the same way. */
  async build(sha: string, app: App, worker: number): Promise<Running | null> {
    const note = `${this.site(sha)}.txt`,
      known = await readFile(note, 'utf8').catch(() => null);
    if (known !== null) throw new BuildError(known);
    try {
      return await this.#build(sha, app, worker);
    } catch (e) {
      // Without a connection, or on a busy computer, the same commit may build the next time.
      if (
        e instanceof BuildError &&
        !this.#stopped &&
        !PASSING.test(`${e.message} ${String((e.cause as Error | undefined)?.cause ?? '')}`)
      ) {
        await mkdir(dirname(note), { recursive: true });
        await writeFile(note, e.message);
      }
      throw e;
    }
  }

  async #build(sha: string, app: App, worker: number): Promise<Running | null> {
    const tree = await this.#checkout(worker, sha),
      here = join(tree, app.folder),
      part = `${this.site(sha)}.part`;
    await mkdir(join(this.#dir, 'home'), { recursive: true });
    if (this.#envFile) await cp(this.#envFile, join(here, '.env.local'));
    await this.#install(tree, app).catch((e: Error) => {
      throw new Error(`Installing the packages failed. ${e.message}`, { cause: e });
    });
    const env = this.#env([here, join(tree, app.root)]);
    await rm(part, { recursive: true, force: true });

    const vite = app.kind === 'vite' ? this.#tool(tree, app, 'vite/bin/vite.js') : null,
      next = app.kind === 'next' ? this.#tool(tree, app, 'next/dist/bin/next') : null;
    const script = () => this.#run([NPM, 'run', 'build'], here, env, BUILD);
    try {
      // Straight to the bundler first: old commits often fail a type check and still look fine.
      // Without shrinking the code, which takes time and changes nothing anyone can see.
      if (vite)
        await this.#run(
          [vite, 'build', '--outDir', part, '--emptyOutDir', '--minify', 'false', '--logLevel', 'error'],
          here,
          env,
          BUILD
        ).catch((first: Error) => {
          if (first.message === TOO_LONG) throw first;
          return script().catch(() => {
            throw first;
          });
        });
      else if (next) await this.#run([next, 'build'], here, env, BUILD);
      else
        await script().catch(async (e: Error) => {
          if (!/ERR_OSSL_EVP_UNSUPPORTED/.test(String(e.cause))) throw e;
          await this.#run([NPM, 'run', 'build'], here, { ...env, NODE_OPTIONS: '--openssl-legacy-provider' }, BUILD);
        });
    } catch (e) {
      throw new BuildError(`The build failed. ${(e as Error).message}`, { cause: e });
    }

    if (!existsSync(join(part, 'index.html'))) {
      const out = OUTPUTS.map(o => join(here, o)).find(o => existsSync(join(o, 'index.html')));
      if (out) await cp(out, part, { recursive: true });
      else if (next) return await this.#start(next, here, env, worker);
      else throw new Error('The build has no HTML page.');
    }
    await rm(this.site(sha), { recursive: true, force: true });
    await rename(part, this.site(sha));
    return null;
  }

  async #start(next: string, cwd: string, env: NodeJS.ProcessEnv, worker: number): Promise<Running> {
    this.#serving.add(worker);
    const port = await new Promise<number>((done, fail) => {
      const s = createServer()
        .once('error', fail)
        .listen(0, '127.0.0.1', () => {
          const { port } = s.address() as { port: number };
          s.close(() => done(port));
        });
    });
    const child = spawn(process.execPath, [next, 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd,
      env,
      stdio: 'ignore',
      windowsHide: true,
      detached: process.platform !== 'win32'
    });
    if (child.pid) ALIVE.add(child.pid);
    const url = `http://127.0.0.1:${port}`,
      stop = async () => {
        await end(child.pid);
        if (child.pid) ALIVE.delete(child.pid);
        this.#serving.delete(worker);
      },
      until = Date.now() + 30_000;
    while (Date.now() < until && child.exitCode === null) {
      if (
        await fetch(url, { redirect: 'manual' }).then(
          r => {
            void r.body?.cancel();
            return true;
          },
          () => false
        )
      )
        return { url, stop };
      await new Promise(r => setTimeout(r, 150));
    }
    await stop();
    throw new Error('The build worked, but the server didn’t start.');
  }

  /** Finished sites stay; working copies and their packages, which are large, do not. */
  async tidy(): Promise<void> {
    const free = [...this.#trees].filter(([worker]) => !this.#serving.has(worker)),
      trees = await Promise.all(free.map(([, t]) => t.catch(() => null)));
    for (const [worker] of free) this.#trees.delete(worker);
    await Promise.all(
      trees
        .filter(t => t !== null)
        .map(t => rm(t, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}))
    );
    await this.#repo.git('worktree', 'prune').catch(() => {});
  }
}

/** The one line of a build log that says what went wrong. */
export function reason(log: string): string {
  const lines = log
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);
  const useful = lines.filter(
    l =>
      l.length > 12 &&
      !/:$/.test(l) &&
      !/^(at |errors?: \[)/.test(l) &&
      !/^npm (error|ERR!) (code|path|command|A complete log)/i.test(l)
  );
  const line =
    useful.find(l => /error|could not|cannot|can't|failed to/i.test(l)) ??
    useful.at(-1) ??
    lines.at(-1) ??
    'Unknown error.';
  return line.length > 180 ? line.slice(0, 179) + '…' : line;
}

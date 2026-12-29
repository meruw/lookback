// The start page: a person picks a project by its picture and sets it up with clicks, so nobody has
// to learn the options of a command. Every project then gets a local address of its own.
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { Door } from './door.ts';
import { isRepo, type Mine, type peek } from './github.ts';
import { stranger, type Host } from './server.ts';
import { LANGUAGE } from './options.ts';
import { CACHE, cacheOf, type Settings } from './session.ts';
import { explain } from './trouble.ts';

/** A project that is open now. */
export type Open = { port: number; address: string; settings: Settings; close: () => Promise<void> };
/** After this many milliseconds, a project that is not being watched is read again. */
const FRESH = 5 * 60_000;
/** What the start page needs from the rest of Lookback. */
export type Parts = {
  mine: () => Promise<{ login: string; repos: Mine[] }>;
  peek: typeof peek;
  open: (name: string, settings: Settings, home: Host) => Promise<Open>;
  /** Keeps out other people who use the same computer. */
  door?: Door | null;
  /** Lets the person show their app in a window, so that old versions have data. */
  record: (name: string, address: string, language?: string) => Promise<{ count: number; last: string }>;
  /** Puts a way to start Lookback on the desktop. Answers with its name. */
  shortcut: () => Promise<string>;
  /** Lets the person sign in in their browser, where that works without the GitHub CLI. */
  signIn?: (() => Promise<void>) | null;
};
type Recent = { name: string; settings: Settings; at: string };

const FIRST = 4173,
  FILE = () => join(CACHE, 'recent.json');

/** Only what the page offers, and only with the right shape. */
export function tidy(said: unknown): Settings {
  const s = (said && typeof said === 'object' ? said : {}) as Record<string, unknown>,
    yes = (k: string) => (s[k] === true ? { [k]: true } : {});
  const pages = Array.isArray(s.pages)
    ? s.pages
        .filter(p => typeof p === 'string')
        .map(p => p.trim().slice(0, 200))
        .filter(Boolean)
        .slice(0, 8)
    : [];
  const languages = Array.isArray(s.languages)
    ? [
        ...new Set(
          s.languages
            .filter(l => typeof l === 'string')
            .map(l => l.trim())
            .filter(l => LANGUAGE.test(l))
        )
      ].slice(0, 4)
    : [];
  return {
    ...yes('build'),
    ...yes('phone'),
    ...yes('dark'),
    ...yes('watch'),
    ...yes('restore'),
    ...(pages.length && { pages }),
    ...(languages.length && { languages }),
    ...(typeof s.language === 'string' && LANGUAGE.test(s.language) && { language: s.language }),
    ...(typeof s.app === 'string' &&
      /^[\w@.-]+(\/[\w@.-]+)*$/.test(s.app) &&
      !s.app.split('/').includes('..') && { app: s.app }),
    ...(typeof s.branch === 'string' && /^[\w][\w./-]{0,200}$/.test(s.branch) && { branch: s.branch }),
    ...(Number.isInteger(s.max) && (s.max as number) >= 1 && (s.max as number) <= 1000 && { max: s.max as number })
  };
}

/** People paste addresses, so those work too. */
export const nameOf = (text: string) =>
  text
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/^([^/]+\/[^/?#]+).*$/, '$1')
    .replace(/\.git$/, '');

export async function home(usual: Settings, parts: Parts): Promise<Host> {
  const at = (port: number) => parts.door?.address(port) ?? `http://localhost:${port}`,
    key = randomBytes(24).toString('base64url'),
    open = new Map<string, Open & { since: number }>(),
    busy = new Set<string>();
  const recent = async (): Promise<Recent[]> => {
    try {
      return (JSON.parse(await readFile(FILE(), 'utf8')) as Recent[])
        .filter(r => isRepo(r.name))
        .map(r => ({ ...r, settings: tidy(r.settings) }));
    } catch {
      return [];
    }
  };
  const remember = async (name: string, settings: Settings) => {
    await mkdir(CACHE, { recursive: true, mode: 0o700 });
    await writeFile(
      FILE(),
      JSON.stringify(
        [
          { name, settings, at: new Date().toISOString() },
          ...(await recent()).filter(r => r.name.toLowerCase() !== name.toLowerCase())
        ].slice(0, 24)
      )
    );
  };

  const end = async (id: string) => {
    const there = open.get(id);
    open.delete(id);
    await there?.close();
  };

  const server = createServer((request, response) => {
    const send = (status: number, type: string, body: string | Buffer, more = {}) => {
      response.writeHead(status, {
        'content-type': type,
        'x-content-type-options': 'nosniff',
        'cross-origin-resource-policy': 'same-origin',
        ...more
      });
      response.end(body);
    };
    const reply = (status: number, body: object) => {
      send(status, 'application/json', JSON.stringify(body));
    };
    const url = new URL(request.url ?? '/', 'http://localhost'),
      stop = /^(localhost|127\.0\.0\.1)(:|$)/.test(request.headers.host ?? '') ? parts.door?.stops(request, url) : null;
    if (stop) {
      response.writeHead(stop.status, stop.headers);
      response.end(stop.text);
      return;
    }
    answer(request, send, reply).catch((e: unknown) => {
      if (process.env.LOOKBACK_DEBUG) console.error(e);
      if (!response.headersSent) reply(500, { why: explain(e, 'this project').split('\n')[0] });
    });
  });

  async function answer(
    request: IncomingMessage,
    send: (status: number, type: string, body: string | Buffer, more?: object) => void,
    reply: (status: number, body: object) => void
  ) {
    const host = (request.headers.host ?? '').replace(/:\d+$/, ''),
      url = new URL(request.url ?? '/', 'http://localhost'),
      port = request.socket.localPort!;
    if (host !== 'localhost' && host !== '127.0.0.1') return send(403, 'text/plain', 'Unknown address.');
    if (stranger(request)) return reply(403, { why: 'This request didn’t come from Lookback.' });
    if (request.method === 'GET') {
      if (url.pathname === '/')
        return send(200, 'text/html; charset=utf-8', await readFile(new URL('../web/home.html', import.meta.url)), {
          'content-security-policy':
            "default-src 'none'; img-src 'self' data:; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'"
        });
      if (url.pathname === '/api/home') {
        const last = await recent(),
          mine = await parts.mine().catch((e: unknown) => {
            const problem = explain(e, 'your repos').split('\n')[0]!,
              out = !!parts.signIn && /GitHub CLI/.test(problem);
            return { login: null, repos: [], problem: out ? 'Sign in to see your repos.' : problem, out };
          });
        return reply(200, {
          key,
          usual: tidy(usual),
          ...mine,
          recent: last,
          open: [...open].map(([name, o]) => ({ name, port: o.port }))
        });
      }
      const cover = /^\/covers\/([\w.-]+)\/([\w.-]+)\.png$/.exec(url.pathname);
      if (cover && isRepo(`${cover[1]}/${cover[2]}`)) {
        const back = /^[12]$/.exec(url.searchParams.get('back') ?? '')?.[0],
          png = await readFile(
            join(cacheOf(`${cover[1]}/${cover[2]}`), back ? `cover-${back}.png` : 'cover.png')
          ).catch(() => null);
        return png
          ? send(200, 'image/png', png, { 'cache-control': 'no-cache' })
          : send(404, 'text/plain', 'No picture.');
      }
      if (url.pathname === '/api/peek') {
        const name = nameOf(url.searchParams.get('name') ?? '');
        if (!isRepo(name)) return reply(400, { why: 'Enter a repo as owner/name.' });
        try {
          return reply(200, await parts.peek(name));
        } catch (e) {
          return reply(404, { why: explain(e, name).split('\n')[0] });
        }
      }
      return send(404, 'text/plain', 'Nothing here.');
    }
    const own = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
    if (
      request.method !== 'POST' ||
      !own.includes(request.headers.origin ?? '') ||
      request.headers['x-lookback-key'] !== key ||
      request.headers['content-type'] !== 'application/json'
    )
      return reply(403, { why: 'This request didn’t come from Lookback.' });
    let text = '';
    for await (const part of request) {
      text += String(part);
      if (text.length > 8000) return reply(413, { why: 'This is too long.' });
    }
    const said = (() => {
      try {
        return Object(JSON.parse(text)) as { name?: unknown; settings?: unknown; address?: unknown };
      } catch {
        return {};
      }
    })();
    if (url.pathname === '/api/shortcut') {
      try {
        return reply(200, { file: await parts.shortcut() });
      } catch (e) {
        return reply(409, { why: e instanceof Error ? e.message : String(e) });
      }
    }

    if (url.pathname === '/api/signin') {
      if (!parts.signIn) return reply(404, { why: 'Nothing here.' });
      try {
        await parts.signIn();
        return reply(200, {});
      } catch (e) {
        return reply(409, { why: explain(e, 'your repos').split('\n')[0] });
      }
    }

    const name = nameOf(String(said.name ?? '')),
      id = name.toLowerCase(),
      settings = tidy(said.settings);
    if (!isRepo(name)) return reply(400, { why: 'Enter a repo as owner/name.' });
    if (busy.has(id)) return reply(409, { why: `${name} is already opening.` });
    busy.add(id);
    try {
      if (url.pathname === '/api/record') {
        const address = String(said.address ?? '').trim();
        if (!/^https?:\/\/[^\s"<>]+$/.test(address))
          return reply(400, { why: 'Enter the URL of your app, such as https://example.com.' });
        const got = await parts.record(name, address, settings.language);
        // What is open now does not know the new data.
        await end(id);
        return reply(200, got);
      }
      if (url.pathname !== '/api/open') return reply(404, { why: 'Nothing here.' });
      const there = open.get(id);
      if (
        there &&
        JSON.stringify(there.settings) === JSON.stringify(settings) &&
        (settings.watch || Date.now() - there.since < FRESH)
      )
        return reply(200, { port: there.port, address: there.address });
      // The same project twice would use the same folders.
      await end(id);
      const now = await parts.open(name, settings, self());
      open.set(id, { ...now, settings, since: Date.now() });
      await remember(name, settings);
      return reply(200, { port: now.port, address: now.address });
    } catch (e) {
      return reply(409, { why: explain(e, name).split('\n')[0] });
    } finally {
      busy.delete(id);
    }
  }

  const listen = (port: number, tries: number): Promise<void> =>
    new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', fail);
        done();
      });
    }).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'EADDRINUSE' && tries && usual.port === undefined) return listen(port + 1, tries - 1);
      throw e;
    });
  await listen(usual.port ?? FIRST, 20);
  return self();
  function self(): Host {
    const { port } = server.address() as AddressInfo;
    return {
      port,
      address: at(port),
      close: () => {
        server.close();
        server.closeAllConnections();
        for (const o of open.values()) void o.close();
      }
    };
  }
}

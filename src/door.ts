// The local pages of Lookback act with somebody's GitHub session, and every user of a computer can reach a
// local address. So whoever opens them needs a word that only the person who started Lookback can read.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';

const same = (a: string, b: string) => {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const CLOSED =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Lookback</title><style>body{max-width:34rem;margin:18vh auto;padding:0 1.5rem;font:18px/1.5 system-ui,sans-serif;color-scheme:light dark}h1{font-size:2rem;line-height:1.15}</style><h1>Open Lookback from its own address</h1><p>Lookback wrote a longer address when it started, one with “door=” in it. Open that one. After that, this short one works too, in this browser.</p>';

export type Stop = { status: number; headers: Record<string, string>; text: string };

export class Door {
  readonly #word: string;
  constructor(word = randomBytes(24).toString('base64url')) {
    this.#word = word;
  }
  /** The same word every time, so that a page that is still open works again after Lookback was started anew. */
  static async of(folder: string): Promise<Door> {
    const file = join(folder, 'door'),
      known = await readFile(file, 'utf8').catch(() => '');
    if (/^[\w-]{32}$/.test(known)) return new Door(known);
    const door = new Door();
    await writeFile(file, door.#word, { mode: 0o600 });
    return door;
  }

  address(port: number, path = '/'): string {
    return `http://localhost:${port}${path}?door=${this.#word}`;
  }

  /** What to answer instead, or nothing when this one may come in. */
  stops(request: IncomingMessage, url: URL): Stop | null {
    // Browsers share cookies between all ports of a computer, so the name says which one it is for.
    const name = `lookback-${request.socket.localPort}`,
      given = url.searchParams.get('door');
    if (given !== null && same(given, this.#word)) {
      url.searchParams.delete('door');
      return {
        status: 303,
        headers: {
          location: `${url.pathname}${url.search}`,
          'set-cookie': `${name}=${this.#word}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000`
        },
        text: ''
      };
    }
    const kept =
      (request.headers.cookie ?? '')
        .split(/;\s*/)
        .find(c => c.startsWith(`${name}=`))
        ?.slice(name.length + 1) ?? '';
    if (same(kept, this.#word)) return null;
    return url.pathname === '/'
      ? {
          status: 403,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"
          },
          text: CLOSED
        }
      : {
          status: 403,
          headers: { 'content-type': 'application/json' },
          text: JSON.stringify({ why: 'Open Lookback from the address that it wrote when it started.' })
        };
  }
}

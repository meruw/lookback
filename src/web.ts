// Asks for files on the web without a browser. While pictures are taken, the browser itself has no way out:
// every file that a page needs is asked for here, so nothing leaves that nobody looked at.
import { request as plain, Agent as PlainAgent, type IncomingHttpHeaders } from 'node:http';
import { request as locked, Agent as LockedAgent } from 'node:https';
import { randomBytes } from 'node:crypto';
import { lookup as resolve } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

export type Got = { url: string; status: number; headers: Record<string, string>; body: Buffer };
export type Wish = {
  headers?: Record<string, string>;
  /** Bytes after which it is enough. */ most?: number;
  /** Milliseconds that it may take. */ patience?: number;
  signal?: AbortSignal;
  /** Only addresses that everybody can reach, and none in somebody's home. */ outside?: boolean;
};

/** Tells the local server that Lookback itself asks whether a page is there. No page can know it. */
export const VISIT = { 'x-lookback-visit': randomBytes(18).toString('base64url') };
/** Addresses that may do something when they are only opened, such as signing people out. */
export const HANDS_OFF = /(log|sign)[-_]?(out|off)|delete|remove|unsubscribe|(^|\/)api\//i;

const agents = {
  'http:': new PlainAgent({ keepAlive: true, maxSockets: 12 }),
  'https:': new LockedAgent({ keepAlive: true, maxSockets: 12 })
};
/** Addresses that only one computer, or one house, can reach. */
const HOUSE =
  /^(localhost|.*\.(localhost|local|internal|lan|home|test|example|invalid)|0\.0\.0\.0|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(1[6-9]|2\d|3[01])\..*|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\..*|\[?(::1?|f[cd][0-9a-f]{2}:.*|fe80:.*|::ffff:.*)\]?)$/i;
/** Whether everybody can reach this, going by its name. */
export const isOpen = (host: string): boolean => !HOUSE.test(host) && (isIP(host) > 0 || /\.[a-z]{2,}$/i.test(host));

/** Looks up a name and refuses what leads into somebody's home. The connection is made to exactly what was looked
 * at here: a name that is asked for twice may lead to two places. */
export const keepOut =
  (look: typeof resolve = resolve): LookupFunction =>
  (name, options, done) => {
    look(name, { ...options, all: true }, (error, all) => {
      if (error) return done(error, '', 4);
      if (!all.length || all.some(a => HOUSE.test(a.address)))
        return done(Object.assign(new Error('This address is on a private network.'), { code: 'EHOME' }), '', 4);
      // Some callers want every address, and others only one.
      if (options.all) (done as unknown as (e: null, all: { address: string; family: number }[]) => void)(null, all);
      else done(null, all[0]!.address, all[0]!.family);
    });
  };

/** Browsers know that every name below "localhost" is this computer. Some systems do not. */
const inside: LookupFunction = (_, options, done) => {
  if (options.all)
    (done as unknown as (e: null, all: { address: string; family: number }[]) => void)(null, [
      { address: '127.0.0.1', family: 4 }
    ]);
  else done(null, '127.0.0.1', 4);
};

const flat = (headers: IncomingHttpHeaders): Record<string, string> =>
  Object.fromEntries(
    Object.entries(headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? v.join('\n') : v]]))
  );
function unpack(body: Buffer, how: string | undefined): Buffer {
  switch (how?.trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return gunzipSync(body);
    case 'br':
      return brotliDecompressSync(body);
    case 'deflate':
      return inflateSync(body);
    default:
      return body;
  }
}
/** Reads one address. A redirect is an answer like any other. */
export function get(address: string, wish: Wish = {}): Promise<Got> {
  const { headers = {}, most = 80_000_000, patience = 20_000, signal, outside: far = false } = wish;
  return new Promise((done, fail) => {
    const url = new URL(address);
    let begun = false;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail(new Error('This isn’t a website address.'));
    if (far && !isOpen(url.hostname))
      return fail(Object.assign(new Error('This address is on a private network.'), { code: 'EHOME' }));
    const ask = (url.protocol === 'http:' ? plain : locked)(
      url,
      {
        method: 'GET',
        agent: agents[url.protocol],
        headers: { ...headers, 'accept-encoding': 'gzip, br' },
        ...(far ? { lookup: keepOut() } : /(^|\.)localhost$/.test(url.hostname) && { lookup: inside }),
        ...(signal && { signal })
      },
      answer => {
        begun = true;
        const parts: Buffer[] = [];
        let length = 0;
        answer.on('data', (part: Buffer) => {
          parts.push(part);
          length += part.length;
          if (length > most) {
            ask.destroy(new Error('The file is too large.'));
          }
        });
        answer.on('error', fail);
        answer.on('end', () => {
          const head = flat(answer.headers);
          try {
            const body = unpack(Buffer.concat(parts), head['content-encoding']);
            delete head['content-encoding'];
            delete head['content-length'];
            delete head['transfer-encoding'];
            delete head.connection;
            delete head['keep-alive'];
            done({ url: url.href, status: answer.statusCode ?? 0, headers: head, body });
          } catch (e) {
            fail(e instanceof Error ? e : new Error(String(e)));
          }
        });
      }
    );
    ask.setTimeout(patience, () => {
      ask.destroy(new Error('The site took too long to respond.'));
    });
    ask.on('error', (e: NodeJS.ErrnoException) => {
      // A server may close a connection that waited, in the same moment that it is used again. That says nothing about
      // the address, so it is asked once more. On a new connection the same thing is an answer.
      if (ask.reusedSocket && !begun && /^(ECONNRESET|EPIPE)$/.test(e.code ?? '')) get(address, wish).then(done, fail);
      else fail(e);
    });
    ask.end();
  });
}
/** Where an answer sends whoever asked, or nothing. */
export const onward = ({ status, headers, url }: Got): string | null =>
  status >= 300 && status < 400 && headers.location && URL.canParse(headers.location, url)
    ? new URL(headers.location, url).href
    : null;
/** Reads an address and goes where it leads. `may` says for every step whether it may be taken. */
export async function follow(address: string, wish: Wish = {}, may: (url: URL) => boolean = () => true): Promise<Got> {
  for (let at = address, hop = 0; hop < 8; hop++) {
    if (!may(new URL(at))) throw new Error('This redirects to another site.');
    const got = await get(at, wish),
      next = onward(got);
    if (!next) return got;
    at = next;
  }
  throw new Error('Too many redirects.');
}

/** Files of other websites, such as letters, libraries and pictures. Every version of an app asks for the same ones,
 * so they are asked for once. Then all versions are also compared with the same files in them. */
export class Shelf {
  readonly #files = new Map<string, { got: Promise<Got>; since: number; size: number }>();
  readonly #most: number;
  readonly #fresh: number;
  #size = 0;
  /** `most` is how many bytes are kept, and `fresh` for how many milliseconds. */
  constructor(most = 250_000_000, fresh = 30 * 60_000) {
    this.#most = most;
    this.#fresh = fresh;
  }
  take(key: string, ask: () => Promise<Got>): Promise<Got> {
    const old = this.#files.get(key);
    if (old && Date.now() - old.since < this.#fresh) return old.got;
    if (old) this.#drop(key);
    const file = { got: ask(), since: Date.now(), size: 0 };
    this.#files.set(key, file);
    file.got.then(
      ({ status, body }) => {
        if (this.#files.get(key) !== file) return;
        // What went wrong once may go right the next time.
        if (status !== 200) return this.#drop(key);
        file.size = body.length;
        this.#size += body.length;
        for (const [first] of this.#files) {
          if (this.#size <= this.#most) break;
          this.#drop(first);
        }
      },
      () => {
        if (this.#files.get(key) === file) this.#drop(key);
      }
    );
    return file.got;
  }
  #drop(key: string): void {
    this.#size -= this.#files.get(key)?.size ?? 0;
    this.#files.delete(key);
  }
}

#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { raise } from './alerts.ts';
import { Answers, record } from './answers.ts';
import { Builder } from './build.ts';
import { Camera } from './capture.ts';
import { film } from './film.ts';
import { GitHubDesk, GitHubHub, isRepo, readProject } from './github.ts';
import { Repo } from './repo.ts';
import { Restorer } from './restore.ts';
import { serve, type Host } from './server.ts';
import { checkFolder, share } from './share.ts';
import { Source } from './source.ts';
import { Album, viewsOf, type Version } from './timeline.ts';
import { explain } from './trouble.ts';
import { Turn } from './turn.ts';
import { Watcher } from './watch.ts';

const HELP = `Lookback shows what an app looked like at every commit.

  npx github:meruw/lookback <owner>/<repo> [options]

  --build            Build the versions that need it. Only for repositories you trust
  --restore          Allow going back to a version. Needs write access
  --record <url>     Show your app once, signed in, so that old versions have data
  --answers <file>   Keep what was recorded in this file
  --forget           Delete what was recorded
  --share <folder>   Save the history as a web page and exit
  --address <url>    Where that page will live, so that links to it show a picture
  --film <file.gif>  Save the history as an animated picture and exit
  --app <folder>     Folder of the web app, such as apps/web
  --env <file>       Public settings the app needs while building
  --page <path>      Page to follow, such as about/. Repeat it to follow several.
                     A screen behind clicks is written "/ > Start > Settings"
  --phone            Follow how it looks on a phone too
  --lang <language>  Language to ask the app for, such as en-US
  --max <number>     How many commits to go back (100, at most 1000)
  --jobs <number>    How many versions to prepare at the same time (at most 16)
  --port <number>    Port of the local app (4173, or the next one that is free)
  --watch            Keep looking, and add new versions while you work
  --alert            Open an issue on GitHub when a button, a field or a page is lost
  --once             Print the history and exit
  --version, --help`;
const stop = (text: string): never => { console.error(text); process.exit(1); };

const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        page: { type: 'string', multiple: true }, phone: { type: 'boolean', default: false }, max: { type: 'string', default: '100' }, port: { type: 'string' }, once: { type: 'boolean', default: false },
        build: { type: 'boolean', default: false }, app: { type: 'string' }, env: { type: 'string' }, restore: { type: 'boolean', default: false }, jobs: { type: 'string' },
        lang: { type: 'string' }, share: { type: 'string' }, film: { type: 'string' }, address: { type: 'string' }, record: { type: 'string' }, answers: { type: 'string' }, forget: { type: 'boolean' }, watch: { type: 'boolean', default: false }, alert: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' }
      }
    });
  } catch (e) { return stop(`${(e as Error).message.split('. ')[0]}. See --help.`); }
})();
if (values.version) { console.log((JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version); process.exit(0); }
if (values.help) { console.log(HELP); process.exit(0); }

const whole = (name: 'max' | 'port' | 'jobs', least: number, most: number, usual: number) => {
  const value = values[name] === undefined ? usual : Number(values[name]);
  return Number.isInteger(value) && value >= least && value <= most ? value : stop(`--${name} must be a number from ${least} to ${most}.`);
};
// People paste addresses, so those work too.
const name = (positionals[0] ?? '').replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/(\.git)?\/?$/, '');
if (!positionals.length) stop(HELP);
if (!isRepo(name)) stop(`"${positionals[0]}" is not the name of a repository. It looks like this: owner/repo`);
const max = whole('max', 1, 1000, 100), port = whole('port', 0, 65535, 4173), jobs = whole('jobs', 1, 16, values.build ? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))) : 4);
if (values.lang && !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(values.lang)) stop('--lang must be a language, such as en-US.');
if (values.record && !/^https?:\/\/[^\s"<>]+$/.test(values.record)) stop('--record must be the web address of your app, such as https://example.com.');
if (values.address && !/^https?:\/\/[^\s"<>]+$/.test(values.address)) stop('--address must be a web address, such as https://example.com/history.');
process.on('uncaughtException', error => { if (process.env.LOOKBACK_DEBUG) console.error(error); stop(explain(error, name)); });

const folder = values.share && resolve(values.share), reel = values.film && resolve(values.film);
if (reel && !/\.gif$/i.test(reel)) stop('--film must be a file that ends in .gif.');
if (folder) await checkFolder(folder).catch((e: Error) => stop(e.message));

const cache = join(process.env.LOOKBACK_CACHE || join(tmpdir(), 'lookback'), name.replace('/', '__').toLowerCase()), book = values.answers ? resolve(values.answers) : join(cache, 'answers.json');
if (values.forget) { await rm(book, { force: true }); console.log('What was recorded is gone.'); }
if (values.record) {
  await mkdir(dirname(book), { recursive: true });
  console.log('A window is opening. Sign in if you need to, go to the page you want to follow, wait until it is complete, and close the window.');
  const { count, last } = await record(values.record, book, { language: values.lang });
  console.log(`${count} ${count === 1 ? 'answer' : 'answers'} of your server written down. You ended at ${last}. Passwords and keys were left out, but what the pages show is in there: ${book}`);
}
const answers = await Answers.read(book), pages = values.page ?? [answers?.last ?? '/'];
if (values.answers && !answers) stop(`There is nothing recorded in ${book}. See --record.`);

const started = performance.now();
const [project, repo, camera] = await Promise.all([readProject(name, max), Repo.open(`https://github.com/${name}.git`, join(cache, 'repo.git')), Camera.open(values.lang)]);
camera.answers = answers;
const builder = new Builder(repo, cache, values.env && resolve(values.env));
const source = new Source(project, repo, viewsOf(pages).map(v => v.page), builder, values.build, values.app?.replace(/^[./\\]+|[/\\]+$/g, '').replaceAll('\\', '/'));
const album = new Album(join(cache, 'shots'), viewsOf(pages, values.phone), `${values.app ?? ''}${builder.tag && ` ${builder.tag}`}${values.lang ? ` in ${values.lang}` : ''}${answers ? ` with ${answers.print}` : ''}`);
if (values.restore && !project.writable) console.log('You cannot add to this repository, so going back is off.');
const turn = new Turn(), hub = new GitHubHub(name, project.branch, repo), restorer = values.restore && project.writable ? new Restorer(project, repo, hub, turn) : null;
/** Another camera for later, with the same settings as the first one. */
const studio = async () => { const c = await Camera.open(values.lang); c.answers = answers; return c; };
const watcher = values.watch && !values.once && !values.share && !values.film ? new Watcher(project, repo, source, album, studio, () => hub.head(), turn) : null;
const open = async (at: number, tries: number): Promise<Host> => serve(project, source, album, at, restorer, studio, watcher).catch((e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE' && tries && values.port === undefined) return open(at + 1, tries - 1);
  throw e;
});
const host = await open(port, 20);
console.log(`Lookback is open at http://localhost:${host.port}`);

const t = await album.fill(project, source, camera, jobs).finally(() => builder.tidy());
console.log(`${project.commits.length} commits became ${t.versions.length} versions you can see, in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
const alone = t.versions.filter(v => v.looks.some(l => l?.alone)).length;
if (alone) console.log(`  ${alone} of them asked for data from a server that is not running here, so they may look emptier than they were.${answers ? '' : ' With --record you can show your app once and fill them in.'}`);
for (const f of t.failed.slice(0, 12)) console.log(`  No picture for ${f.sha.slice(0, 7)}: ${f.why}`);
if (t.failed.length > 12) console.log(`  And ${t.failed.length - 12} more without a picture.`);
if (values.once) {
  for (const v of t.versions) {
    console.log(`\n${v.date.slice(0, 10)}  ${v.sha.slice(0, 7)}  ${v.title}`);
    for (const [i, { name: page, screen }] of t.views.entries()) {
      const look = v.looks[i];
      if (t.views.length > 1 && look && (look.changes.length || look.differs >= .002)) console.log(` ${page}, ${screen}`);
      for (const c of look?.changes ?? []) console.log(`   ${c.type.padEnd(8)}${c.text}`);
    }
    if (v.unseen.length) console.log(`   + ${v.unseen.length} ${v.unseen.length === 1 ? 'commit' : 'commits'} nobody would notice`);
  }
}
if (folder && !t.versions.length) stop(`There is nothing to share. ${t.failed[0]?.why ?? 'This project has no web page to open.'}`);
/** Says on GitHub what was lost since the last time. */
const alert = async (picture?: (v: Version, view: number) => string | null) => {
  const { opened, closed } = await raise(project, album, new GitHubDesk(name), join(cache, 'alerts.json'), picture);
  for (const issue of opened) console.log(`Something was lost: https://github.com/${name}/issues/${issue}`);
  for (const issue of closed) console.log(`It is back, so this was closed: https://github.com/${name}/issues/${issue}`);
};
if (values.alert && !folder && t.versions.length) await alert();
if (folder && t.versions.length) {
  const { count: shared, picture } = await share(project, album, camera, folder, values.address);
  // What cannot be said on GitHub must not keep the page from being published.
  if (values.alert) await alert(picture).catch((e: unknown) => { console.error(`The alert could not be written. ${explain(e, name)}`); process.exitCode = 0; });
  console.log(`\nThe history is in ${folder}. Put that folder on any website to share it.`);
  console.log(`Whoever opens it sees ${shared} ${shared === 1 ? 'picture' : 'pictures'} of ${name} and the titles of their commits${project.hidden ? ', although the repository is private' : ''}.${answers ? ' They show the data you recorded.' : ''}`);
}
if (reel) {
  if (!t.versions.length) stop(`There is nothing to film. ${t.failed[0]?.why ?? 'This project has no web page to open.'}`);
  const { gif, seconds, width, height } = await film(camera, `http://localhost:${host.port}`);
  await writeFile(reel, gif);
  console.log(`\nThe film is in ${reel}: ${seconds.toFixed(0)} seconds, ${width} by ${height}, ${(gif.length / 1e6).toFixed(1)} MB.`);
}
await camera.close();
if (values.once || folder || reel) host.close();
if (watcher && t.versions.length) {
  console.log('Watching for new versions. Press Ctrl+C to stop.');
  watcher.start(20, async versions => {
    for (const v of versions) console.log(`New: ${v.title}${v.looks.flatMap(l => l?.changes ?? []).filter(c => c.loud).map(c => `\n  ${c.type === 'gone' ? 'Gone: ' : ''}${c.text}`).join('')}`);
    if (values.alert) await alert().catch((e: unknown) => { console.error(explain(e, name)); });
  });
}

#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Answers, record } from './answers.ts';
import { shortcut, show } from './desktop.ts';
import { film } from './film.ts';
import { isRepo, peek, readMine } from './github.ts';
import { home } from './home.ts';
import { bookOf, Session, type Settings } from './session.ts';
import { address, portrait, warning } from './portrait.ts';
import { checkFolder, share } from './share.ts';
import { explain } from './trouble.ts';

const HELP = `Lookback shows what an app looked like at every commit.

  npx github:meruw/lookback                          Choose a project in your browser
  npx github:meruw/lookback <owner>/<repo> [options]

  --build            Build the versions that need it. Only for repositories you trust
  --restore          Allow changes on GitHub: go back, undo, change words, keep a try-out, save a wish
  --record <url>     Show your app once, signed in, so that old versions have data
  --answers <file>   Keep what was recorded in this file
  --forget           Delete what was recorded
  --week             Write on GitHub what changed since the last time, with pictures, and exit
  --share <folder>   Save the history as a web page and exit
  --address <url>    Where that page will live, so that links to it show a picture
  --film <file.gif>  Save the history as an animated picture and exit
  --picture <file>   Save how the app looks today as a .webp or .png for a README, and exit
  --readme           Keep such a picture on GitHub, on a branch called lookback, and exit
  --app <folder>     Folder of the web app, such as apps/web
  --env <file>       Public settings the app needs while building
  --page <path>      Page to follow, such as about/. Repeat it to follow several.
                     A screen behind clicks is written "/ > Start > Settings",
                     and one behind a form "/ > Your name: Ana > Next"
  --phone            Follow how it looks on a phone too
  --dark             Follow how it looks in the dark too
  --also <language>  Follow it in another language too, such as es. Repeat it for several
  --lang <language>  Language to ask the app for, such as en-US
  --max <number>     How many commits to go back (100, at most 1000)
  --jobs <number>    How many versions to prepare at the same time (at most 16)
  --port <number>    Port of the local app (4173, or the next one that is free)
  --watch            Keep looking, and add new versions while you work
  --alert            Open an issue on GitHub when a button, a field or a page is lost
  --pull <number>    Say on this pull request how the app would look with it, and exit
  --once             Print the history and exit
  --version, --help`;
const stop = (text: string): never => { console.error(text); process.exit(1); };

const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        page: { type: 'string', multiple: true }, phone: { type: 'boolean', default: false }, dark: { type: 'boolean', default: false }, also: { type: 'string', multiple: true }, max: { type: 'string', default: '100' }, port: { type: 'string' }, once: { type: 'boolean', default: false },
        build: { type: 'boolean', default: false }, app: { type: 'string' }, env: { type: 'string' }, restore: { type: 'boolean', default: false }, jobs: { type: 'string' },
        lang: { type: 'string' }, share: { type: 'string' }, film: { type: 'string' }, picture: { type: 'string' }, readme: { type: 'boolean', default: false }, week: { type: 'boolean', default: false }, address: { type: 'string' }, record: { type: 'string' }, answers: { type: 'string' }, forget: { type: 'boolean' }, watch: { type: 'boolean', default: false }, alert: { type: 'boolean', default: false }, pull: { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' }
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
if (positionals.length && !isRepo(name)) stop(`"${positionals[0]}" is not the name of a repository. It looks like this: owner/repo`);
const max = whole('max', 1, 1000, 100), port = whole('port', 0, 65535, 4173), jobs = values.jobs === undefined ? undefined : whole('jobs', 1, 16, 4);
for (const [name, value] of [['lang', values.lang], ...(values.also ?? []).map(l => ['also', l])]) if (value && !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(value)) stop(`--${name} must be a language, such as en-US.`);
if (values.record && !/^https?:\/\/[^\s"<>]+$/.test(values.record)) stop('--record must be the web address of your app, such as https://example.com.');
if (values.address && !/^https?:\/\/[^\s"<>]+$/.test(values.address)) stop('--address must be a web address, such as https://example.com/history.');
const pull = values.pull === undefined ? null : Number(values.pull);
if (pull !== null && !(Number.isInteger(pull) && pull > 0)) stop('--pull must be the number of a pull request, such as 12.');
process.on('uncaughtException', error => { if (process.env.LOOKBACK_DEBUG) console.error(error); stop(explain(error, name)); });

const chosen: Settings = { build: values.build, restore: values.restore, phone: values.phone, dark: values.dark, languages: values.also, watch: values.watch, alert: values.alert, pages: values.page, app: values.app, env: values.env, language: values.lang, answers: values.answers, max, jobs, port: values.port === undefined ? undefined : port };
if (!positionals.length) {
  if (values.once || values.share || values.film || values.picture || values.readme || values.week || values.record || values.forget || values.answers || values.alert || pull) stop('Say which project, such as owner/repo. See --help.');
  const host = await home(chosen, {
    mine: readMine, peek, shortcut,
    record: async (name, address, language) => { const book = bookOf(name); await mkdir(dirname(book), { recursive: true }); return record(address, book, { language }); },
    open: async (name, settings, at) => {
      const session = await Session.open(name, { ...settings, jobs, env: values.env }, text => { console.log(text); }, at);
      console.log(`${name} is open at http://localhost:${session.host.port}`);
      void session.filled.then(() => session.cover()).catch((e: unknown) => { console.error(explain(e, name)); }).then(() => session.rest()).then(() => { session.watch(); });
      return { port: session.host.port, settings, close: () => session.close() };
    }
  });
  console.log(`Lookback is open at http://localhost:${host.port}\nChoose a project there. Press Ctrl+C to stop.`);
  // Not when a program started it, because nobody would see the window.
  if (process.stdout.isTTY) show(`http://localhost:${host.port}`);
} else await (pull ? picture(pull) : project());

/** Only the newest version matters here, so the rest of the history stays closed. */
async function picture(pull: number): Promise<void> {
  const session = await Session.open(name, { ...chosen, max: 1, restore: false, watch: false });
  try {
    await session.filled;
    const { url, text, torn } = await session.pull(pull), summary = process.env.GITHUB_STEP_SUMMARY;
    console.log(url ? `${text}\n\nWritten on GitHub: ${url}` : text);
    if (summary) await appendFile(summary, `${text}\n`);
    // Where no sign can be put, the run itself is the sign.
    if (torn && process.env.GITHUB_ACTIONS) process.exitCode = 1;
  } finally { await session.close(); }
}

async function project(): Promise<void> {
  const folder = values.share && resolve(values.share), reel = values.film && resolve(values.film);
  if (reel && !/\.gif$/i.test(reel)) stop('--film must be a file that ends in .gif.');
  const frame = values.picture && resolve(values.picture);
  if (frame && !/\.(webp|png)$/i.test(frame)) stop('--picture must be a file that ends in .webp or .png.');
  if (folder) await checkFolder(folder).catch((e: Error) => stop(e.message));

  const book = bookOf(name, values.answers);
  if (values.forget) { await rm(book, { force: true }); console.log('What was recorded is gone.'); }
  if (values.record) {
    await mkdir(dirname(book), { recursive: true });
    console.log('A window is opening. Sign in if you need to, go to the page you want to follow, wait until it is complete, and close the window.');
    const { count, last } = await record(values.record, book, { language: values.lang });
    console.log(`${count} ${count === 1 ? 'answer' : 'answers'} of your server written down. You ended at ${last}. Passwords and keys were left out, but what the pages show is in there: ${book}`);
  }
  if (values.answers && !await Answers.read(book)) stop(`There is nothing recorded in ${book}. See --record.`);

  const started = performance.now(), brief = values.once || !!folder || !!reel || !!frame || values.readme || values.week;
  const session = await Session.open(name, { ...chosen, watch: values.watch && !brief }, text => { console.log(text); });
  const { project, album, camera, host, answers } = session;
  console.log(`Lookback is open at http://localhost:${host.port}`);

  const t = await session.filled;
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
    const wrong = t.views.map((view, i) => ({ view, all: album.checkup(i).filter(p => p.until === null) })).filter(w => w.all.length);
    if (wrong.length) console.log('\nNot right today');
    for (const { view: { name: page, screen }, all } of wrong) {
      if (t.views.length > 1) console.log(` ${page}, ${screen}`);
      for (const p of all) console.log(`   since ${p.began.date.slice(0, 10)}  ${p.began.sha.slice(0, 7)}  ${p.text}`);
    }
  }
  const torn = values.once ? (await session.promises.list().catch(() => [])).filter(p => p.state === 'broken') : [];
  if (torn.length) console.log(`\nWhat must stay and does not\n${torn.map(p => `   since ${p.since!.date.slice(0, 10)}  ${p.since!.sha.slice(0, 7)}  ${p.text}: ${p.why}`).join('\n')}`);
  if (folder && !t.versions.length) stop(`There is nothing to share. ${t.failed[0]?.why ?? 'This project has no web page to open.'}`);
  if (values.alert && !folder && t.versions.length) await session.alert();
  if (folder && t.versions.length) {
    const { count: shared, picture } = await share(project, album, camera, folder, values.address);
    // What cannot be said on GitHub must not keep the page from being published.
    if (values.alert) await session.alert(picture).catch((e: unknown) => { console.error(`The alert could not be written. ${explain(e, name)}`); process.exitCode = 0; });
    console.log(`\nThe history is in ${folder}. Put that folder on any website to share it.`);
    console.log(`Whoever opens it sees ${shared} ${shared === 1 ? 'picture' : 'pictures'} of ${name} and the titles of their commits${project.hidden ? ', although the repository is private' : ''}.${answers ? ' They show the data you recorded.' : ''}`);
  }
  if (frame) {
    if (!t.versions.length) stop(`There is nothing to show. ${t.failed[0]?.why ?? 'This project has no web page to open.'}`);
    await writeFile(frame, await portrait(album, camera, /png$/i.test(frame) ? 'image/png' : 'image/webp'));
    console.log(`\nThe picture is in ${frame}.`);
  }
  if (values.readme && t.versions.length) {
    // As with alerts: the page is worth publishing, whatever happens to the picture.
    await session.hang().then(fresh => { console.log(`\n${fresh ? 'The picture for the README is up to date again' : 'The picture for the README did not change'}: ${address(name)}\n${warning(project, answers !== null)}`); }, (e: unknown) => { console.error(`The picture for the README could not be put on GitHub. ${explain(e, name)}`); });
  }
  if (values.week && t.versions.length) {
    // Whatever starts this run, a letter more than once a week would be too many. Only a person may ask for one.
    const often = !!process.env.GITHUB_ACTIONS && process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch';
    await session.week(often ? 6.5 : 0).then(({ url, text }) => { console.log(`\n${text}${url ? `\n\nOn GitHub: ${url}` : ''}`); }, (e: unknown) => { console.error(`The letter of this week could not be written. ${explain(e, name)}`); });
  }
  if (reel) {
    if (!t.versions.length) stop(`There is nothing to film. ${t.failed[0]?.why ?? 'This project has no web page to open.'}`);
    const { gif, seconds, width, height } = await film(camera, `http://localhost:${host.port}`);
    await writeFile(reel, gif);
    console.log(`\nThe film is in ${reel}: ${seconds.toFixed(0)} seconds, ${width} by ${height}, ${(gif.length / 1e6).toFixed(1)} MB.`);
  }
  await session.rest();
  if (brief) await session.close();
  else if (session.watcher && t.versions.length) {
    console.log('Watching for new versions. Press Ctrl+C to stop.');
    session.watch();
  }
}

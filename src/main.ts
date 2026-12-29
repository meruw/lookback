#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { Answers, record } from './answers.ts';
import { endAll } from './build.ts';
import { shortcut, show } from './desktop.ts';
import { Door } from './door.ts';
import { film } from './film.ts';
import { cloneAt } from './here.ts';
import { peek, readMine } from './github.ts';
import { home } from './home.ts';
import { HELP, options, Wrong, type Options } from './options.ts';
import { address, portrait, warning } from './portrait.ts';
import { canSignIn, settle, signIn } from './signin.ts';
import { bookOf, ownCache, Session } from './session.ts';
import { checkFolder, share } from './share.ts';
import { count, history, sum, torn, wrong } from './tell.ts';
import { explain } from './trouble.ts';

/** Titles of commits come from anybody. In a terminal, some signs move the cursor or change its colors. */
const say = (text: string) => {
  console.log(text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ''));
};
const stop = (text: string): never => {
  console.error(text);
  process.exit(1);
};

const { here, pull, values, settings, ...asked } = ((): Options => {
  try {
    return options(process.argv.slice(2));
  } catch (e) {
    if (e instanceof Wrong) return stop(e.message);
    throw e;
  }
})();
const name = here === null ? asked.name : await repoOf(here);
// Whatever ends this program ends the builds that it started too.
process.on('exit', endAll);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(signal, () => {
    process.exit(130);
  });
process.on('uncaughtException', error => {
  if (process.env.LOOKBACK_DEBUG) console.error(error);
  stop(explain(error, name ?? 'your repos'));
});

if (values.version) {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  say(version);
} else if (values.help) say(HELP);
else if (name === null) await choose();
else {
  await enter();
  if (pull !== null) await comment(name, pull);
  else if (values.check) await check(name);
  else await project(name);
}

/** Somebody without the GitHub CLI signs in in the browser, once. Where that does not work, what comes next says what
 * is missing. */
async function enter(): Promise<void> {
  if ((await settle()) || !process.stdout.isTTY || !(await canSignIn())) return;
  say('Sign in to GitHub in the window that opens.');
  await signIn();
}

/** The start page, where people choose a project. It opens each one as this command would. */
async function choose(): Promise<void> {
  const host = await home(settings, {
    mine: readMine,
    peek,
    shortcut,
    signIn: (await canSignIn()) ? signIn : null,
    door: await Door.of(await ownCache()),
    record: async (name, address, language) => {
      const book = bookOf(name);
      await mkdir(dirname(book), { recursive: true });
      return record(address, book, { language });
    },
    open: async (name, chosen, at) => {
      const session = await Session.open(name, { ...chosen, jobs: settings.jobs, env: settings.env }, say, at);
      say(`${name} is running at ${session.host.address}`);
      void session.filled
        .then(() => session.cover())
        .catch((e: unknown) => {
          console.error(explain(e, name));
        })
        .then(() => session.rest())
        .then(() => {
          session.watch();
        });
      const { port, address } = session.host;
      return { port, address, settings: chosen, close: () => session.close() };
    }
  });
  say(`Lookback is running at ${host.address}\nPress Ctrl+C to stop.`);
  // Not when a program started it, because nobody would see the window.
  if (process.stdout.isTTY) show(host.address);
}

/** The project that a folder is a copy of. */
async function repoOf(folder: string): Promise<string> {
  const found = await cloneAt(resolve(folder.replace(/^~(?=$|[\\/])/, homedir())));
  if (!found) return stop('There’s no Git repo in this folder.');
  return found.repos[0] ?? stop('This folder isn’t connected to a repo on GitHub.');
}

/** Says what is not committed yet does to the app. The code is the end of a command that others can use. */
async function check(name: string): Promise<void> {
  const session = await Session.open(name, { ...settings, max: 1, restore: false, watch: false });
  try {
    await session.filled;
    const { text, bad } = await session.check();
    say(text);
    if (bad) process.exitCode = 1;
  } finally {
    await session.close();
  }
}

/** Says on a pull request how the app would look with it. Only the newest version matters for that, so the rest of
 * the history stays closed. */
async function comment(name: string, pull: number): Promise<void> {
  const session = await Session.open(name, { ...settings, max: 1, restore: false, watch: false });
  try {
    await session.filled;
    const { url, text, torn } = await session.pull(pull);
    say(url ? `${text}\n\nWritten on GitHub: ${url}` : text);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
    // Where no sign can be put, the run itself is the sign.
    if (torn && process.env.GITHUB_ACTIONS) process.exitCode = 1;
  } finally {
    await session.close();
  }
}

/** Opens one project. With an option that asks for something, it makes that and exits. */
async function project(name: string): Promise<void> {
  const { once, readme, week, alert } = values;
  const [folder, reel, frame] = [values.share, values.film, values.picture].map(p => (p ? resolve(p) : null));
  const brief = once || !!folder || !!reel || !!frame || readme || week;
  if (folder) await checkFolder(folder).catch((e: Error) => stop(e.message));
  await recording(name);

  const started = performance.now();
  const session = await Session.open(name, { ...settings, watch: settings.watch && !brief }, say);
  const { host, album } = session;
  const writes = Object.entries({ alert, readme, week }).flatMap(([option, on]) => (on ? [`--${option}`] : []));
  if (writes.length && !session.mine) {
    await session.close();
    stop(`You don’t have write access to ${name}. Remove ${writes.join(' and ')}.`);
  }
  if (!brief) say(`Lookback is running at ${host.address}`);

  const { versions } = await session.filled;
  for (const line of sum(session, (performance.now() - started) / 1000)) say(line);
  if (once) for (const line of [...history(album.timeline), ...wrong(session), ...(await torn(session))]) say(line);
  if (versions.length) {
    if (folder) await publish(session, folder);
    else if (alert) await session.alert();
    if (frame) await picture(session, frame);
    if (readme) await attempt(session, 'The README screenshot couldn’t be saved.', hang);
    if (week) await attempt(session, 'The weekly summary couldn’t be posted.', letter);
    if (reel) await movie(session, reel);
  } else if (brief) process.exitCode = 1;

  await session.rest();
  if (brief) await session.close();
  else if (session.watcher && versions.length) {
    say('Watching for new commits. Press Ctrl+C to stop.');
    session.watch();
  }
}

/** Writes down what the server of an app says, or forgets it. */
async function recording(name: string): Promise<void> {
  const book = bookOf(name, values.answers);
  if (values.forget) {
    await rm(book, { force: true });
    say('The recording was deleted.');
  }
  if (values.record) {
    await mkdir(dirname(book), { recursive: true });
    say(
      'A window will open. Log in if you have to, open the page you want, wait until it’s loaded and close the window.'
    );
    const { count: n, last } = await record(values.record, book, { language: values.lang });
    say(
      `${count(n, 'answer', 'answers')} of your server written down. You ended at ${last}. Passwords and keys were left out, but what the pages show is in there: ${book}`
    );
  }
  if (values.answers && !values.forget && !(await Answers.read(book)))
    stop(`There’s no recording in ${book}. See --record.`);
}

/** Does something on GitHub that may fail. The page that is saved in the same run is worth publishing anyway, so then
 * it is only told. */
async function attempt(session: Session, otherwise: string, job: (session: Session) => Promise<void>): Promise<void> {
  try {
    await job(session);
  } catch (e) {
    const why = `${otherwise} ${explain(e, session.name)}`;
    console.error(process.env.GITHUB_ACTIONS ? `::warning title=Lookback::${why.replaceAll('\n', ' ')}` : why);
    if (!values.share) process.exitCode = 1;
  }
}

async function publish(session: Session, folder: string): Promise<void> {
  const { project, album, camera, answers } = session;
  const { count: shared, picture } = await share(project, album, camera, folder, values.address);
  if (values.alert) await attempt(session, 'The alert couldn’t be posted.', () => session.alert(picture));
  say(`\nSaved to ${folder}. Upload the folder to any web host to share it.`);
  say(
    `It contains ${count(shared, 'screenshot', 'screenshots')} of ${session.name}, their text and the commit titles${project.hidden ? '. The repo is private, but this page isn’t' : ''}.${answers ? ' Your recorded data is visible in the screenshots.' : ''}`
  );
}

async function picture({ album, camera }: Session, file: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, await portrait(album, camera, /png$/i.test(file) ? 'image/png' : 'image/webp'));
  say(`\nSaved to ${file}.`);
}

async function hang(session: Session): Promise<void> {
  const fresh = await session.hang();
  say(
    `\nREADME screenshot ${fresh ? 'updated' : 'unchanged'}: ${address(session.name)}\n${warning(session.project, session.answers !== null)}`
  );
}

async function letter(session: Session): Promise<void> {
  // Whatever starts this run, a letter more than once a week would be too many. Only a person may ask for one.
  const often = !!process.env.GITHUB_ACTIONS && process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch';
  const { url, text } = await session.week(often ? 6.5 : 0);
  say(`\n${text}${url ? `\n\nOn GitHub: ${url}` : ''}`);
}

async function movie({ camera, host }: Session, file: string): Promise<void> {
  const { gif, seconds, width, height } = await film(camera, host.address);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, gif);
  say(`\nSaved to ${file}: ${seconds.toFixed(0)} seconds, ${width} × ${height}, ${(gif.length / 1e6).toFixed(1)} MB.`);
}

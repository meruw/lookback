#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Answers, record } from './answers.ts';
import { endAll } from './build.ts';
import { shortcut, show } from './desktop.ts';
import { Door } from './door.ts';
import { film } from './film.ts';
import { peek, readMine } from './github.ts';
import { home } from './home.ts';
import { HELP, options, Wrong, type Options } from './options.ts';
import { address, portrait, warning } from './portrait.ts';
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

const { name, pull, values, settings } = ((): Options => {
  try {
    return options(process.argv.slice(2));
  } catch (e) {
    if (e instanceof Wrong) return stop(e.message);
    throw e;
  }
})();
// Whatever ends this program ends the builds that it started too.
process.on('exit', endAll);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(signal, () => {
    process.exit(130);
  });
process.on('uncaughtException', error => {
  if (process.env.LOOKBACK_DEBUG) console.error(error);
  stop(explain(error, name ?? 'your projects'));
});

if (values.version) {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  say(version);
} else if (values.help) say(HELP);
else if (name === null) await choose();
else if (pull !== null) await comment(name, pull);
else await project(name);

/** The start page, where people choose a project. It opens each one as this command would. */
async function choose(): Promise<void> {
  const host = await home(settings, {
    mine: readMine,
    peek,
    shortcut,
    door: await Door.of(await ownCache()),
    record: async (name, address, language) => {
      const book = bookOf(name);
      await mkdir(dirname(book), { recursive: true });
      return record(address, book, { language });
    },
    open: async (name, chosen, at) => {
      const session = await Session.open(name, { ...chosen, jobs: settings.jobs, env: settings.env }, say, at);
      say(`${name} is open at ${session.host.address}`);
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
  say(`Lookback is open at ${host.address}\nChoose a project there. Press Ctrl+C to stop.`);
  // Not when a program started it, because nobody would see the window.
  if (process.stdout.isTTY) show(host.address);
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
    stop(`You cannot add to ${name}, so Lookback writes nothing there. Leave out ${writes.join(' and ')}.`);
  }
  if (!brief) say(`Lookback is open at ${host.address}`);

  const { versions } = await session.filled;
  for (const line of sum(session, (performance.now() - started) / 1000)) say(line);
  if (once) for (const line of [...history(album.timeline), ...wrong(session), ...(await torn(session))]) say(line);
  if (versions.length) {
    if (folder) await publish(session, folder);
    else if (alert) await session.alert();
    if (frame) await picture(session, frame);
    if (readme) await attempt(session, 'The picture for the README could not be put on GitHub.', hang);
    if (week) await attempt(session, 'The letter of this week could not be written.', letter);
    if (reel) await movie(session, reel);
  } else if (brief) process.exitCode = 1;

  await session.rest();
  if (brief) await session.close();
  else if (session.watcher && versions.length) {
    say('Watching for new versions. Press Ctrl+C to stop.');
    session.watch();
  }
}

/** Writes down what the server of an app says, or forgets it. */
async function recording(name: string): Promise<void> {
  const book = bookOf(name, values.answers);
  if (values.forget) {
    await rm(book, { force: true });
    say('What was recorded is gone.');
  }
  if (values.record) {
    await mkdir(dirname(book), { recursive: true });
    say(
      'A window is opening. Sign in if you need to, go to the page you want to follow, wait until it is complete, and close the window.'
    );
    const { count: n, last } = await record(values.record, book, { language: values.lang });
    say(
      `${count(n, 'answer', 'answers')} of your server written down. You ended at ${last}. Passwords and keys were left out, but what the pages show is in there: ${book}`
    );
  }
  if (values.answers && !values.forget && !(await Answers.read(book)))
    stop(`There is nothing recorded in ${book}. See --record.`);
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
  if (values.alert) await attempt(session, 'The alert could not be written.', () => session.alert(picture));
  say(`\nThe history is in ${folder}. Put that folder on any website to share it.`);
  say(
    `Whoever opens it sees ${count(shared, 'picture', 'pictures')} of ${session.name}, the words on them and the titles of their commits${project.hidden ? ', although the repository is private' : ''}.${answers ? ' They show the data you recorded.' : ''}`
  );
}

async function picture({ album, camera }: Session, file: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, await portrait(album, camera, /png$/i.test(file) ? 'image/png' : 'image/webp'));
  say(`\nThe picture is in ${file}.`);
}

async function hang(session: Session): Promise<void> {
  const fresh = await session.hang();
  say(
    `\nThe picture for the README ${fresh ? 'is up to date again' : 'did not change'}: ${address(session.name)}\n${warning(session.project, session.answers !== null)}`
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
  say(
    `\nThe film is in ${file}: ${seconds.toFixed(0)} seconds, ${width} by ${height}, ${(gif.length / 1e6).toFixed(1)} MB.`
  );
}

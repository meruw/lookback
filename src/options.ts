// Reads what people write after the name of the command, and says in one sentence what is wrong with it.
import { parseArgs } from 'node:util';
import { isRepo } from './github.ts';
import type { Settings } from './session.ts';

export const HELP = `Lookback shows what an app looked like at every commit.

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
  --branch <name>    Follow another branch than the main one, such as gh-pages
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

/** Something is wrong with what people wrote. */
export class Wrong extends Error {}
const wrong = (text: string): never => {
  throw new Wrong(text);
};

function read(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        page: { type: 'string', multiple: true },
        phone: { type: 'boolean', default: false },
        dark: { type: 'boolean', default: false },
        also: { type: 'string', multiple: true },
        max: { type: 'string', default: '100' },
        port: { type: 'string' },
        once: { type: 'boolean', default: false },
        build: { type: 'boolean', default: false },
        branch: { type: 'string' },
        app: { type: 'string' },
        env: { type: 'string' },
        restore: { type: 'boolean', default: false },
        jobs: { type: 'string' },
        lang: { type: 'string' },
        share: { type: 'string' },
        film: { type: 'string' },
        picture: { type: 'string' },
        readme: { type: 'boolean', default: false },
        week: { type: 'boolean', default: false },
        address: { type: 'string' },
        record: { type: 'string' },
        answers: { type: 'string' },
        forget: { type: 'boolean', default: false },
        watch: { type: 'boolean', default: false },
        alert: { type: 'boolean', default: false },
        pull: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false }
      }
    });
  } catch (e) {
    return wrong(`${(e as Error).message.split('. ')[0]}. See --help.`);
  }
}
export type Values = ReturnType<typeof read>['values'];
export type Options = {
  /** The project, or nothing when people choose it in the browser. */
  name: string | null;
  pull: number | null;
  values: Values;
  settings: Settings;
};

/** A language as browsers write it, such as "es" or "en-US". */
export const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i;
const ADDRESS = /^https?:\/\/[^\s"<>]+$/;
/** The terminal that comes with Git for Windows takes a "/" at the beginning for a folder of its own. */
const unfold = (page: string) => page.replace(/^[a-z]:\/(?:[^/]+\/)*?git\//i, '/');

export function options(args: string[]): Options {
  // "-help" would be five options of one letter.
  const { values, positionals } = read(args.map(a => (/^-(help|version)$/.test(a) ? `-${a}` : a)));
  const whole = (option: 'max' | 'port' | 'jobs', least: number, most: number): number | undefined => {
    if (values[option] === undefined) return undefined;
    const value = Number(values[option]);
    return Number.isInteger(value) && value >= least && value <= most
      ? value
      : wrong(`--${option} must be a number from ${least} to ${most}.`);
  };
  if (positionals.length > 1)
    wrong(
      `Lookback opens one project at a time. Leave out "${positionals[1]}", or put quotes around words with spaces.`
    );
  // People paste addresses, also of a file or a branch.
  const name =
    positionals[0]
      ?.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
      .replace(/^([^/]+\/[^/?#]+)[/?#].*$/, '$1')
      .replace(/(\.git)?\/?$/, '') ?? null;
  if (name !== null && !isRepo(name))
    wrong(`"${positionals[0]}" is not the name of a repository. It looks like this: owner/repo`);
  for (const [option, language] of [['lang', values.lang], ...(values.also ?? []).map(l => ['also', l])])
    if (language && !LANGUAGE.test(language)) wrong(`--${option} must be a language, such as en-US.`);
  if (values.record && !ADDRESS.test(values.record))
    wrong('--record must be the web address of your app, such as https://example.com.');
  if (values.address && !ADDRESS.test(values.address))
    wrong('--address must be a web address, such as https://example.com/history.');
  if (values.film && !/\.gif$/i.test(values.film)) wrong('--film must be a file that ends in .gif.');
  if (values.picture && !/\.(webp|png)$/i.test(values.picture))
    wrong('--picture must be a file that ends in .webp or .png.');
  if (values.pull !== undefined && !/^[1-9]\d{0,8}$/.test(values.pull))
    wrong('--pull must be the number of a pull request, such as 12.');
  const { once, share, film, picture, readme, week, record, forget, answers, alert, pull, branch } = values;
  if (
    name === null &&
    (once || share || film || picture || readme || week || record || forget || answers || alert || pull || branch)
  )
    wrong('Say which project, such as owner/repo. See --help.');
  return {
    name,
    pull: pull === undefined ? null : Number(pull),
    values,
    settings: {
      build: values.build,
      restore: values.restore,
      phone: values.phone,
      dark: values.dark,
      languages: values.also,
      watch: values.watch,
      alert,
      pages: values.page?.map(unfold),
      branch,
      app: values.app,
      env: values.env,
      language: values.lang,
      answers,
      max: whole('max', 1, 1000),
      jobs: whole('jobs', 1, 16),
      port: whole('port', 0, 65535)
    }
  };
}

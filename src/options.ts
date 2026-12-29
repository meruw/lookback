// Reads what people write after the name of the command, and says in one sentence what is wrong with it.
import { parseArgs } from 'node:util';
import { isRepo } from './github.ts';
import type { Settings } from './session.ts';

export const HELP = `Lookback shows screenshots of a web app at every commit.

  npx github:meruw/lookback                          Choose a repo in your browser
  npx github:meruw/lookback <owner>/<repo> [options]
  npx github:meruw/lookback .                        The repo of the folder you’re in

  --build            Build versions that need it. Runs the project's code
  --restore          Allow changes: undo commits, edit text, merge branches, save requests
  --check            Print what your uncommitted changes do to the app, and exit
  --folder <folder>  Where the repo is on this computer, to show uncommitted changes
  --record <url>     Record the responses of your live app, for apps with a backend
  --answers <file>   File to store the recording in
  --forget           Delete the recording
  --week             Post a summary of recent changes to an issue and exit
  --share <folder>   Save the history as a web page and exit
  --address <url>    URL where that page will be published, for its link preview
  --film <file.gif>  Save the history as a GIF and exit
  --picture <file>   Save a screenshot of the latest version (.webp or .png) and exit
  --readme           Store that screenshot on a branch called lookback and exit
  --branch <name>    Follow another branch, such as gh-pages
  --app <folder>     Folder of the web app, such as apps/web
  --env <file>       Public settings the app needs during the build
  --page <path>      Page to follow, such as about/. Can be repeated.
                     For a screen behind clicks: "/ > Start > Settings",
                     with a form: "/ > Your name: Ana > Next"
  --phone            Add screenshots at phone size
  --dark             Add screenshots in dark mode
  --also <language>  Add screenshots in another language, such as es. Can be repeated
  --lang <language>  Language to request from the app, such as en-US
  --max <number>     Commits to load (default 100, up to 1000)
  --jobs <number>    Versions to prepare at the same time (up to 16)
  --port <number>    Local port (default 4173, or the next free one)
  --watch            Add new commits while Lookback is open
  --alert            Open an issue when a button, a form field or a page disappears
  --pull <number>    Post screenshots on this pull request and exit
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
        folder: { type: 'string' },
        check: { type: 'boolean', default: false },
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
  /** A folder that says which project it is. */
  here: string | null;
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
    wrong(`Lookback opens one repo at a time. Remove "${positionals[1]}", or put quotes around values with spaces.`);
  // Somebody who works in a folder names that instead: ".", "../my-app" or "C:\\my-app".
  const here = /^(\.{1,2}|~|[a-z]:)?([\\/]|$)/i.test(positionals[0] ?? 'none') ? positionals[0]! : null;
  // People paste addresses, also of a file or a branch.
  const name = here
    ? null
    : (positionals[0]
        ?.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
        .replace(/^([^/]+\/[^/?#]+)[/?#].*$/, '$1')
        .replace(/(\.git)?\/?$/, '') ?? null);
  if (name !== null && !isRepo(name)) wrong(`"${positionals[0]}" isn’t a repo name. Use owner/repo`);
  for (const [option, language] of [['lang', values.lang], ...(values.also ?? []).map(l => ['also', l])])
    if (language && !LANGUAGE.test(language)) wrong(`--${option} must be a language, such as en-US.`);
  if (values.record && !ADDRESS.test(values.record))
    wrong('--record must be the URL of your app, such as https://example.com.');
  if (values.address && !ADDRESS.test(values.address))
    wrong('--address must be a URL, such as https://example.com/history.');
  if (values.film && !/\.gif$/i.test(values.film)) wrong('--film must end in .gif.');
  if (values.picture && !/\.(webp|png)$/i.test(values.picture)) wrong('--picture must end in .webp or .png.');
  if (values.pull !== undefined && !/^[1-9]\d{0,8}$/.test(values.pull))
    wrong('--pull must be the number of a pull request, such as 12.');
  const { check, folder } = values;
  if (check && (values.once || values.share || values.pull || values.restore)) wrong('Use --check on its own.');
  const { once, share, film, picture, readme, week, record, forget, answers, alert, pull, branch } = values;
  if (
    name === null &&
    here === null &&
    (check ||
      folder ||
      once ||
      share ||
      film ||
      picture ||
      readme ||
      week ||
      record ||
      forget ||
      answers ||
      alert ||
      pull ||
      branch)
  )
    wrong('Add a repo, such as owner/repo. See --help.');
  return {
    name,
    here,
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
      folder: folder ?? here,
      language: values.lang,
      answers,
      max: whole('max', 1, 1000),
      jobs: whole('jobs', 1, 16),
      port: whole('port', 0, 65535)
    }
  };
}

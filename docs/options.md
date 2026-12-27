# Options

The start page has the same settings with an explanation. These are for the command:

```sh
npx github:meruw/lookback you/your-app [options]
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--build` | Build the versions that need it | off |
| `--restore` | Allow changes on GitHub: go back, undo one, change words and pictures, keep a try-out, name a version, publish again, save a wish or a draft of a release. Needs write access to the repository | off |
| `--branch` | Follow another branch than the main one, such as `gh-pages` | the main branch |
| `--app` | Folder of the web app, such as `apps/web` | found automatically |
| `--env` | A file with the public settings the app needs, used as `.env.local` while building | none |
| `--page` | Page to follow, such as `about/`, or a [screen behind clicks](guide.md#screens-behind-clicks-and-forms). Repeat it to follow several | the home page |
| `--phone` | Follow how the app looks on a phone too | off |
| `--dark` | Follow how it looks [in the dark](guide.md#in-the-dark-and-in-other-languages) too | off |
| `--also` | Follow it in another language too, such as `es`. Repeat it for several | none |
| `--record` | Address of your app. Show it once, so that old versions have data | none |
| `--answers` | File to keep what was recorded in | the folder of the project, see below |
| `--forget` | Delete what was recorded | |
| `--lang` | Language to ask the app for, such as `en-US`, if it speaks several | the one of your computer |
| `--max` | How many commits to go back, up to 1000 | `100` |
| `--jobs` | How many versions to prepare at the same time | up to 4 |
| `--port` | Port of the local app | `4173`, or the next one that is free |
| `--watch` | Keep looking, and add new versions while you work | off |
| `--alert` | Open an issue when a button, a field or a page is lost, and close it when it is back. Needs write access | off |
| `--pull` | Say on the pull request with this number how the app would look with it, and exit. Needs write access | none |
| `--film` | Save the history as an animated picture in this `.gif` file and exit | off |
| `--picture` | Save how the app looks today in this `.webp` or `.png` file, for a README, and exit | off |
| `--readme` | Keep such a picture on GitHub, on a branch called `lookback`, and exit. Needs write access | off |
| `--week` | Write [what changed since the last time](guide.md#catching-up) in an issue, with pictures, and exit. Needs write access | off |
| `--share` | Save the history as a web page in this folder and exit | off |
| `--address` | Where that page will live, so that links to it show a picture | none |
| `--once` | Print the history and exit | off |

Options that write something on GitHub do nothing in a project that you cannot add to.

Lookback keeps its copy of the repository, its pictures and what was recorded in a folder called `lookback`: inside of your temporary folder on Windows and macOS, and in `~/.cache` on Linux. Nobody else who uses the computer can open it. Set `LOOKBACK_CACHE` to use another place, or delete the folder to start over.

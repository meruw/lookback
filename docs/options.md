# Options

```sh
npx github:meruw/lookback you/your-app [options]
```

Instead of `you/your-app`, you can name a folder on your computer, such as `.` for the current one. Most of the options are also on the start page.

| Option | What it does | Default |
| --- | --- | --- |
| `--build` | Builds versions that need it. This runs the project's code on your computer | off |
| `--restore` | Lets Lookback write to the repo: go back, undo a change, edit text, merge a branch, save issues and drafts. Needs write access | off |
| `--check` | Prints what your [uncommitted changes](guide.md#uncommitted-changes) do to the app and exits | off |
| `--folder` | Where the repo is on your computer | the current folder, if it's a copy of the repo |
| `--branch` | Follows another branch, such as `gh-pages` | the default branch |
| `--app` | Folder of the web app, such as `apps/web` | detected |
| `--env` | File with public settings the app needs, used as `.env.local` during the build | none |
| `--page` | Page to follow, such as `about/`, or a [path of clicks](guide.md#pages-behind-clicks-and-forms). Can be repeated | the home page |
| `--phone` | Adds screenshots at phone size | off |
| `--dark` | Adds screenshots in [dark mode](guide.md#dark-mode-and-other-languages) | off |
| `--also` | Adds screenshots in another language, such as `es`. Can be repeated | none |
| `--record` | Records the responses of your live app, for [apps with a backend](guide.md#apps-with-a-backend-or-a-login) | none |
| `--answers` | File to store the recording in | in the cache folder |
| `--forget` | Deletes the recording | |
| `--lang` | Language to request from the app, such as `en-US` | your computer's language |
| `--max` | How many commits to go back, up to 1000 | `100` |
| `--jobs` | How many versions to prepare at the same time | up to 4 |
| `--port` | Local port | `4173`, or the next free one |
| `--watch` | Adds new commits while Lookback is open | off |
| `--alert` | Opens an issue when a button, a form field or a page disappears, and closes it when it's back. Needs write access | off |
| `--pull` | Posts screenshots on the pull request with this number and exits. Needs write access | none |
| `--film` | Saves the history as an animated `.gif` and exits | off |
| `--picture` | Saves a screenshot of the latest version as `.webp` or `.png` and exits | off |
| `--readme` | Stores that screenshot on a branch called `lookback` and exits. Needs write access | off |
| `--week` | Writes a [summary of recent changes](guide.md#since-your-last-visit) to an issue and exits. Needs write access | off |
| `--share` | Saves the history as a [web page](automation.md#share-a-history) in this folder and exits | off |
| `--address` | URL where that page will be published, used for its link preview | none |
| `--once` | Prints the history in the terminal and exits | off |

Options that write to GitHub have no effect on repos you can't push to.

## Where files are stored

Lookback keeps its copy of the repo, the screenshots and any recordings in a folder called `lookback`. On Windows and macOS it's in your temporary folder, on Linux in `~/.cache`. Set `LOOKBACK_CACHE` to use another folder. You can delete it at any time to start over.

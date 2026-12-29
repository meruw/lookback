# How it works

<!-- contents -->

- [Taking screenshots](#taking-screenshots) · [Finding changes](#finding-changes) · [Image comparison](#image-comparison) · [Undoing part of a commit](#undoing-part-of-a-commit) · [GitHub API usage](#github-api-usage) · [What leaves your computer](#what-leaves-your-computer) · [Limits](#limits) · [Technical choices](#technical-choices) · [Development](#development)

<!-- /contents -->

```mermaid
flowchart TB
    A["GitHub API: commits, Pages, deployments"] --> B{"Where can this<br>version be seen?"}
    B -- "its files are ready" --> C["Served straight<br>from git"]
    B -- "still published" --> D["Its public<br>address"]
    B -- "needs a build" --> E["Built here,<br>only with --build"]
    C --> F["Chrome or Edge takes a screenshot and lists the visible elements"]
    D --> F
    E --> F
    F --> G["Compared with the previous version"]
```

## Taking screenshots

Lookback reads files from a bare clone, without checking out old commits. Each version gets its own address, `v<commit>.localhost`, so versions can't read each other's data.

The same commit has to give the same screenshot every time, or a clock would show up as a change. The page's clock is set to noon on the day of the commit, timers are controlled and random numbers are seeded. Lookback waits until two screenshots in a row are identical.

For pages that load content on scroll, it goes down one screen at a time, up to ten, and joins the screenshots. Sticky headers are kept once. If only the middle part of a page scrolls, it scrolls that part.

Commits that didn't change the app's files are skipped, and all results are cached.

## Finding changes

On each page, Lookback lists the visible buttons, fields, headings, links, images and text, with their position, size and color. It then matches them with the list from the previous version. That's how it tells a renamed button from a removed one, or notices that a banner covers it. Everything else is compared by image.

It also remembers which project files each page loaded. If a commit didn't touch any of them, a difference can't come from that commit, so it isn't reported. If a version can't be opened, the next one says that the change may come from either of them.

## Image comparison

A plain pixel comparison marks everything below a new banner as changed. The Rust code in [`engine/`](../engine) works in four steps:

1. It aligns the rows of both pages, similar to a text diff, and only compares rows without a match. This handles sections that were added or removed.
2. It counts the pixels that look different, ignoring antialiasing. The result is identical to [pixelmatch](https://github.com/mapbox/pixelmatch), which is checked in the tests.
3. It looks for blocks that moved, by searching for each block of the new image in the old one.
4. It groups what's left into areas that were added, removed or changed. Areas that are already explained by a changed element are dropped.

It has no dependencies and compiles to a 190 KB WebAssembly file, so you don't need Rust to use Lookback. The same code [follows drawings](guide.md#follow-one-element) through versions, measures contrast and encodes GIFs.

In a test with 133 pairs of screenshots it took 24 ms per pair. The JavaScript libraries it replaced took 64 ms and only did step 2.

## Undoing part of a commit

A commit that removes a button often changes three or four files, and other things with them. To [bring back only the button](guide.md#undo-part-of-a-commit), Lookback has to know which lines belong to it:

1. It splits the commit into small pieces: single edits, cut where a new element, rule or function starts. An opening tag stays with its closing tag.
2. It groups pieces that need each other. If a name such as `openCart` or `.buy-button` no longer exists anywhere after the commit, all lines that had it come back together.
3. It starts with the group that contains the text of the button, puts it back on top of your latest version and takes a screenshot. If the button isn't there, it tries larger parts of the commit and halves them until nothing can be left out.
4. The result counts only if the button is back, looks the same as before and causes no new error.

This works in any language, because it only looks at names and brackets. The page itself tells if the result is right. In tests with public repos, it found the right line among 81 edits after opening the page 12 times.

Changes that nobody can see, for example on a server, aren't in the list and stay as they are.

## GitHub API usage

| Purpose | API |
| --- | --- |
| Default branch and your permissions | `GET /repos/{owner}/{repo}` |
| Commits | `GET /repos/{owner}/{repo}/commits` |
| Where the site is published and which commit is deployed | `GET …/pages` and `GET …/deployments` |
| URL of each deployment | GraphQL, `repository.deployments` |
| Your repos on the start page | GraphQL, `viewer.repositories`, and `GET …/git/trees` for the one you choose |
| Branches and pull requests | `GET …/pulls`, and the branches in the clone |
| Live site and the last deployment | `GET …/deployments` and their `statuses`, `GET …/actions/runs`, and for a failure `…/actions/runs/{id}/jobs` and the log of that job |
| Running a failed deployment again, only with `--restore` | `POST …/actions/runs/{id}/rerun-failed-jobs` |
| Names of saved versions | `refs/lookback/saved`, and for writing, only with `--restore`, `POST …/git/tags`, `POST` and `DELETE …/git/refs` |
| README screenshot, only with `--readme`, in the Action or when you ask for it | The branch `lookback`: `GET …/git/ref`, `POST …/git/blobs`, `trees` and `commits`, `PATCH …/git/refs` |
| Required elements | `refs/lookback/promises`, written like saved versions, and for the check on pull requests `POST …/statuses/{sha}` |
| Weekly summary, only with `--week` or in the Action | `GET …/issues`, `POST …/issues` once, and then `POST …/issues/{number}/comments` and `PATCH …/issues/{number}`, with screenshots stored as for change requests |
| Vulnerable packages and leaked keys | `GET …/dependabot/alerts` and `GET …/secret-scanning/alerts`, without the keys themselves |
| Turning on the GitHub Action, only with `--restore` | A push of one commit with the workflow, without force |
| Editing text and images, only with `--restore` | A push of one commit, without force |
| Releases | `GET …/releases`, and the tags in the clone |
| Change requests | GraphQL, `repository.issues` |
| Going back, only with `--restore` | `GET …/git/ref`, `POST …/git/commits`, `PATCH …/git/refs`, and a push without force |
| Merging a branch, only with `--restore` | A push of the merge commit, without force |
| Saving a change request, only with `--restore` | `POST …/issues`, and `…/git/blobs`, `trees`, `commits` and `refs` for its screenshot |
| Saving draft release notes, only with `--restore` | `POST …/releases` with `draft`, and screenshots stored as for change requests |
| Screenshots on a pull request, only with `--pull`, in the Action or when you ask for it | `GET …/pulls/{number}`, `GET` and `POST …/issues/{number}/comments`, `PATCH …/issues/comments/{id}`, and screenshots stored as for change requests |
| Alerts, only with `--alert` | `POST …/issues`, `POST …/issues/{number}/comments`, `PATCH …/issues/{number}` |

Requests and the clone go through the GitHub CLI, so Lookback never sees your token. If you don't have the GitHub CLI, Lookback asks Git for its GitHub session, for example the one of Git Credential Manager on Windows. It keeps that token in memory and never writes it to a file.

## What leaves your computer

**To GitHub.** Nothing is written unless you use `--restore`, `--alert`, `--pull`, `--week` or `--readme`. With them, Lookback can write commits, issues, draft releases, comments, names of saved versions and required elements, with their screenshots. The GitHub Action runs on GitHub's servers.

**To the servers your app uses.** While taking screenshots, Lookback downloads the styles, scripts, fonts, icons and images a page asks for, and blocks everything else: API calls, form submissions, websockets and analytics. If you recorded responses, only the servers in the recording are contacted. When you **open a version** in a new tab or use [Find when something broke](guide.md#find-when-something-broke), the old version runs normally, without that block.

**To your live site.** **Live site**, **Check-up**, **Site map** and **Security** open pages of your live site like a normal visitor would, without logging in. Your analytics may count that as a visit. Lookback doesn't click or submit anything there, and it skips links that seem to log out or delete something.

**To Google Fonts.** The interface loads its font from there.

A few more details:

- The local server only accepts requests with a secret that's part of the first URL, so other people on the same computer can't open it.
- Keys found by **Security** are never stored, shown or sent in full.
- Builds don't get your tokens or environment variables, and install scripts are disabled. They aren't sandboxed, though.
- Pull requests from forks are never built on your computer.

## Limits

- It works with files that are ready to serve, public deployments, and projects with a `build` script. Jekyll, Hugo and server-rendered sites aren't supported.
- Many old deployments are private or deleted. Those versions need `--build`.
- Builds are stopped after three minutes. Failed ones are listed with the reason and not tried again.
- The timeline follows the main line of one branch. Other branches are under [Branches](guide.md#branches-and-pull-requests).
- Forms are filled in but never sent. Responses from a server have to be [recorded](guide.md#apps-with-a-backend-or-a-login).
- Screenshots end after ten screens. If several parts of a page scroll separately, only the largest is captured in full. Animations aren't captured.
- In single-page apps, unknown addresses usually show the main page, so the check-up can't tell that a link inside the app is broken.
- Text can be edited if it's written in HTML, Markdown, JavaScript, TypeScript, JSX, Vue, Svelte, Astro or a translation file.
- A required element is recognized by its text. If the text changed a lot, the check on a pull request may not find it. It passes in that case and says so. **Use the new text** in the history updates it.
- Something that moves vertically and horizontally at the same time is reported as changed.
- Random content, or content that comes from another site, can show up as a change.

## Technical choices

**TypeScript, with Rust for image comparison.** Lookback spends most of its time waiting for the browser, Git and GitHub (79% in a first run over 10 commits), and a faster language wouldn't change that. Comparing images is real computing, about a million pixels per screenshot. In Rust, reopening a project with 26 commits went from 3.2 to 2.4 seconds, and detecting moved content became possible.

**No AI.** What changed between two pages has an exact answer. Fixed rules cost nothing and give the same result every time.

**One runtime dependency.** Lookback uses `playwright-core` to control the browser that's already installed.

## Development

```sh
git clone https://github.com/meruw/lookback.git && cd lookback && npm install
node src/main.ts you/your-app   # Node.js runs the TypeScript files directly
npm test          # builds small sites with a known history and checks the results
npm run check     # types, linting and formatting
npm run format    # fixes the formatting
npm run engine    # tests and builds the Rust code (needs Rust)
```

The tests need Chrome or Edge and don't use real repositories. They run on Windows, macOS and Linux for every push.

| File | What it does |
| --- | --- |
| [`src/home.ts`](../src/home.ts), [`web/home.html`](../web/home.html), [`src/desktop.ts`](../src/desktop.ts) | Start page and desktop shortcut |
| [`src/main.ts`](../src/main.ts), [`src/options.ts`](../src/options.ts), [`src/tell.ts`](../src/tell.ts) | Command line, options and terminal output |
| [`src/session.ts`](../src/session.ts) | State of an open project |
| [`src/github.ts`](../src/github.ts), [`src/signin.ts`](../src/signin.ts) | GitHub API, and who is signed in |
| [`src/here.ts`](../src/here.ts), [`src/folders.ts`](../src/folders.ts), [`web/here.js`](../web/here.js) | Uncommitted changes, in one folder or several |
| [`src/repo.ts`](../src/repo.ts) | Reads files of any commit from the bare clone |
| [`src/source.ts`](../src/source.ts) | Decides how to open each version |
| [`src/apps.ts`](../src/apps.ts), [`src/build.ts`](../src/build.ts) | Detects and builds the app |
| [`src/hint.ts`](../src/hint.ts) | Explains why a project has nothing to show |
| [`src/capture.ts`](../src/capture.ts) | Takes screenshots and lists the visible elements |
| [`src/web.ts`](../src/web.ts) | Downloads external files for the browser |
| [`engine/`](../engine), [`src/pictures.ts`](../src/pictures.ts) | Image comparison in Rust, and its TypeScript wrapper |
| [`src/diff.ts`](../src/diff.ts) | Compares two versions and describes the changes |
| [`src/timeline.ts`](../src/timeline.ts) | Builds the timeline from commits |
| [`src/restore.ts`](../src/restore.ts) | Going back and undoing commits |
| [`src/part.ts`](../src/part.ts), [`src/pieces.ts`](../src/pieces.ts) | Undoing part of a commit |
| [`src/trace.ts`](../src/trace.ts), [`src/walk.ts`](../src/walk.ts) | Recording and repeating the way to a screen |
| [`web/shot.js`](../web/shot.js) | Before and after image and GIF |
| [`src/answers.ts`](../src/answers.ts) | Records and replays server responses |
| [`src/share.ts`](../src/share.ts) | Exports a history as a web page |
| [`action.yml`](../action.yml), [`action/start.ts`](../action/start.ts) | GitHub Action |
| [`src/duties.ts`](../src/duties.ts), [`web/duties.js`](../web/duties.js) | Turning the GitHub Action on and off |
| [`src/trouble.ts`](../src/trouble.ts) | Error messages |
| [`src/watch.ts`](../src/watch.ts), [`src/alerts.ts`](../src/alerts.ts) | Watch mode and alerts |
| [`src/checkup.ts`](../src/checkup.ts) | Check-up |
| [`src/online.ts`](../src/online.ts), [`web/online.js`](../web/online.js) | Live site and deployment status |
| [`src/saved.ts`](../src/saved.ts) | Saved versions |
| [`src/weight.ts`](../src/weight.ts), [`web/weight.js`](../web/weight.js) | Page weight |
| [`src/portrait.ts`](../src/portrait.ts) | README screenshot |
| [`src/promises.ts`](../src/promises.ts), [`web/promises.js`](../web/promises.js) | Required elements and their status check |
| [`src/edit.ts`](../src/edit.ts), [`web/edit.js`](../web/edit.js) | Editing text and images |
| [`src/press.ts`](../src/press.ts) | Finds buttons that do nothing |
| [`src/steps.ts`](../src/steps.ts), [`web/broke.js`](../web/broke.js) | Bisecting |
| [`src/card.ts`](../src/card.ts), [`web/card.js`](../web/card.js) | Link previews |
| [`src/guard.ts`](../src/guard.ts), [`web/guard.js`](../web/guard.js) | Leaked keys and vulnerable packages |
| [`src/style.ts`](../src/style.ts), [`web/style.js`](../web/style.js) | Colors, fonts and button styles |
| [`src/digest.ts`](../src/digest.ts), [`web/since.js`](../web/since.js) | Changes since the last visit, and the weekly summary |
| [`src/atlas.ts`](../src/atlas.ts), [`web/map.js`](../web/map.js) | Site map |
| [`src/tryouts.ts`](../src/tryouts.ts) | Branch previews |
| [`src/pull.ts`](../src/pull.ts) | Pull request comments |
| [`src/news.ts`](../src/news.ts), [`web/news.js`](../web/news.js) | Release notes |
| [`src/wishes.ts`](../src/wishes.ts) | Change requests |
| [`src/film.ts`](../src/film.ts), [`web/film.html`](../web/film.html) | GIF export |
| [`src/server.ts`](../src/server.ts), [`web/index.html`](../web/index.html), [`web/rooms.js`](../web/rooms.js) | Local server and main interface |
| [`src/changes.ts`](../src/changes.ts) | Endpoints that write to GitHub |
| [`src/door.ts`](../src/door.ts) | Access control for the local server |
| [`site/`](../site) | The website |

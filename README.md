<div align="center">

<img src="docs/logo.svg" width="180" alt="">

# Lookback

**See what your app looked like at every commit, spot the moment something went missing, and go back.**

![Status: prototype](https://img.shields.io/badge/status-prototype-d42a14) ![Node.js 24 or newer](https://img.shields.io/badge/Node.js-24%2B-121212) ![TypeScript](https://img.shields.io/badge/TypeScript-no%20build%20step-121212) [![License: MIT](https://img.shields.io/badge/license-MIT-121212)](LICENSE)

[Quick start](#quick-start) · [What it works with](#what-it-works-with) · [How it works](#how-it-works) · [Going back](#going-back) · [Limits](#limits)

</div>

![Lookback moves through eight versions of a booking site. The last one added prices and lost the button to book a court. The two versions are compared, and then the app goes back to the one that had the button.](docs/demo.gif)

<p align="center"><sub>A sample site. Someone asked for prices, and the button to book a court disappeared in the same commit.</sub></p>

## Why

When an agent writes your code, you stop checking diffs. You open the app and see whether it looks right. When it does not, GitHub can show you every line that changed, but not when the button disappeared.

Lookback reads the history of a GitHub repository and shows it the way people saw it. It is made for people who direct an app and do not read its code.

- **One picture per version.** Commits that changed nothing visible are folded away, so 26 commits can become 11 versions worth looking at.
- **Changes in plain words.** You read *Gone: Button "Book court 3"* instead of `+12 −40`, and see it circled on the picture.
- **Old versions that still run.** Open most of them in your browser and click around.
- **A way back.** Return to any version with one new commit. Nothing is deleted, and you can undo it.
- **No AI and no account to create.** The comparison follows fixed rules, and the pictures stay on your computer.

<table>
<tr>
<td width="50%"><img src="docs/compare.png" alt="The first version of the sample site on the left and the newest on the right, split by a line that can be dragged."></td>
<td width="50%"><img src="docs/go-back.png" alt="A dialog asks whether to go back to November 30, and explains that the versions in between stay on the timeline."></td>
</tr>
<tr>
<td><b>Compare any two versions.</b> Drag the line to see one turn into the other.</td>
<td><b>Go back.</b> Lookback tells you what will happen before it does anything.</td>
</tr>
</table>

## Quick start

You need [Node.js 24](https://nodejs.org) or newer, [Git](https://git-scm.com), the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`), and Microsoft Edge or Google Chrome. So far Lookback has only been tested on Windows.

```sh
git clone https://github.com/meruw/lookback.git
cd lookback
npm install
```

Try it on a public website:

```sh
node src/main.ts meruw/butterfly-effect
```

Open http://localhost:4173 and watch the timeline fill up. This one takes about half a minute the first time and a few seconds after that.

Then try your own project:

| Your project | Command |
| --- | --- |
| Is plain HTML, or has a public address for each deployment | `node src/main.ts you/your-app` |
| Has to be built first (React, Vite, Next.js and similar) | `node src/main.ts you/your-app --build` |
| Is yours, and you want to be able to go back | `node src/main.ts you/your-app --restore` |

> [!WARNING]
> `--build` installs and runs the project's own code on your computer. Use it only with repositories you trust.

<details>
<summary><b>All options</b></summary>

| Option | Meaning | Default |
| --- | --- | --- |
| `--build` | Build the versions that need it | off |
| `--restore` | Allow going back to a version. Needs write access to the repository | off |
| `--app` | Folder of the web app, such as `apps/web` | found automatically |
| `--env` | A file with the public settings the app needs, used as `.env.local` while building | none |
| `--page` | Page to follow, such as `about/` | the home page |
| `--max` | How many commits to go back, up to 1000 | `100` |
| `--jobs` | How many versions to prepare at the same time | up to 4 |
| `--port` | Port of the local app | `4173` |
| `--once` | Print the history and exit | off |

Lookback keeps its copy of the repository and its pictures in a `lookback` folder inside the temporary folder of your system. Set `LOOKBACK_CACHE` to use another place, or delete the folder to start over.

</details>

## What it works with

| Project | Pictures | Open old versions | You need |
| --- | --- | --- | --- |
| Plain HTML, GitHub Pages from a branch | Yes | Yes | Nothing else |
| Published by Vercel, Netlify or similar | Yes, while the old addresses are public | Yes, same condition | Nothing else |
| Vite | Yes | Yes | `--build` |
| Next.js, exported as a static site | Yes | Yes | `--build` |
| Next.js with its own server | Yes | No | `--build` |
| Other tools with a `build` script, such as Astro or Create React App | Should work, less tested | Should work | `--build` |
| Apps that show little without their API or database | Only what appears without data. Lookback marks them | Same | As above |

## How it works

```mermaid
flowchart TB
    A["GitHub API: commits, Pages, deployments"] --> B{"Where can this<br>version be seen?"}
    B -- "its files are ready" --> C["Served straight<br>from git"]
    B -- "still published" --> D["Its public<br>address"]
    B -- "needs a build" --> E["Built here,<br>only with --build"]
    C --> F["Your browser takes a picture and lists what is visible"]
    D --> F
    E --> F
    F --> G["Compared with the version before, and placed on the timeline"]
```

**The same version always gives the same picture.** Otherwise a clock or an animation would look like a change. The page believes it is noon on the day of its commit, chance is fixed, and Lookback waits until two pictures in a row are identical.

**It compares things, not pixels.** From each page it lists the buttons, fields, titles, links, pictures and texts a person could see, with their words, place and colors, and matches them with those of the version before. That is how it can tell a renamed button from one that is gone, or notice a button that is still there but covered by a banner. Pixels only decide whether a commit without any of those changes is still worth showing.

**It does not check out old commits to show them.** Finished files are read straight from a bare clone. Each version gets an address of its own, `v<commit>.localhost`, so versions cannot see each other's data.

**It avoids work.** Commits that left the app's files alone need no picture and no build, and everything is remembered for the next time.

### What it asks GitHub for

| To know | It uses |
| --- | --- |
| The main branch, and whether you may write | `GET /repos/{owner}/{repo}` |
| The commits | `GET /repos/{owner}/{repo}/commits` |
| Where the site is published, and which commit is live | `GET …/pages` and `GET …/deployments` |
| The address of each deployment | GraphQL, `repository.deployments` |
| Going back, only with `--restore` | `GET …/git/ref`, `POST …/git/commits`, `PATCH …/git/refs` |

Requests go through the GitHub CLI, so Lookback never sees your token.

## Going back

With `--restore`, every earlier version has a **Go back to this version** button. After you confirm, Lookback adds one commit to the default branch with the files of that version.

- **History only grows.** Lookback never forces a branch, so GitHub refuses any change that would drop a commit.
- **Other people's work is safe.** If the project changed since you opened it, nothing happens and Lookback tells you.
- **Undo is one click.** It adds another commit that brings the newer files back.
- **Files go back, data does not.** All files of the repository return, not only the visible ones. If the database setup is different in that version, Lookback warns you first.

## Privacy and safety

- Lookback runs on your computer and only answers to your computer. It uploads nothing, except the commit you ask for when you go back.
- Without `--restore` it cannot write to GitHub.
- While it takes pictures, old versions may load fonts, scripts and images from the web, but their background requests to other sites are blocked. **Open version** runs the old page normally, without that block.
- Builds get none of your tokens or settings, and install scripts are off. They are not isolated from your computer, though.
- The interface loads its typeface from Google Fonts.

## Limits

Lookback is an early prototype.

- It follows one page at one window size, once the page has settled. Animations are not followed.
- It follows the main line of the default branch. Work on other branches appears when it is merged.
- Many published copies ask for a sign-in or have been deleted. Those versions need `--build`.
- A build is stopped after three minutes. Versions that did not build are listed with the reason and not tried again.
- Content that changes on its own, such as an image that another site replaces, can still look like a change.

## Design choices

**Why TypeScript and not Rust?** Because most of the time goes into waiting. In a run over 10 commits that took 8.6 seconds, Lookback was idle for 79% of it while the browser, git and GitHub worked. Comparing the pictures, its heaviest calculation, took 0.65 seconds. A faster language would barely change how long you wait. The part that inspects each page has to be JavaScript in any case, because it runs inside the page. And Node.js runs TypeScript as it is, so there is nothing to compile.

**Why no AI?** The question is what changed, and that has an exact answer. Fixed rules give the same one every time, cost nothing, and never invent a button.

## Development

```sh
npm test          # build small sites with a known history and check what Lookback says about them
npm run check     # check the types
```

The tests need Edge or Chrome and never touch a real repository.

| File | What it does |
| --- | --- |
| [`src/github.ts`](src/github.ts) | Everything that talks to GitHub |
| [`src/repo.ts`](src/repo.ts) | Reads files of any commit from the bare clone |
| [`src/source.ts`](src/source.ts) | Decides where each version can be seen |
| [`src/apps.ts`](src/apps.ts), [`src/build.ts`](src/build.ts) | Find the app inside a commit and build it |
| [`src/capture.ts`](src/capture.ts) | Takes repeatable pictures and lists what is visible |
| [`src/diff.ts`](src/diff.ts) | Says what changed, in plain words |
| [`src/timeline.ts`](src/timeline.ts) | Turns commits into versions |
| [`src/restore.ts`](src/restore.ts) | Goes back, and undoes it |
| [`src/server.ts`](src/server.ts), [`web/index.html`](web/index.html) | The local app |

Found a problem or missing something? [Open an issue](https://github.com/meruw/lookback/issues).

## License

[MIT](LICENSE)

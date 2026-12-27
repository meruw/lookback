# How it works

What happens between a commit and a picture, what Lookback asks GitHub for, and where its limits are.

- [What leaves your computer](#what-leaves-your-computer) · [Limits](#limits) · [Design choices](#design-choices) · [Development](#development)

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

**The same version always gives the same picture.** Otherwise a clock or an animation would look like a change. The page believes it is noon on the day of its commit, its clock only moves when Lookback says so, chance is fixed, and Lookback waits until two pictures in a row are identical.

**It compares things first, and pixels second.** From each page it lists the buttons, fields, titles, links, pictures and texts a person could see, with their words, place and colors, and matches them with those of the version before. That is how it can tell a renamed button from one that is gone, or notice a button that is still there but covered by a banner. What has no words is found in the pictures themselves.

**It scrolls like a person.** Many pages show things only when somebody gets there, so one tall picture taken from above would miss them. Lookback stops at every screen, waits until everything has arrived and stands still, and joins the pictures. A header that stays on top is in them once. It goes down ten screens at most. In apps with a side bar, where only a box in the middle scrolls, it scrolls that box.

**It does not check out old commits to show them.** Finished files are read straight from a bare clone. Each version gets an address of its own, `v<commit>.localhost`, so versions cannot see each other's data.

**It only blames a commit for what it touched.** For every picture, Lookback remembers which files of the project the page asked for. When a later commit left all of them alone, nothing on the page can have changed, whatever the picture says: a film from another website may have come late. When a version could not be shown, the next one says that its changes may have come with that commit.

**It avoids work.** Commits that left the app's files alone need no picture and no build, files from other websites are asked for once, and everything is remembered for the next time.

### The picture engine

A plain comparison of two pictures says that everything below a new banner changed. The engine in [`engine/`](../engine) works it out in three steps:

1. **Count** the pixels an eye could tell apart, leaving out the soft edges around letters. It gives exactly the same count as [pixelmatch](https://github.com/mapbox/pixelmatch), and the tests check that.
2. **Follow what moved.** Every piece of the new picture looks for itself in the old one and votes for how far it traveled.
3. **Gather the rest** into places where something appeared, went away or changed. Lookback then drops the ones that the page's words already explain.

Whole pages rarely have the same height. A new part in the middle pushes down everything below it, much farther than step two looks. So before the three steps, the engine gives every line of both pages a number and lines them up like the lines of two texts. Only what has no partner is compared.

The engine also finds a thing again in other pictures, for [its life](guide.md#the-life-of-a-thing), measures whether [words can be read](guide.md#check-up), and writes the films. It is written in Rust without dependencies and runs as WebAssembly, a single file of 190 KB that works in Node.js and inside the page. You do not need Rust to use Lookback. On 133 pairs of real pictures it took 24 ms per pair, against 64 ms for the JavaScript libraries it replaced, which only did the first step. Going through 200 whole pages of the app above, 1175 points high on average, it took 21 ms per pair.

### What it asks GitHub for

| To know | It uses |
| --- | --- |
| The main branch, and whether you may write | `GET /repos/{owner}/{repo}` |
| The commits | `GET /repos/{owner}/{repo}/commits` |
| Where the site is published, and which commit is live | `GET …/pages` and `GET …/deployments` |
| The address of each deployment | GraphQL, `repository.deployments` |
| Your projects, on the start page | GraphQL, `viewer.repositories`, and `GET …/git/trees` for the one you choose |
| Try-outs | `GET …/pulls`, and the branches in the copy of the repository |
| What is online, and what became of the last try to publish it | `GET …/deployments` and their `statuses`, `GET …/actions/runs`, and for a failure `…/actions/runs/{id}/jobs` and the log of that job |
| Trying to publish again, only with `--restore` | `POST …/actions/runs/{id}/rerun-failed-jobs` |
| Names of saved versions | `refs/lookback/saved`, and to write there, only with `--restore`, `POST …/git/tags`, `POST` and `DELETE …/git/refs` |
| The picture for a README, only with `--readme`, in the action, or when you click for it | The branch `lookback`: `GET …/git/ref`, `POST …/git/blobs`, `trees` and `commits`, `PATCH …/git/refs` |
| What must stay | `refs/lookback/promises`, written like the names of saved versions, and for the sign on a pull request `POST …/statuses/{sha}` |
| The letter of the week, only with `--week` or in the action | `GET …/issues`, `POST …/issues` once, and then `POST …/issues/{number}/comments` and `PATCH …/issues/{number}`, with its pictures as for a wish |
| Parts with known holes, and keys that GitHub found | `GET …/dependabot/alerts` and `GET …/secret-scanning/alerts`, without the keys themselves |
| Changing something by hand, only with `--restore` | A push of one commit, without force |
| Releases, on the film and for what is new | `GET …/releases`, and the tags in the copy of the repository |
| Wishes | GraphQL, `repository.issues` |
| Going back, only with `--restore` | `GET …/git/ref`, `POST …/git/commits`, `PATCH …/git/refs`, and a push without force |
| Keeping a try-out, only with `--restore` | A push of the merge commit, without force |
| Saving a wish, only with `--restore` | `POST …/issues`, and `…/git/blobs`, `trees`, `commits` and `refs` for its picture |
| Saving a draft of a release, only with `--restore` | `POST …/releases` with `draft`, and its pictures as for a wish |
| Pictures on a pull request, only with `--pull`, in the action, or when you click for it | `GET …/pulls/{number}`, `GET` and `POST …/issues/{number}/comments`, `PATCH …/issues/comments/{id}`, and its pictures as for a wish |
| Telling you what was lost, only with `--alert` | `POST …/issues`, `POST …/issues/{number}/comments`, `PATCH …/issues/{number}` |

Requests and the copy of the repository go through the session of the GitHub CLI, so Lookback never sees your token.

## What leaves your computer

- Lookback runs on your computer and only answers to you. Its address has a secret word in it the first time, so other people who use the same computer cannot open it. It uploads nothing, except what you confirm: a commit when you change the project, a name for a version, what must stay, or pictures with an issue, a draft of a release, a comment on a pull request or for a README. As a GitHub Action it runs on GitHub instead, and publishes the page if you let it.
- Without `--restore`, or the same setting on the start page, it cannot change your project, write a wish or save a draft. Without `--alert` it writes no alerts, and without `--pull`, `--week` or a click no comments.
- To find buttons that do nothing, Lookback presses them in its own copy of a version, where nothing can be sent. It never presses anything on your website.
- **Safety** reads your website as a visitor would, with the scripts it loads, and nothing else on the web, and never an address inside of your home. It never shows, keeps or sends a whole key.
- The check-up and the map ask for the pages that the app links to, on the same website only, without signing in and without addresses that look like signing out or deleting.
- **Online** opens your website as a visitor would, and your website does what it always does then, such as counting a visit. Lookback itself clicks on nothing and fills in nothing. What you recorded is not used there.
- While it takes pictures, the browser has no way to the web. Lookback asks for the styles, scripts, fonts, icons and images of a page itself, and for nothing else: no background requests to other sites, no connection that stays open, nothing for those who count visits. No form and no data is sent, not even to the app itself, so clicking through it and filling in its forms cannot change or delete anything. Whatever was written in a form is kept out of the addresses too, and with recorded data only the servers that were part of the recording are asked at all. **Open version** and the search for [when it broke](guide.md#when-did-it-break) run the old page normally, without that block.
- Builds get none of your tokens or settings, and install scripts are off. They are not isolated from your computer, though.
- A pull request from somebody else's copy of a project is never built on your computer.
- The interface loads its typeface from Google Fonts.

## Limits

Lookback is an early prototype.

- It shows pages that are ready in the repository, that are still published, or that a `build` script makes. Jekyll, Hugo and pages that a server puts together are not among them.
- In an app that was built, an address that does not exist gives the main page, as most hosts of such apps do. So the check-up cannot tell that a link inside of it leads nowhere.
- It fills in a form, but it never sends one. What a server would answer has to be [recorded](guide.md#apps-with-a-server-or-a-sign-in).
- A drawing that is redrawn from scratch counts as another drawing.
- Its pictures go down ten screens. Of several boxes that scroll next to each other, only the largest one is followed. A page that a phone has to shrink shows only its first screen. Animations are not followed.
- Something that must stay is recognized by its words. When they changed since, a pull request may not be able to find it. Then the sign is green and says so. In the history, **Keep the new words** puts that right.
- Changing words by hand works where they are written in the code. It knows HTML, Markdown, JavaScript and TypeScript with JSX, Vue, Svelte, Astro, and files with translations.
- The timeline follows the main line of the default branch. Work on other branches is in [Try-outs](guide.md#try-outs) until it is merged.
- The check-up looks at the pages you follow, and knows since when something is wrong. The map looks at every page it can reach, but only at today.
- Many published copies ask for a sign-in or have been deleted. Those versions need `--build`.
- A build is stopped after three minutes. Versions that did not build are listed with the reason and not tried again.
- Something that moves down and sideways at the same time is told as a change, not as a move.
- Content that an app picks at random, or that another site replaces, can still look like a change.

## Design choices

**Why TypeScript, and Rust for one part?** Most of the time goes into waiting. In a first run over 10 commits, Lookback was idle for 79% of it while the browser, git and GitHub worked, so another language would hardly be noticed there. The part that inspects each page has to be JavaScript in any case, because it runs inside the page. Pictures are different. They are compared again every time a project is opened, and finding out what moved means searching through a million pixels many times. That part is in Rust. Opening a project with 26 commits again went from 3.2 to 2.4 seconds, but the better reason is what it can now tell you.

**Why no AI?** The question is what changed, and that has an exact answer. Fixed rules give the same one every time, cost nothing, and never invent a button.

## Development

```sh
git clone https://github.com/meruw/lookback.git && cd lookback && npm install
node src/main.ts you/your-app   # Node.js runs the TypeScript as it is
npm test          # build small sites with a known history and check what Lookback says about them
npm run check     # check types, rules and format
npm run format    # put the format right
npm run engine    # test and build the picture engine, only if you change it (needs Rust)
```

The tests need Chrome or Edge and never touch a real repository. On GitHub they run on Windows, macOS and Linux with every change.

| File | What it does |
| --- | --- |
| [`src/home.ts`](../src/home.ts), [`web/home.html`](../web/home.html), [`src/desktop.ts`](../src/desktop.ts) | The start page, and the icon on the desktop |
| [`src/main.ts`](../src/main.ts), [`src/options.ts`](../src/options.ts), [`src/tell.ts`](../src/tell.ts) | The command, its options, and what it says in the terminal |
| [`src/session.ts`](../src/session.ts) | One open project, with everything that belongs to it |
| [`src/github.ts`](../src/github.ts) | Everything that talks to GitHub |
| [`src/repo.ts`](../src/repo.ts) | Reads files of any commit from the bare clone |
| [`src/source.ts`](../src/source.ts) | Decides where each version can be seen |
| [`src/apps.ts`](../src/apps.ts), [`src/build.ts`](../src/build.ts) | Find the app inside a commit and build it |
| [`src/hint.ts`](../src/hint.ts) | Says why a project has nothing to show, and what would help |
| [`src/capture.ts`](../src/capture.ts) | Takes repeatable pictures and lists what is visible |
| [`src/web.ts`](../src/web.ts) | Asks for files on the web, so that the browser needs no way there |
| [`engine/`](../engine), [`src/pictures.ts`](../src/pictures.ts) | Find where two pictures differ, in Rust, and the bridge to it |
| [`src/diff.ts`](../src/diff.ts) | Says what changed, in plain words |
| [`src/timeline.ts`](../src/timeline.ts) | Turns commits into versions |
| [`src/restore.ts`](../src/restore.ts) | Goes back, takes out one change, and undoes both |
| [`src/answers.ts`](../src/answers.ts) | Writes down what a server answers, and gives it to old versions |
| [`src/share.ts`](../src/share.ts) | Saves a history as a web page |
| [`action.yml`](../action.yml), [`action/start.ts`](../action/start.ts) | Lookback as a GitHub Action |
| [`src/trouble.ts`](../src/trouble.ts) | Explains what went wrong in one sentence |
| [`src/watch.ts`](../src/watch.ts), [`src/alerts.ts`](../src/alerts.ts) | Notice new versions, and say what was lost |
| [`src/checkup.ts`](../src/checkup.ts) | Finds what is wrong on a page |
| [`src/online.ts`](../src/online.ts), [`web/online.js`](../web/online.js) | What visitors see, and why publishing failed |
| [`src/saved.ts`](../src/saved.ts) | Names for versions, kept on GitHub |
| [`src/weight.ts`](../src/weight.ts), [`web/weight.js`](../web/weight.js) | How heavy every version is, and what made it so |
| [`src/portrait.ts`](../src/portrait.ts) | The picture for a README |
| [`src/promises.ts`](../src/promises.ts), [`web/promises.js`](../web/promises.js) | What must stay, and the sign on pull requests |
| [`src/edit.ts`](../src/edit.ts), [`web/edit.js`](../web/edit.js) | Changes words and pictures by hand |
| [`src/press.ts`](../src/press.ts) | Finds buttons that do nothing |
| [`src/steps.ts`](../src/steps.ts), [`web/broke.js`](../web/broke.js) | The search for the change that broke something |
| [`src/card.ts`](../src/card.ts), [`web/card.js`](../web/card.js) | How the app introduces itself |
| [`src/guard.ts`](../src/guard.ts), [`web/guard.js`](../web/guard.js) | Keys that people can read, and parts with known holes |
| [`src/style.ts`](../src/style.ts), [`web/style.js`](../web/style.js) | Colors, letters and buttons, and what is almost the same |
| [`src/digest.ts`](../src/digest.ts), [`web/since.js`](../web/since.js) | What happened since the last visit, and the letter of the week |
| [`src/atlas.ts`](../src/atlas.ts), [`web/map.js`](../web/map.js) | Walks through the app and draws the map |
| [`src/tryouts.ts`](../src/tryouts.ts) | Puts each branch together with the app of today |
| [`src/pull.ts`](../src/pull.ts) | Says on a pull request how the app would look with it |
| [`src/news.ts`](../src/news.ts), [`web/news.js`](../web/news.js) | Turns versions into a draft of a release |
| [`src/wishes.ts`](../src/wishes.ts) | Turns a wish into an issue, and shows what became of it |
| [`src/film.ts`](../src/film.ts), [`web/film.html`](../web/film.html) | Turn a history into a film |
| [`src/server.ts`](../src/server.ts), [`web/index.html`](../web/index.html), [`web/rooms.js`](../web/rooms.js) | The local app |
| [`src/changes.ts`](../src/changes.ts) | Everything that people can change from there |
| [`src/door.ts`](../src/door.ts) | Keeps out other people who use the same computer |

Found a problem or missing something? [Open an issue](https://github.com/meruw/lookback/issues).

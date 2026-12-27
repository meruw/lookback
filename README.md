<div align="center">

<img src="docs/logo.svg" width="180" alt="">

# Lookback

**See what your app looked like at every commit, spot the moment something went missing, and go back.**

![Status: prototype](https://img.shields.io/badge/status-prototype-d42a14) [![Tests](https://img.shields.io/github/actions/workflow/status/meruw/lookback/test.yml?branch=main&label=tests&color=121212)](https://github.com/meruw/lookback/actions/workflows/test.yml) ![Windows, macOS and Linux](https://img.shields.io/badge/Windows-macOS%20%7C%20Linux-121212) ![TypeScript and Rust](https://img.shields.io/badge/TypeScript-%2B%20Rust-121212) [![License: MIT](https://img.shields.io/badge/license-MIT-121212)](LICENSE)

**[See it live](https://meruw.dev/lookback/)** · [Quick start](#quick-start) · [What it works with](#what-it-works-with) · [How it works](#how-it-works) · [Catching up](#catching-up) · [Online](#online) · [Map](#the-map) · [Try-outs](#try-outs) · [Pull requests](#pictures-on-every-pull-request) · [What must stay](#what-must-stay) · [Check-up](#check-up) · [Style](#style) · [Wishes](#wishes) · [What’s new](#whats-new) · [Going back](#going-back) · [By hand](#changing-it-yourself) · [When it broke](#when-did-it-break) · [When shared](#when-somebody-shares-it) · [Safety](#safety) · [Sharing](#sharing-a-history) · [Automatic](#a-history-that-updates-itself) · [Limits](#limits)

</div>

[![Lookback moves through 24 versions of a real app, from a pink cube to a garden and then a landing page. The last version is an almost empty sky. It is compared with the one before, and then the app goes back.](docs/demo.webp)](https://meruw.dev/lookback/)

<p align="center"><sub>The history of a real app, <a href="https://flowers.meruw.dev">flowers4u</a>, up to the day a commit called “fix: smooth landing” left its first screen almost empty. Going back is replayed on a copy. <a href="https://meruw.dev/lookback/">Walk through its whole history</a>.</sub></p>

## Why

When an agent writes your code, you stop checking diffs. You open the app and see whether it looks right. When it does not, GitHub can show you every line that changed, but not when the button disappeared.

Lookback reads the history of a GitHub repository and shows it the way people saw it. It is made for people who direct an app and do not read its code.

**See what happened**

- **One picture per version.** Commits that changed nothing visible are folded away, so the 247 commits of the app above become 28 versions worth looking at.
- **Changes in plain words.** You read *Title "It starts with a song." now says "Choose the song"* instead of `+12 −40`, and see it circled on the picture. A new drawing or another color counts too, even when no word changed.
- **Whole pages, phones and inner screens.** Follow several pages down to their end, on a computer and on a phone, also the ones [behind a few clicks or a form](#screens-behind-clicks-and-forms).
- **As others see it.** Follow it [in the dark and in other languages](#in-the-dark-and-in-other-languages) too, and learn what cannot be read there or is not translated.
- **What you missed.** See [what is different since you were here](#catching-up), or get it by mail once a week.
- **The life of anything.** Click on a button, a title or a drawing, and see when it appeared, how it changed and when it was lost. Or [type a few words](#finding-your-way) and find every version that had them.
- **Old versions that still run.** Open most of them in your browser and click around.

**Know how it is today**

- **Online.** See [what visitors get right now](#online), how far they are behind, and why publishing failed.
- **A map of your app.** [Every screen at once](#the-map), how people get from one to the next, and which links lead nowhere.
- **A check-up.** Learn which links, pictures and texts [are broken](#check-up), which buttons do nothing, since when, and which commit made the app slow to load.
- **First impressions.** See how your app looks [in a tab, on Google and in a chat](#when-somebody-shares-it), before anybody opens it.
- **Keys that everybody can read.** Lookback finds [secret keys](#safety) in your website, your code and its history, and puts the warnings of GitHub in plain words.
- **A style guide that writes itself.** [Every color, letter and button](#style) in use, which ones are almost the same, and since when.
- **Eyes on your project.** Watch new versions arrive while you or your agents work, and get an issue on GitHub when a button is lost.

**Decide what comes next**

- **Your own hand.** Click on a text or a picture and [change it yourself](#changing-it-yourself), without code and without an agent.
- **The change that broke it.** Try a few old versions, say whether it works there, and [find the one](#when-did-it-break) that did it.
- **A way back.** [Return to any version](#going-back), or take out a single change and keep everything after it. You see a picture of the result first, nothing is deleted, and you can undo it.
- **Try-outs side by side.** See your app [with each branch in it](#try-outs), and keep the one you like.
- **Things that must stay.** Point at a button and say that nobody may take it away. GitHub [puts a red sign](#what-must-stay) on every pull request that would.
- **Pictures on every pull request.** GitHub shows [before and after](#pictures-on-every-pull-request) under each one, with what would break, so you can decide on your phone.
- **Wishes.** Point at something, say what should be different, and [it becomes an issue](#wishes) with a picture for whoever makes the app, a person or an agent.

**Show it to others**

- **What’s new.** Choose what to tell the people who use your app, say it in your words, and get [a release on GitHub](#whats-new) with pictures.
- **A picture for your README** that [never gets old](#a-picture-for-your-readme).
- **A link or a film.** Save the whole history [as a web page](#sharing-a-history) or as an animated picture.

There is no AI in it and no account to create. The comparison follows fixed rules, and the pictures stay on your computer.

![A version of a long page, scrolled to a new part with a title, a text and a button. Each has a red circle around it, and red marks on a bar at the side show where on the page they are.](docs/whole-page.webp)

![One version of the app. A title has a red circle around it, and a dashed one marks where a line of text used to be. Next to it, a list says what is gone and what changed.](docs/words.webp)

<table>
<tr>
<td width="50%"><img src="docs/compare.webp" alt="The first version of the app, a pink cube, on the left, and its landing page two months later on the right, split by a line that can be dragged."></td>
<td width="50%"><img src="docs/go-back.webp" alt="A dialog asks whether to go back to November 1, and explains that the versions in between stay on the timeline."></td>
</tr>
<tr>
<td><b>Compare any two versions.</b> Drag the line to see one turn into the other.</td>
<td><b>Go back.</b> Lookback tells you what will happen before it does anything.</td>
</tr>
</table>

![Pictures of the same app next to each other: the one of now, and ideas made on branches. Each idea has a list of what changes and a button that says “Keep this one”.](docs/try-outs.webp)

## Quick start

You need [Node.js](https://nodejs.org) 22.18 or newer, [Git](https://git-scm.com) (2.38 or newer to undo a single change and to see try-outs), the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`), and Google Chrome or Microsoft Edge. Then start it:

```sh
npx github:meruw/lookback
```

Your browser opens with a list of your projects. Choose one, or paste the address of any project on GitHub, such as `meruw/butterfly-effect`. Lookback finds out whether the app has to be built, and explains every setting. **Put Lookback on my desktop** leaves an icon there, so you do not need a terminal again.

![The start page. A field to find a project, and below it a film strip with the last picture of the projects that were open before.](docs/start.webp)

The same settings exist as options, for those who prefer to type:

| Your project | Command |
| --- | --- |
| Is plain HTML, or has a public address for each deployment | `npx github:meruw/lookback you/your-app` |
| Has to be built first (React, Vite, Next.js and similar) | `npx github:meruw/lookback you/your-app --build` |
| Is yours, and you want to change it from here | `npx github:meruw/lookback you/your-app --restore` |
| Is used on phones | `npx github:meruw/lookback you/your-app --phone` |
| Is being worked on right now | `npx github:meruw/lookback you/your-app --watch` |
| Is empty without its server, or needs a sign-in | `npx github:meruw/lookback you/your-app --record https://your-app.com` |

> [!WARNING]
> `--build` installs and runs the project's own code on your computer. Use it only with repositories you trust.

<details>
<summary><b>All options</b></summary>

| Option | Meaning | Default |
| --- | --- | --- |
| `--build` | Build the versions that need it | off |
| `--restore` | Allow changes on GitHub: go back, undo one, change words and pictures, keep a try-out, name a version, publish again, save a wish or a draft of a release. Needs write access to the repository | off |
| `--app` | Folder of the web app, such as `apps/web` | found automatically |
| `--env` | A file with the public settings the app needs, used as `.env.local` while building | none |
| `--page` | Page to follow, such as `about/`, or a [screen behind clicks](#screens-behind-clicks-and-forms). Repeat it to follow several | the home page |
| `--phone` | Follow how the app looks on a phone too | off |
| `--dark` | Follow how it looks [in the dark](#in-the-dark-and-in-other-languages) too | off |
| `--also` | Follow it in another language too, such as `es`. Repeat it for several | none |
| `--record` | Address of your app. Show it once, so that old versions have data | none |
| `--answers` | File to keep what was recorded in | a temporary folder |
| `--forget` | Delete what was recorded | |
| `--lang` | Language to ask the app for, such as `en-US`, if it speaks several | the one of your computer |
| `--max` | How many commits to go back, up to 1000 | `100` |
| `--jobs` | How many versions to prepare at the same time | up to 4 |
| `--port` | Port of the local app | `4173`, or the next one that is free |
| `--watch` | Keep looking, and add new versions while you work | off |
| `--alert` | Open an issue when a button, a field or a page is lost, and close it when it is back | off |
| `--pull` | Say on the pull request with this number how the app would look with it, and exit. Needs write access | none |
| `--film` | Save the history as an animated picture in this `.gif` file and exit | off |
| `--picture` | Save how the app looks today in this `.webp` or `.png` file, for a README, and exit | off |
| `--readme` | Keep such a picture on GitHub, on a branch called `lookback`, and exit. Needs write access | off |
| `--week` | Write [what changed since the last time](#catching-up) in an issue, with pictures, and exit. Needs write access | off |
| `--share` | Save the history as a web page in this folder and exit | off |
| `--address` | Where that page will live, so that links to it show a picture | none |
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
| Apps that get their data from an API, also behind a sign-in | Yes, after you [show them once](#apps-with-a-server-or-a-sign-in) | Yes, without data | `--record` |
| Pages that a server puts together with data, as Rails, Django or WordPress do | No | No | |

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

**The same version always gives the same picture.** Otherwise a clock or an animation would look like a change. The page believes it is noon on the day of its commit, its clock only moves when Lookback says so, chance is fixed, and Lookback waits until two pictures in a row are identical.

**It compares things first, and pixels second.** From each page it lists the buttons, fields, titles, links, pictures and texts a person could see, with their words, place and colors, and matches them with those of the version before. That is how it can tell a renamed button from one that is gone, or notice a button that is still there but covered by a banner. What has no words is found in the pictures themselves.

**It scrolls like a person.** Many pages show things only when somebody gets there, so one tall picture taken from above would miss them. Lookback stops at every screen, waits until everything has arrived and stands still, and joins the pictures. A header that stays on top is in them once. It goes down ten screens at most. In apps with a side bar, where only a box in the middle scrolls, it scrolls that box.

**It does not check out old commits to show them.** Finished files are read straight from a bare clone. Each version gets an address of its own, `v<commit>.localhost`, so versions cannot see each other's data.

**It avoids work.** Commits that left the app's files alone need no picture and no build, and everything is remembered for the next time.

### The picture engine

A plain comparison of two pictures says that everything below a new banner changed. The engine in [`engine/`](engine) works it out in three steps:

1. **Count** the pixels an eye could tell apart, leaving out the soft edges around letters. It gives exactly the same count as [pixelmatch](https://github.com/mapbox/pixelmatch), and the tests check that.
2. **Follow what moved.** Every piece of the new picture looks for itself in the old one and votes for how far it traveled.
3. **Gather the rest** into places where something appeared, went away or changed. Lookback then drops the ones that the page's words already explain.

Whole pages rarely have the same height. A new part in the middle pushes down everything below it, much farther than step two looks. So before the three steps, the engine gives every line of both pages a number and lines them up like the lines of two texts. Only what has no partner is compared.

The engine also finds a thing again in other pictures, for [its life](#the-life-of-a-thing), measures whether [words can be read](#check-up), and writes the films. It is written in Rust without dependencies and runs as WebAssembly, a single file of 190 KB that works in Node.js and inside the page. You do not need Rust to use Lookback. On 133 pairs of real pictures it took 24 ms per pair, against 64 ms for the JavaScript libraries it replaced, which only did the first step. Going through 200 whole pages of the app above, 1175 points high on average, it took 21 ms per pair.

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

## Apps with a server or a sign-in

Many apps are an empty shell until their server answers, and old versions have no server. So you show the app once:

```sh
npx github:meruw/lookback you/your-app --record https://your-app.com
```

A browser window opens. Sign in if you need to, go to the page you want to follow, wait until it is complete, and close the window. Lookback writes down what the server answered and gives the same answers to every version, which also starts signed in. No server or database has to run. An address on your computer works too, such as `http://localhost:5173`.

The data stays on your computer. Before it is saved, Lookback takes out the signatures of tokens, keys, and cookies that scripts cannot read, so the file does not open your account. What the pages show is in it, though, and in the pictures: record with made-up data if you want to share the history. `--forget` deletes it.

A version that asks for something nobody recorded still shows a gap, and Lookback marks it.

## Screens behind clicks and forms

Many screens have no address: people get there by clicking. Write down the way as you would say it:

```sh
npx github:meruw/lookback you/your-app --page "/ > Start the demo > Settings"
npx github:meruw/lookback you/your-app --page "/ > Your name: Ana > Size: Large > Next"
```

With a colon, Lookback writes in a field, chooses from a list or ticks a box. `Enter` presses that key. The way is part of the name of the screen, so never write a password there. For a sign-in, [show it once](#apps-with-a-server-or-a-sign-in). Lookback keeps back every request that would carry what was written, so a form only leads on when the app can do that by itself or when its answer was recorded.

Lookback clicks its way there in every version. It recognizes a button that was reworded, and skips a welcome message that no longer shows up. When the way is blocked, the history says which button is missing. With `--record` you do not have to write anything: Lookback watches how you get there.

## In the dark, and in other languages

![The history of an app, seen on a device that is dark at night. The versions of November 30 and later are dark. Next to the picture it says that a line of text is hard to read there.](docs/dark.webp)

You see your app by day and in your language. Others do not. With `--dark` and `--also es`, or the same settings on the start page, every page is followed in those ways too, as **Home (dark)** and **Home (Spanish)**.

- **In the dark** Lookback finds the words that disappear, which nobody notices by day.
- **In another language** it lists what is not translated, and the commit that forgot it. Names, addresses and single words are left out, because those are often the same.
- When a change is the same everywhere, it is told once.

Lookback asks as a browser does: it says that the device is dark, or which language it wants. An app that only switches with a button of its own needs [the way to that button](#screens-behind-clicks-and-forms). [Screens behind clicks](#screens-behind-clicks-and-forms) are followed in the dark, but not in other languages, because the words to click on are other ones there. Every way of looking takes as long as the first one, so a long history takes longer.

## The life of a thing

Click on anything in a picture. The panel tells its story, with a small picture of every turn: when it appeared, what it said, where it moved, when it looked different and when it was lost. The film strip shows in which versions it exists.

Things with a name, such as buttons and titles, are followed from version to version. Drawings have no name, so they are looked for by eye: the engine traces what is under the pointer and searches every picture for it. That happens inside the page, also on a shared one.

## Finding your way

![The history of an app. Somebody typed “cake” above the film strip. Three versions are lit, the text is circled on the picture, and a list says when it was there. Two versions have a yellow label with a star and a name.](docs/find.webp)

**Find words in any version** looks through everything that ever stood on the pages you follow, and through the titles of the commits. Accents and capitals do not matter. The versions that had the words light up, and a click tells the whole life of a find. It works on a shared history too.

**Save this version** gives it a name of your own, such as “The one my client liked”. The names are kept on GitHub with the project, away from its tags and branches, so everybody who opens it with Lookback finds them, and no workflow takes them for a release. Removing a name leaves the version where it is.

## Catching up

![A page says “3 new versions since Nov 23”. Below it are two pictures, half the app of then and half the app of now, with what is gone, new and changed. Lists say what must stay and does not, what is not right since then, and how it got there.](docs/catch-up.webp)

You were away, and your agents were not. **Catch up** puts the app you saw last next to the one of now. It tells what is different **in the end**: what came and went in between is only listed as the way there. It also says what broke since then, what was put right, whether something that [must stay](#what-must-stay) is gone, and which pull requests wait for you. Instead of your last visit, you can choose a week, a month or the first version.

GitHub can send you the same once a week. Save this file as `.github/workflows/week.yml`:

```yaml
name: Week
on:
  schedule:
    - cron: '0 7 * * 1'  # Mondays at seven, in UTC
permissions:
  contents: write  # keeps the pictures, away from your branches
  issues: write    # writes the letter
jobs:
  week:
    runs-on: ubuntu-latest
    steps:
      - uses: meruw/lookback@v0
        with:
          week: true
          publish: false
          build: true  # only if the app has to be built
```

The first letter opens an issue, and every later one is a comment in it. GitHub sends them by mail to everybody who watches the project. When nothing that people can see happened, there is no letter, and when you close the issue, there are no more of them. In a public repository, everybody can read it.

## Online

![A page says that visitors are two versions behind. A box says that the last try to publish failed, at the step “Build”, with the reason and a button to try again. Below, a picture of the website, and a list of what is missing there.](docs/online.webp)

What is on GitHub and what visitors get are not always the same. **Online** opens your website as a visitor would and compares it with your newest version. It says which version people have, how many came after it, and what they are missing.

When publishing failed, you see at which step and why, without reading a log. **Try again** starts it once more, and **Ask for a fix** makes [a wish](#wishes) of it.

Lookback takes the address from the About box of the repository, or from GitHub Pages. If there is none, it asks you for one and remembers it on your computer. Which version is online it learns from the deployments on GitHub, or from the workflow that publishes your app. When your website shows data that the picture of your newest version cannot have, it says so instead of calling that a difference.

## The map

![Pictures of all screens of an app, joined by red lines: the home page on the left, and to its right the pages people reach from there. One of them is a dashed frame that says “This page does not exist”.](docs/map.webp)

People who direct an app rarely know all of it. **Map** starts at the home page of today, follows every link, and draws what it finds. Click on a screen to see the whole page, how people get there, and what is wrong with it. **See its history** follows that screen from then on.

- A link that leads nowhere is a dashed frame, with the words people click on to get there.
- Pages of a finished website that Lookback found no link to are listed below it.
- Of pages that are alike, such as the posts of a blog, it opens three and counts the rest. It stops after 40.
- It follows links, not buttons. For a screen behind a button, [write down the way](#screens-behind-clicks-and-forms).

## Try-outs

When agents write the code, trying three ideas costs little. Ask yours for each idea on its own branch, open **Try-outs**, and choose by looking.

Every picture shows your app **of today** with that branch in it, not the branch as it was when it started. Drag over a picture to compare it with the app of now. **Open it** starts it in your browser.

**Keep this one** adds it to the default branch with a merge commit. The files are exactly those of the picture. If the branch has a pull request, GitHub marks it as merged. You can take it back with one click.

- When a branch and the newest version changed the same places, Lookback shows the branch by itself and says which files clash. It does not guess.
- A try-out that you kept and took back does not return to the list, because its branch is part of the history by then. To have it again, go back to the version where you kept it.
- Pull requests from other people's copies are counted, but not shown, because building them would run a stranger's code on your computer.

## Pictures on every pull request

![A comment on a pull request. Two pictures show the same part of a page, today and with the pull request, with red rings around a button that is gone and a link that is new. Below, a list says what changes, and a warning says that the new link leads to a page that does not exist.](docs/pull-request.webp)

An agent opens a pull request while you are away. GitHub shows you the lines of code, and with this file, saved as `.github/workflows/looks.yml`, also what they do to your app:

```yaml
name: Looks
on: pull_request
permissions:
  contents: write       # keeps the pictures, away from your branches
  pull-requests: write  # writes the comment
  statuses: write       # puts a sign when something that must stay would be lost
jobs:
  looks:
    runs-on: ubuntu-latest
    steps:
      - uses: meruw/lookback@v0
        with:
          build: true  # only if the app has to be built
```

- The pictures show your app **of today** with the pull request in it, on a computer and on a phone, at the place that changes.
- It says what would be broken, such as a link to a page that does not exist, and what the pull request puts right.
- There is one comment. When more work arrives, it is brought up to date. When nobody could see a difference, there is none.
- A pull request from somebody else's copy of the project may not write, so GitHub shows the words in the summary of the run, without pictures. Never use `pull_request_target` for this: it would give the code of strangers all the rights of your project. Lookback refuses to run with it.
- With `build: true`, the code of the pull request and the packages it installs run in that job, next to a token that may write to the repository. Install scripts are off, and a build does not get the token, but it could look for it. That is the same in any workflow that builds with these permissions. If you do not trust your packages that far, leave the workflow out and use one of the ways below.

Without a workflow, `npx github:meruw/lookback you/your-app --pull 12` does the same once. **Put these pictures on the pull request** in the try-outs writes the comment, without the sign.

## What must stay

![Two things that must stay. The link “Prices” is red: it is gone since December 14, with the name of the commit that took it away. The button “Book” was there in every version, and says “Book a court” now.](docs/must-stay.webp)

Agents tidy up, and sometimes a button that people need goes with it. Click on the thing in the history, choose **This must stay**, and say how much you mean it:

- It has to be **there**. It may move and be reworded, as long as it is still the same thing. New words are always mentioned, so that you can judge yourself.
- It has to be seen **without scrolling**, with nothing in front of it.
- It has to say **exactly these words**.

If the thing is there on a computer and on a phone, it has to stay on both. Lookback looks for it in every version, and the check-up says which commit lost it. A try-out that would lose it says so before you keep it. With [the workflow for pull requests](#pictures-on-every-pull-request), GitHub shows a green or a red sign called **Lookback: what must stay** next to each one.

To make it a rule, open **Settings → Rules** on GitHub, add a rule for your main branch, and require that sign. Then nobody can merge a pull request that breaks it. Every pull request into your main branch gets the sign, except those from other people's copies of the project, because their runs may not write. When something could not be checked, for example because the workflow does not follow its page, the sign says so. What must stay is kept on GitHub with the project, away from the code, so an agent cannot change it by the way.

## Check-up

![A list of three things that are not right today. Each has a small picture with a red ring, a sentence such as “Link Prices leads to a page that does not exist”, the date and the commit where it began, and a button to ask for a fix.](docs/check-up.webp)

An app can open and still be broken. For every version, Lookback looks for:

- pictures and files that do not load, and pictures so heavy that they take long on a phone
- links to pages, or to parts of a page, that do not exist
- words that are hard to read, and buttons cut off at the edge of the screen
- on phones, pages that are wider than the screen and buttons too small for a finger
- errors that the page reports, and buttons without a name for people who listen to the page
- buttons that do nothing, links that lead nowhere, and forms that nobody reads

It tells **since when**, also when the commit that broke something changed nothing you could see on the page.

Whether words can be read is measured in the picture, not in the styles. That works on photographs and drawings too, where tools that read styles have to give up, and down to the end of the page. Lookback only speaks up below a contrast of 2.5 to 1, or 1.8 to 1 for large letters. The recommendation of [WCAG](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), 4.5 and 3, is stricter, so this is no accessibility audit. It would rather miss something than raise a false alarm.

### Buttons that do nothing

![A list of four things that are not right today. A form that only loads the page again, a button “Get directions” that does nothing when people press it, and two links that lead nowhere. Each has a small picture with a red ring and the commit where it began.](docs/nothing.webp)

An agent often draws a button before anybody decided what it does, and then nobody comes back to it. Lookback looks at who listens to every button, also in React, Vue, Svelte and others, and presses the ones where nobody does, or only code that is empty or writes to the console. If nothing happens then, nothing at all, it says so. What a button does may be invisible, such as copying a text or playing a sound, and that counts.

It never presses anything on your real website, and nothing leaves your computer while it tries. When it is not sure, it says nothing: for example when a part of the app did not load, or when one piece of code listens to the whole page and could mean any button. A button that does something, but the wrong thing, is for you to find: [this is how](#when-did-it-break).

### How heavy it is

![A large “1.4 MB”, and a bar for every version. The fourth one is red and says “+1.4 MB”. Below, a sentence names the picture that did it, and a list shows what weighs most.](docs/weight.webp)

Apps get slow one commit at a time. At the end of the check-up, a bar for every version shows what people have to download before they see the first screen. The commits that made it much heavier are red, with the file that did it, also when nothing on the page changed. When a commit before it could not be shown, it says that too, because then nobody knows which of them it was. Text is counted packed, as websites send it. Versions that Lookback builds are somewhat heavier than the real ones, because their code is not made smaller. They are only compared with each other.

## Style

![A page says “4 pairs are almost the same”. Two greens next to each other can hardly be told apart, two texts have letters of 18 and 19 px, and two buttons have rounder and less round corners. Each has the date it came with and a button to ask for a fix.](docs/style.webp)

When an app is made one request at a time, it collects a second green, a fifth size of letters and a button with rounder corners. Nobody decided that, and people feel it. **Style** lists every color, letter and button of the pages you follow, finds pairs that are almost the same, and names the commit the second one came with. **Ask for a fix** turns a pair into [a wish](#wishes) that says which one to keep.

Colors are compared [as eyes see them](https://bottosson.github.io/posts/oklab/), not by their numbers. Steps of gray are often meant, so those have to be much closer before Lookback says anything, and a color that only comes about because something shines through is never blamed. Colors inside of pictures do not count.

## When somebody shares it

![Four small pictures of the same app: in the tab of a browser, on Google, in a chat and on the screen of a phone. It is called “Vite App” everywhere. Below, a list says that this is the name of a tool, that the app does not say what it is, and that a link to it shows no picture. Each has a button to put it right.](docs/shared.webp)

People meet your app before they open it: in a tab, on Google, in a chat, on the screen of a phone. Tools write their own name there, and nobody looks at it again. **When shared** shows all four, says what is not right, since when, and what the app was called before.

- **Names that a tool wrote**, such as “Vite App” or “Create Next App”, and icons that belong to a tool.
- **Pictures that chats cannot find**, because the address is not a full one, leads to somebody's own computer, or to nothing. WhatsApp also [leaves out](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews/) those of more than 600 KB.
- **What only a script writes.** Chats read the page as it is sent and do not run it, so they may show another name than you see.

With `--restore` you put it right there: write the name and the description, or let Lookback make a picture of your app for chats. It changes the page of your app and shows you the result first. Apps that put their pages together from code, as Next.js does, can get another name this way, but no new description or picture. For those, **Ask for a fix**.

## Safety

![A page says “Everybody can read 1 secret”. Below it is an OpenAI key, of which only the beginning and the end can be seen, with what somebody could do with it, the commit it came with, and what to do in three steps. A list follows with parts of the app that have known holes.](docs/safety.webp)

A secret key in an app is like a key under the door mat: whoever looks finds it, and you pay the bill. **Safety** reads what your website sends to its visitors, the code of today on every branch, and everything that was ever in its history, where a key stays after somebody took it out. It says who can read it, what they could do with it, since when, and what to do now, in the right order.

- It knows the keys of Anthropic, OpenAI, OpenRouter, Gemini, Groq, Hugging Face, Replicate, Stripe, GitHub, Amazon, Slack, SendGrid, Resend, Telegram and Supabase, private keys, addresses of databases with a password, and files with settings such as `.env`. Keys that are meant to be public are left out, and so are examples. This is no promise that nothing else is there.
- **A key never leaves your computer.** You see its first and last letters, and what you copy for your agent has only those. Lookback writes no issue about it, because in a public project that would show everybody where to look.
- **Parts with known holes** are the [Dependabot alerts](https://docs.github.com/en/code-security/dependabot/dependabot-alerts/about-dependabot-alerts) of GitHub in plain words. Each part is told once, with the version that puts all of it right. When Dependabot has a pull request for it, you can see [your app with the fix](#try-outs) before you keep it.

## Wishes

![A dialog with a picture of the app, where the button “Book” has a red ring around it. Next to it somebody wrote: Make this button much bigger. My mother did not find it.](docs/wish.webp)

Choose **Ask for a change**, click on what you mean, and say what should be different. You can send it two ways:

- **Save on GitHub** writes an issue with your words, the picture with a ring around the thing, and what helps to find it in the code. When a commit closes the issue, **Wishes** shows it before and after. If it is not right yet, one click opens it again.
- **Copy for my agent** copies the same as text, with the path of the picture, to paste into a chat with an agent on your computer. Lookback sends nothing.

The pictures live in the repository under `refs/lookback/pictures`, away from its branches. They start no workflow, are not downloaded with the code, and only people who can see the repository can see them. In a public repository, that is everybody.

## What’s new

![A list of three changes since the release v1.3.0. Each has a picture of the place that changed, a field with a sentence somebody wrote about it, and a check box. Next to it are a title, the name v1.4.0 and a button that says “Save as a draft”.](docs/whats-new.webp)

The people who use your app do not read commits. **What’s new** lists what they could see since the last release, with a picture of each change. Choose what to tell, say it in your own words, and save it as a **draft** of a release on GitHub. Nobody sees a draft until you read it there and publish it.

What was undone later is left out at first. Releases also show up on the film strip, so you can see what people had with each of them.

## Going back

With `--restore`, every earlier version has a **Go back to this version** button. After you confirm, Lookback adds one commit to the default branch with the files of that version.

**Undo only this change** is for the times when something broke and good work came after it. Lookback merges the files without that one change, takes a real picture of the result, and shows it next to the app of now. Only then it asks. If later changes built on it, Lookback names the files and does nothing.

- **History only grows.** Lookback never forces your branches, so GitHub refuses any change that would drop a commit. The only one it replaces is its own, `lookback`, with [the picture for the README](#a-picture-for-your-readme).
- **Other people's work is safe.** If the project changed since you opened it, nothing happens and Lookback tells you.
- **Undo is one click.** It adds another commit that brings the newer files back.
- **Files go back, data does not.** All files of the repository return, not only the visible ones. If the database setup is different in that version, Lookback warns you first.

## Changing it yourself

![A dialog asks: Change “Your court, five minutes away” to “Your court, just around the corner”? Two pictures show the app now and afterwards, and a line below says which title changes.](docs/by-hand.webp)

For another word or another photograph you need no agent. With `--restore`, click on it in the newest version and choose **Change the words** or **Change the picture**. Lookback finds the place in the code, changes only that, and takes a real picture of the result. When you like it, it becomes a commit, and **Undo** takes it back.

- **It checks itself.** The same words may be written in several places. Lookback tries them one after the other, until the thing you clicked on says what you wrote. If it never does, nothing changes. You can also change all of them at once. When the code uses the same words to decide something, Lookback says so, because then more than a word may change.
- **Only the words you changed are touched**, so what is bold or a link stays that way. What you write cannot become code.
- **A picture gets the place of the old one**, in the same file. Photographs are made smaller first, because one from a phone would make the page slow.
- Words that the app puts together, or gets from a server, are not in the code like that. Lookback says so, and you can [ask for the change](#wishes) instead.

An app that has to be built is built once for every place that is tried, so there it takes longer.

## When did it break?

![An app of November 21 runs inside of Lookback. Next to it are four answers: It works, It is broken, It was not there yet, I cannot tell. A bar below shows how many versions are left.](docs/broke.webp)

Some things break without looking different: a button that saves nothing, a price that is wrong. Lookback cannot know what is right, but you can. In the check-up, choose **Find when it broke**, and say what does not work. Your app opens as it was in the middle of its history. Try it, answer, and half of the versions are ruled out. A hundred commits take seven answers. Then you know which change did it, and can undo only that one or ask for a fix.

Every commit that changed the app is in the search, also those that no picture shows. This is what programmers do with [`git bisect`](https://git-scm.com/docs/git-bisect).

## A picture for your README

<p align="center"><img src="docs/readme.webp" width="760" alt="The app in the frame of a window, with a phone in front of it that shows the same page."></p>

A picture of an app in a README is out of date after a week. Lookback draws one, a window with a phone in front of it, and GitHub keeps it up to date. Add two lines to [the workflow below](#a-history-that-updates-itself), or save this one as `.github/workflows/picture.yml`:

```yaml
name: Picture
on:
  push:
    branches: [main]
permissions:
  contents: write  # puts the picture on a branch called lookback
jobs:
  picture:
    runs-on: ubuntu-latest
    steps:
      - uses: meruw/lookback@v0
        with:
          picture: true
          publish: false
          max: 1       # only the newest version matters here
          build: true  # only if the app has to be built
```

Then write this in the README, with your names in it:

```markdown
![How my app looks today](https://github.com/you/your-app/blob/lookback/app.webp?raw=true)
```

The branch holds nothing but the newest picture, so your repository does not grow. When the app looks the same, nothing is written. If you have a branch called `lookback` that Lookback did not make, it is left alone. **Picture for the README**, at the bottom of the history, does the same once and gives you the line to copy. If you [recorded data](#apps-with-a-server-or-a-sign-in) of your app, the picture shows it.

## Sharing a history

```sh
npx github:meruw/lookback you/your-app --share my-history
```

This saves a folder with a web page, the pictures and what changed between any two versions. Put it on GitHub Pages or any other website, or open `index.html` on your computer. Visitors need nothing else. [This is what they see](https://meruw.dev/lookback/).

Whoever opens the page sees the pictures and the titles of their commits, also when the repository is private. Names of people, code, and versions that did not build are left out. Lookback only saves the folder. Publishing it is up to you.

## A history that updates itself

GitHub can take the pictures of every new version and publish the page, with nothing installed anywhere. Add this file to your repository as `.github/workflows/history.yml`:

```yaml
name: History
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  history:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.lookback.outputs.url }}
    steps:
      - id: lookback
        uses: meruw/lookback@v0
        with:
          build: true  # only if the app has to be built
```

Then open **Settings → Pages** once and choose **GitHub Actions** as the source. The first run takes a picture of every version, and later ones only of what is new.

- **It never replaces your website.** If the repository already publishes one, Lookback stops and says so. Add `publish: false` to get only a folder with the page, and put it where you like.
- **Private repositories** need a paid plan for GitHub Pages. With `publish: false` they work on any plan. Remember that the page is public either way.
- **Alerts.** With `alerts: true` and the permission `issues: write`, Lookback opens an issue when a button, a field or a page is lost, with pictures of before and after. It closes the issue when the thing is back.
- **A picture for the README.** With `picture: true` and the permission `contents: write`, it also keeps [that picture](#a-picture-for-your-readme) up to date.
- **A letter every week.** With `week: true` and the permissions `issues: write` and `contents: write`, it also writes [what changed](#catching-up), at most once in a week.
- **More settings:** `phone` (on by default), `dark`, `languages`, `pages`, `app`, `language`, `settings`, `answers` and `max`. They are explained in [`action.yml`](action.yml). A file for `answers` becomes part of your repository, so record it with made-up data.

## Privacy and safety

- Lookback runs on your computer and only answers to your computer. It uploads nothing, except what you confirm: a commit when you change the project, a name for a version, what must stay, or pictures with an issue, a draft of a release, a comment on a pull request or for a README. As a GitHub Action it runs on GitHub instead, and publishes the page if you let it.
- Without `--restore`, or the same setting on the start page, it cannot change your project, write a wish or save a draft. Without `--alert` it writes no alerts, and without `--pull`, `--week` or a click no comments.
- To find buttons that do nothing, Lookback presses them in its own copy of a version, where nothing can be sent. It never presses anything on your website.
- **Safety** reads your website as a visitor would, with the scripts it loads, and nothing else on the web, and never an address inside of your home. It never shows, keeps or sends a whole key.
- The check-up and the map ask for the pages that the app links to, on the same website only, without signing in and without addresses that look like signing out or deleting.
- **Online** opens your website as a visitor would. It reads, and never sends or clicks anything. What you recorded is not used there.
- While it takes pictures, old versions may load fonts, scripts and images from the web, but their background requests to other sites are blocked. They get no connection that stays open either. Nothing is ever sent, not even to the app itself, so clicking through it and filling in its forms cannot change or delete anything. **Open version** and the search for [when it broke](#when-did-it-break) run the old page normally, without that block.
- Builds get none of your tokens or settings, and install scripts are off. They are not isolated from your computer, though.
- The interface loads its typeface from Google Fonts.

## Limits

Lookback is an early prototype.

- It fills in a form, but it never sends one. What a server would answer has to be [recorded](#apps-with-a-server-or-a-sign-in).
- A drawing that is redrawn from scratch counts as another drawing.
- Its pictures go down ten screens. Of several boxes that scroll next to each other, only the largest one is followed. A page that a phone has to shrink shows only its first screen. Animations are not followed.
- Something that must stay is recognized by its words. When they changed since, a pull request may not be able to find it. Then the sign is green and says so. In the history, **Keep the new words** puts that right.
- Changing words by hand works where they are written in the code. It knows HTML, Markdown, JavaScript and TypeScript with JSX, Vue, Svelte, Astro, and files with translations.
- The timeline follows the main line of the default branch. Work on other branches is in [Try-outs](#try-outs) until it is merged.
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
npm run check     # check the types
npm run engine    # test and build the picture engine, only if you change it (needs Rust)
```

The tests need Chrome or Edge and never touch a real repository. On GitHub they run on Windows, macOS and Linux with every change.

| File | What it does |
| --- | --- |
| [`src/home.ts`](src/home.ts), [`web/home.html`](web/home.html), [`src/desktop.ts`](src/desktop.ts) | The start page, and the icon on the desktop |
| [`src/session.ts`](src/session.ts) | One open project, with everything that belongs to it |
| [`src/github.ts`](src/github.ts) | Everything that talks to GitHub |
| [`src/repo.ts`](src/repo.ts) | Reads files of any commit from the bare clone |
| [`src/source.ts`](src/source.ts) | Decides where each version can be seen |
| [`src/apps.ts`](src/apps.ts), [`src/build.ts`](src/build.ts) | Find the app inside a commit and build it |
| [`src/capture.ts`](src/capture.ts) | Takes repeatable pictures and lists what is visible |
| [`engine/`](engine), [`src/pictures.ts`](src/pictures.ts) | Find where two pictures differ, in Rust, and the bridge to it |
| [`src/diff.ts`](src/diff.ts) | Says what changed, in plain words |
| [`src/timeline.ts`](src/timeline.ts) | Turns commits into versions |
| [`src/restore.ts`](src/restore.ts) | Goes back, takes out one change, and undoes both |
| [`src/answers.ts`](src/answers.ts) | Writes down what a server answers, and gives it to old versions |
| [`src/share.ts`](src/share.ts) | Saves a history as a web page |
| [`action.yml`](action.yml), [`action/start.ts`](action/start.ts) | Lookback as a GitHub Action |
| [`src/trouble.ts`](src/trouble.ts) | Explains what went wrong in one sentence |
| [`src/watch.ts`](src/watch.ts), [`src/alerts.ts`](src/alerts.ts) | Notice new versions, and say what was lost |
| [`src/checkup.ts`](src/checkup.ts) | Finds what is wrong on a page |
| [`src/online.ts`](src/online.ts), [`web/online.js`](web/online.js) | What visitors see, and why publishing failed |
| [`src/saved.ts`](src/saved.ts) | Names for versions, kept on GitHub |
| [`src/weight.ts`](src/weight.ts), [`web/weight.js`](web/weight.js) | How heavy every version is, and what made it so |
| [`src/portrait.ts`](src/portrait.ts) | The picture for a README |
| [`src/promises.ts`](src/promises.ts), [`web/promises.js`](web/promises.js) | What must stay, and the sign on pull requests |
| [`src/edit.ts`](src/edit.ts), [`web/edit.js`](web/edit.js) | Changes words and pictures by hand |
| [`src/press.ts`](src/press.ts) | Finds buttons that do nothing |
| [`src/steps.ts`](src/steps.ts), [`web/broke.js`](web/broke.js) | The search for the change that broke something |
| [`src/card.ts`](src/card.ts), [`web/card.js`](web/card.js) | How the app introduces itself |
| [`src/guard.ts`](src/guard.ts), [`web/guard.js`](web/guard.js) | Keys that people can read, and parts with known holes |
| [`src/style.ts`](src/style.ts), [`web/style.js`](web/style.js) | Colors, letters and buttons, and what is almost the same |
| [`src/digest.ts`](src/digest.ts), [`web/since.js`](web/since.js) | What happened since the last visit, and the letter of the week |
| [`src/atlas.ts`](src/atlas.ts), [`web/map.js`](web/map.js) | Walks through the app and draws the map |
| [`src/tryouts.ts`](src/tryouts.ts) | Puts each branch together with the app of today |
| [`src/pull.ts`](src/pull.ts) | Says on a pull request how the app would look with it |
| [`src/news.ts`](src/news.ts), [`web/news.js`](web/news.js) | Turns versions into a draft of a release |
| [`src/wishes.ts`](src/wishes.ts) | Turns a wish into an issue, and shows what became of it |
| [`src/film.ts`](src/film.ts), [`web/film.html`](web/film.html) | Turn a history into a film |
| [`src/server.ts`](src/server.ts), [`web/index.html`](web/index.html), [`web/rooms.js`](web/rooms.js) | The local app |

Found a problem or missing something? [Open an issue](https://github.com/meruw/lookback/issues).

## License

[MIT](LICENSE)

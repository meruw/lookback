<div align="center">

<img src="docs/logo.svg" width="180" alt="">

# Lookback

**See what your app looked like at every commit, spot the moment something went missing, and go back.**

![Status: prototype](https://img.shields.io/badge/status-prototype-d42a14) [![Tests](https://img.shields.io/github/actions/workflow/status/meruw/lookback/test.yml?branch=main&label=tests&color=121212)](https://github.com/meruw/lookback/actions/workflows/test.yml) ![Windows, macOS and Linux](https://img.shields.io/badge/Windows-macOS%20%7C%20Linux-121212) ![TypeScript and Rust](https://img.shields.io/badge/TypeScript-%2B%20Rust-121212) [![License: MIT](https://img.shields.io/badge/license-MIT-121212)](LICENSE)

**[See it live](https://meruw.dev/lookback/)** · [Quick start](#quick-start) · [What it can do](#what-it-can-do) · [Running by itself](docs/automation.md) · [How it works](#how-it-works) · [Privacy](#privacy-and-safety)

</div>

[![Lookback moves through 24 versions of a real app, from a pink cube to a garden and then a landing page. The last version is an almost empty sky. It is compared with the one before, and then the app goes back.](docs/demo.webp)](https://meruw.dev/lookback/)

<p align="center"><sub>The history of a real app, <a href="https://flowers.meruw.dev">flowers4u</a>, up to the day a commit called “fix: smooth landing” left its first screen almost empty. Going back is replayed on a copy. <a href="https://meruw.dev/lookback/">Walk through its whole history</a>.</sub></p>

When an agent writes your code, you stop checking diffs. You open the app and see whether it looks right. When it does not, GitHub can show you every line that changed, but not when the button disappeared.

Lookback reads the history of a GitHub repository and shows it the way people saw it, with every change in plain words. It is made for people who direct an app and do not read its code.

## Quick start

You need [Node.js](https://nodejs.org) 22.18 or newer, [Git](https://git-scm.com), the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`), and Google Chrome or Microsoft Edge. Then start it:

```sh
npx github:meruw/lookback
```

Your browser opens with a list of your projects. Choose one, or paste the address of any project on GitHub, such as `meruw/butterfly-effect`. Lookback finds out whether the app has to be built, and explains every setting. **Put Lookback on my desktop** leaves an icon there, so you do not need a terminal again.

![The start page. A field to find a project, and below it a film strip with the last picture of the projects that were open before.](docs/start.webp)

Those who prefer to type can name the project, and add [options](docs/options.md):

| Your project | Command |
| --- | --- |
| Is plain HTML, or has a public address for each deployment | `npx github:meruw/lookback you/your-app` |
| Has to be built first (React, Vite, Next.js and similar) | `npx github:meruw/lookback you/your-app --build` |
| Is yours, and you want to change it from here | `npx github:meruw/lookback you/your-app --restore` |
| Is empty without its server, or needs a sign-in | `npx github:meruw/lookback you/your-app --record https://your-app.com` |

> [!WARNING]
> `--build` installs and runs the project's own code on your computer. Use it only with repositories you trust.

### What it works with

| Project | Pictures | You need |
| --- | --- | --- |
| Plain HTML | Yes | Nothing else. If GitHub Pages takes it from another branch, `--branch gh-pages` |
| Published by Vercel, Netlify or similar | Yes, while the old addresses are public | Nothing else |
| Vite, Next.js | Yes | `--build` |
| Other tools with a `build` script, such as Astro or Create React App | Should work, less tested | `--build` |
| Apps that get their data from an API, also behind a sign-in | Yes, after you [show them once](docs/guide.md#apps-with-a-server-or-a-sign-in) | `--record` |
| Pages made with Jekyll or Hugo, or by a server, as Rails, Django or WordPress do | Not yet | |

## What it can do

![One version of the app. A title has a red circle around it, and a dashed one marks where a line of text used to be. Next to it, a list says what is gone and what changed.](docs/words.webp)

**See what happened.** Commits that changed nothing visible are folded away, so the 247 commits of the app above become 29 versions worth looking at. You read *Title "It starts with a song." now says "Choose the song"* instead of `+12 −40`, and see it circled on the picture.

- Click on anything and see [its whole life](docs/guide.md#the-life-of-a-thing), or [find words](docs/guide.md#finding-your-way) in any version.
- Follow several pages, on a computer and on a phone, also [behind clicks and forms](docs/guide.md#screens-behind-clicks-and-forms), [in the dark and in other languages](docs/guide.md#in-the-dark-and-in-other-languages).
- [Catch up](docs/guide.md#catching-up) with what is different since you were here.

![A list of three things that are not right today. Each has a small picture with a red ring, a sentence such as “Link Prices leads to a page that does not exist”, the date and the commit where it began, and a button to ask for a fix.](docs/check-up.webp)

**Know how it is today.** The [check-up](docs/guide.md#check-up) finds broken links and pictures, words that nobody can read and buttons that do nothing, and names the commit where each one began.

- See [what visitors get right now](docs/guide.md#online), and why publishing failed.
- [A map](docs/guide.md#the-map) of every screen, [a style guide](docs/guide.md#style) that writes itself, and how the app looks [when somebody shares it](docs/guide.md#when-somebody-shares-it).
- [Secret keys](docs/guide.md#safety) that everybody could read, in the website, the code and its history.

![Pictures of the same app next to each other: the one of now, and ideas made on branches. Each idea has a list of what changes and a button that says “Keep this one”.](docs/try-outs.webp)

**Decide what comes next.** Every change is shown as a real picture before it happens. Nothing is deleted, and everything can be taken back.

- [Go back](docs/guide.md#going-back) to any version, or take out a single change and keep what came after it.
- See your app [with each branch in it](docs/guide.md#try-outs), and keep the one you like.
- Say what [must stay](docs/guide.md#what-must-stay), and GitHub puts a red sign on every pull request that would take it away.
- [Change words and pictures](docs/guide.md#changing-it-yourself) with your own hand, [ask for a change](docs/guide.md#wishes) by pointing at it, or [find when it broke](docs/guide.md#when-did-it-break).
- Tell the people who use your app [what is new](docs/guide.md#whats-new), with pictures.

**Let GitHub do it.** As a [GitHub Action](docs/automation.md), Lookback writes pictures of before and after on every pull request, sends a letter once a week, keeps a picture of your app in your README up to date, and publishes its history as a web page.

![A comment on a pull request. Two pictures show the same part of a page, today and with the pull request, with red rings around a button that is gone and a link that is new. Below, a list says what changes, and a warning says that the new link leads to a page that does not exist.](docs/pull-request.webp)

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

- **The same version always gives the same picture.** The clock of the page stands still, chance is fixed, and Lookback waits until two pictures in a row are identical.
- **Things first, pixels second.** It matches the buttons, titles and texts of two versions, so it can tell a renamed button from one that is gone. What has no words is found in the pictures, by [an engine written in Rust](docs/how-it-works.md#the-picture-engine) that runs as WebAssembly.
- **A commit is only blamed for what it touched.** When it left alone every file that a page asked for, the page did not change.
- **GitHub is the only server.** History, try-outs, wishes, names of versions, releases and signs on pull requests are commits, issues, refs and statuses, read and written through [its REST and GraphQL APIs](docs/how-it-works.md#what-it-asks-github-for).

There is no AI in it and no account to create. The comparison follows [fixed rules](docs/how-it-works.md#design-choices), which cost nothing and never invent a button.

## Privacy and safety

- Lookback runs on your computer and answers only to you. Pictures and data stay there, except what you confirm.
- It uses the session of the GitHub CLI and never sees your token.
- Without `--restore`, or the same setting on the start page, it cannot change your project.
- While it takes pictures, old versions can load styles, scripts, fonts and images, and nothing else. No form and no data is sent, not even to the app itself. **Open version** runs the old page normally, without that block.
- Lookback is an early prototype. It has [limits](docs/how-it-works.md#limits), and it would rather miss something than raise a false alarm.

Read [what leaves your computer](docs/how-it-works.md#what-leaves-your-computer), and how to [report a security problem](SECURITY.md).

## Development

```sh
git clone https://github.com/meruw/lookback.git && cd lookback && npm install
node src/main.ts you/your-app   # Node.js runs the TypeScript as it is
npm test                        # builds small sites with a known history and checks what Lookback says
```

[Contributing](CONTRIBUTING.md) says what a change should keep to, and [the tour of the code](docs/how-it-works.md#development) what every file does. Found a problem or missing something? [Open an issue](https://github.com/meruw/lookback/issues).

## License

[MIT](LICENSE). The picture engine follows the rules of [pixelmatch](https://github.com/mapbox/pixelmatch) for telling pixels apart, whose [license](engine/LICENSE-pixelmatch) comes with it.

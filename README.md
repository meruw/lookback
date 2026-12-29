<div align="center">

<img src="docs/logo.svg" width="180" alt="">

# Lookback

**See what your app looked like at every commit, find the one that broke something, and undo it.**

[![Release](https://img.shields.io/github/v/release/meruw/lookback?label=release&color=121212)](https://github.com/meruw/lookback/releases) [![Tests](https://img.shields.io/github/actions/workflow/status/meruw/lookback/test.yml?branch=main&label=tests&color=121212)](https://github.com/meruw/lookback/actions/workflows/test.yml) ![Windows, macOS and Linux](https://img.shields.io/badge/Windows-macOS%20%7C%20Linux-121212) ![TypeScript and Rust](https://img.shields.io/badge/TypeScript-%2B%20Rust-121212) [![License: MIT](https://img.shields.io/badge/license-MIT-121212)](LICENSE)

**[Demo](https://lookback.meruw.dev/demo/)** · [Guide](https://lookback.meruw.dev/guide/) · [GitHub Action](https://lookback.meruw.dev/guide/action/) · [How it works](docs/how-it-works.md)

</div>

[![A screen recording of Lookback. It goes back through the versions of an app, which stand one behind the other, and then compares two of them, side by side and with a slider.](docs/demo.webp)](https://lookback.meruw.dev/demo/)

Lookback opens each commit of a GitHub repo in a browser, takes a screenshot and lists what changed. It's for people who build web apps with AI agents and don't read every diff.

## Quick start

You need [Node.js](https://nodejs.org) 22.18+, [Git](https://git-scm.com), and Chrome or Edge. On macOS and Linux you also need the [GitHub CLI](https://cli.github.com) (`gh auth login`).

```sh
npx lookback-app
```

It opens in your browser and asks for a repo. You can also name it directly:

| Your app | Command |
| --- | --- |
| Plain HTML, or deployed to Vercel or Netlify | `npx lookback-app you/your-app` |
| Has a build step (React, Vite, Next.js) | `npx lookback-app you/your-app --build` |
| Needs a backend or a login | `npx lookback-app you/your-app --record https://your-app.com` |

Lookback is read-only. Add `--restore` to undo commits and edit your app from it.

> [!WARNING]
> `--build` runs the project's code on your computer. Only use it with repos you trust.

Jekyll, Hugo, Rails, Django and WordPress sites aren't supported.

## Features

![Two versions of a page side by side. Each change has the same number in both screenshots and in the list.](docs/compare.webp)

- [See what you changed](docs/guide.md#uncommitted-changes) before you commit it, or let your coding agent check it
- [Compare what several agents are doing](docs/guide.md#several-folders), each in its own folder, before you pick one
- [Compare any two versions](docs/guide.md#before-and-after) side by side, and share them as an image or GIF
- [Follow a button or a text](docs/guide.md#follow-one-element) through all versions
- [Go back](docs/guide.md#going-back) to an earlier version, or undo a single commit
- [Undo only part of a commit](docs/guide.md#undo-part-of-a-commit): get a button back and keep the new colors
- [Find broken links, unreadable text and dead buttons](docs/guide.md#check-up), and the commit that caused them
- [Preview every open branch](docs/guide.md#branches-and-pull-requests) before you merge it
- [Post before and after screenshots](docs/automation.md#screenshots-on-pull-requests) on pull requests
- [Block pull requests](docs/guide.md#required-elements) that remove something you need
- [Edit text and images](docs/guide.md#edit-text-and-images) by clicking on them

The [guide](docs/guide.md) covers the rest: phone screens, dark mode, other languages, leaked keys, link previews and more.

## How it works

- Buttons, headings and text are matched between versions. A renamed button isn't reported as one removed and one added.
- The rest is compared by an [image diff written in Rust](docs/how-it-works.md#image-comparison), compiled to WebAssembly.
- Screenshots are repeatable: the clock is fixed and random numbers are seeded.
- There's no server and no AI. Everything runs on your computer and uses the [GitHub API](docs/how-it-works.md#github-api-usage).

Read [what leaves your computer](docs/how-it-works.md#what-leaves-your-computer) and the [known limits](docs/how-it-works.md#limits).

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), or write to support@meruw.dev. Security problems go through [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The image diff follows the rules of [pixelmatch](https://github.com/mapbox/pixelmatch) ([license](engine/LICENSE-pixelmatch)).

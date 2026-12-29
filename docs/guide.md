# Guide

<!-- contents -->

- [Getting started](#getting-started)
- **Before a commit:** [Uncommitted changes](#uncommitted-changes) · [Several folders](#several-folders)
- **History:** [Timeline](#timeline) · [Before and after](#before-and-after) · [Share before and after](#share-before-and-after) · [Follow one element](#follow-one-element) · [Search and saved versions](#search-and-saved-versions) · [Since your last visit](#since-your-last-visit)
- **Checks:** [Check-up](#check-up) · [Buttons that do nothing](#buttons-that-do-nothing) · [Page weight](#page-weight) · [Live site](#live-site) · [Site map](#site-map) · [Colors and fonts](#colors-and-fonts) · [Link previews](#link-previews) · [Leaked keys](#leaked-keys)
- **Changes:** [Going back](#going-back) · [Undo part of a commit](#undo-part-of-a-commit) · [Branches and pull requests](#branches-and-pull-requests) · [Required elements](#required-elements) · [Edit text and images](#edit-text-and-images) · [Find when something broke](#find-when-something-broke) · [Change requests](#change-requests) · [Release notes](#release-notes)
- **Setup:** [Pages behind clicks and forms](#pages-behind-clicks-and-forms) · [Dark mode and other languages](#dark-mode-and-other-languages) · [Apps with a backend or a login](#apps-with-a-backend-or-a-login)

<!-- /contents -->

## Getting started

You need [Node.js](https://nodejs.org) 22.18+, [Git](https://git-scm.com), and Chrome or Edge. On macOS and Linux you also need the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`. On Windows it’s optional: without it, Lookback opens your browser to sign in to GitHub.

Then run:

```sh
npx lookback-app
```

Pick one of your repos, or paste the address of any other one.

![The start page, with a search field and the repos that were opened before](start.webp)

The most important settings:

- **Build the app:** needed for React, Vite, Next.js and other apps with a build step. It runs the project's code, so only use it with repos you trust.
- **Allow changes:** lets Lookback write to the repo. Without it, everything is read-only.
- **Phone screenshots:** adds screenshots at phone size.
- **Watch for new commits:** adds them while Lookback is open.

You can also skip this page and use [command-line options](options.md):

```sh
npx lookback-app you/your-app --build --restore
```

## Uncommitted changes

![Two screenshots of a page side by side. The one on the left has a “Book” button with a red frame, and the one on the right doesn’t](uncommitted.webp)

**Uncommitted** compares the folder on your computer with the latest version on GitHub, so you see what changed before you commit it. It updates when you or your coding agent save a file.

Start Lookback from that folder, or enter its path on the page:

```sh
cd my-app
npx lookback-app .
```

**Copy prompt** copies the list of changes for your coding agent. The agent can also run the check by itself:

```sh
npx lookback-app . --check
```

This prints the changes and exits. The exit code is 1 if something was removed, broke or doesn't open.

Lookback only reads the folder. It skips files in `.gitignore` and `.env` files. If the app needs a build, add `--build` and click **Check now** when you want a new screenshot.

### Several folders

![Four screenshots of the same page: the version on GitHub and the ones in three folders, each with a list of its changes](folders.webp)

If your coding agents work in several [worktrees](https://git-scm.com/docs/git-worktree) of the same repo, **Uncommitted** shows all of them next to the version on GitHub. Click one to compare it in full.

Lookback finds them by itself. Folders without changes aren't shown, and if there are more than six, you see the ones that changed last. With `--build`, click **Take screenshot** on the ones you want to see.

## Timeline

![One version of an app, with the older ones behind it, a list of what changed next to it, and a chart of all commits below](words.webp)

The version you're looking at is in front, and the ones before it stand behind. Click one of them to go there, or use the arrow keys.

The chart at the bottom has every commit. Bars go up for what was added or changed and down for what was removed. The small marks are commits without visible changes. Drag along the chart to move through time.

## Before and after

![Two versions of a page side by side. Each change has the same number in both screenshots and in the list](compare.webp)

Click **Before and after** to compare a version with the previous one. Each change has the same number in both screenshots and in the list.

- Red means removed, green means added, blue means changed.
- Click a change to highlight it. Both pages scroll to it.
- **Slider** puts one screenshot on top of the other.

Use the two menus to compare any other versions. The list then also shows which commit made each change.

### Share before and after

![A dialog with a preview of an image. It shows two versions of a page side by side](share.webp)

**Share before and after** makes an image of both versions, or a short GIF that goes from one to the other. You choose the title, and whether the changes are marked. The image is made on your computer.

## Follow one element

Click a button, a heading or an image in a screenshot to see when it was added, changed and removed.

## Search and saved versions

![A search for “cake” that found three versions, with the text marked in the screenshot](find.webp)

The search field finds text that was on any page in any version, and commit titles.

**Save** gives a version a name. The names are in the menu next to the search field. They're stored in the GitHub repo, so your team sees them too.

## Since your last visit

![A page that lists what changed in the last three versions, with a before and after screenshot](catch-up.webp)

**Since last visit** shows what changed since you last opened the project, what broke and what got fixed. You can also get this [by email every week](automation.md#weekly-email).

## Check-up

![A list of problems, each with a screenshot, a date and the commit where it started](check-up.webp)

The check-up lists problems on your pages, with the commit that caused each one:

- images and files that don't load, or are too large for phones
- links to pages or sections that don't exist
- text with too little contrast, and buttons that are cut off
- pages wider than a phone screen, and buttons too small to tap
- JavaScript errors, and buttons without a label for screen readers

It reports contrast below 2.5:1 (1.8:1 for large text). [WCAG](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) asks for more, so this doesn't replace an accessibility audit.

### Buttons that do nothing

![A list of four problems, including a “Get directions” button that does nothing](nothing.webp)

Lookback looks for buttons without a click handler and clicks them to see if anything happens. It does this in its own copy of the app, never on your live site. If it isn't sure, it doesn't report the button.

### Page weight

![A line chart of the page size per version. A red point says +1.4 MB](weight.webp)

This chart shows the download size of the first page in each version. Commits that added a lot have a red point, with the file responsible.

## Live site

![The live site is two versions behind because the last deployment failed](online.webp)

**Live site** compares your live site with the latest commit. If the last deployment failed, it shows the error, and **Try again** runs it once more.

The address comes from the repo's About box or GitHub Pages. If neither is set, Lookback asks for it.

## Site map

![Screenshots of all pages of an app, connected by lines. One of them doesn't exist](map.webp)

**Site map** follows every link from your home page, up to 40 pages. Pages that don't exist have a dashed frame. Click a page and choose **Add to timeline** to follow it.

## Colors and fonts

![Pairs of colors, font sizes and buttons that are almost the same](style.webp)

**Style** lists the colors, font sizes and buttons in use, and points out near-duplicates, such as two greens or text at 18 and 19 px.

## Link previews

![The same app in a browser tab, on Google, in a chat and on a phone's home screen](shared.webp)

**Link previews** shows how your app looks in a browser tab, on Google, in a chat and on a home screen. It reports default titles like “Vite App”, missing descriptions, and preview images that chat apps can't load.

You can fix the title and description there. For Next.js and similar frameworks, only the title.

## Leaked keys

![A page that found an OpenAI key, with the steps to fix it](safety.webp)

**Security** searches your live site, all branches and the git history for secret keys, and tells you what to do about each one. It also lists open [Dependabot alerts](https://docs.github.com/en/code-security/dependabot/dependabot-alerts/about-dependabot-alerts).

It knows the keys of about 15 services, including OpenAI, Anthropic, Stripe, AWS and Supabase. It won't catch everything. Keys never leave your computer and are never shown in full.

## Going back

**Go back to this version** adds a commit with the files from that version. **Undo only this change** removes one commit and keeps the later ones. You see a screenshot before you confirm.

Lookback never force-pushes, and you can undo both. Only files go back, not your database.

### Undo part of a commit

![A dialog with a list of three changes. Only the first one is checked](part.webp)

If a commit did several things, uncheck the ones you want to keep. Each line says what comes back and what stays. Lookback finds the lines behind the others, for example a button with its style and its code, and shows you the result.

It tries different lines and opens the app each time. That takes a few seconds for plain HTML, and up to about four minutes for apps with a build step. If two changes are in the same line of code, they're undone together and Lookback tells you.

## Branches and pull requests

![The current app next to three branches, each with a list of changes](try-outs.webp)

**Branches** shows your current app with each open branch merged in. **Open** runs the branch in your browser, and **Merge this branch** merges it.

If a branch has conflicts, Lookback lists the files. Pull requests from forks aren't opened, because that would run someone else's code. This needs Git 2.38 or newer.

## Required elements

![Two required elements. The link “Prices” is missing since December 14](must-stay.webp)

Click an element and choose **Mark as required** to be warned when it disappears. You can also require that it's visible without scrolling, or that its text doesn't change.

With the [GitHub Action](automation.md#screenshots-on-pull-requests), pull requests that remove it fail a check called **Lookback: required elements**. Add it to a branch rule under **Settings → Rules** to block merging.

## Edit text and images

![A dialog that asks to change a heading, with a screenshot of the page before and after](by-hand.webp)

Click a text or an image in the latest version and choose **Edit text** or **Replace image**. You see the result before it's committed.

This doesn't work for text that comes from a server or is put together in code. You can [request the change](#change-requests) instead.

## Find when something broke

![An old version of an app, with buttons to answer if it works or not](broke.webp)

For bugs you can't see in a screenshot, choose **Find when it broke** in the check-up. Lookback opens older versions of your app and asks if they work. 100 commits take about seven answers. It's [`git bisect`](https://git-scm.com/docs/git-bisect) with your app instead of a terminal.

## Change requests

![A screenshot with a selected button, and a field to describe the change](wish.webp)

Click **Request**, select an element and describe what you want. **Save on GitHub** creates an issue with the screenshot. **Copy prompt** copies the same text for your coding agent.

## Release notes

![Three changes since version 1.3.0, each with a screenshot and a sentence](whats-new.webp)

**Release notes** lists the visible changes since your last release. Pick the ones you want to mention and save them as a draft release on GitHub.

## Pages behind clicks and forms

![A screenshot of a screen, with the four steps that lead to it](steps.webp)

For screens without their own URL, choose **Add a screen** in the ⋯ menu. A window with your app opens. Go to the screen you want and choose **Follow this screen**. Lookback writes down your clicks and repeats them in every version. If a commit breaks the way there, you see which step is missing.

You can also write the path yourself:

```sh
npx lookback-app you/your-app --page "/ > Start the demo > Settings"
npx lookback-app you/your-app --page "/ > Your name: Ana > Size: Large > Next"
```

Each step is the text of a button or link. `Open #2` is the second one called “Open”. `Field: value` fills in a field or picks an option, and `Enter` presses the key.

Forms are never sent, so a form only works if the app handles it in the browser or if you [recorded the response](#apps-with-a-backend-or-a-login). Don't put passwords in the path, because it's shown as the page's name. **Add a screen** leaves them out.

## Dark mode and other languages

![The history of an app in dark mode. The page notes that a line of text is hard to read there](dark.webp)

`--dark` adds screenshots in dark mode, and `--also es` adds them in Spanish. The check-up then also finds unreadable text in dark mode and text that wasn't translated.

This works if the app follows the device settings. If it has its own switch, [add the click to the path](#pages-behind-clicks-and-forms).

## Apps with a backend or a login

Record your live app once, and every version gets the same data:

```sh
npx lookback-app you/your-app --record https://your-app.com
```

Log in if you have to, open the page you want to follow, wait until it's loaded and close the window.

The recording stays on your computer. Passwords, tokens and cookies are removed, but the page content isn't, so use test data if you plan to share it. `--forget` deletes the recording.

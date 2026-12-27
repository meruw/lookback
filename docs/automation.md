# Running by itself

Lookback is also a GitHub Action. It can say on every pull request how the app would look with it, write a letter once a week, keep a picture for the README up to date, and publish the history as a web page.

- [Pictures on every pull request](#pictures-on-every-pull-request) · [A letter every week](#a-letter-every-week) · [A picture for your README](#a-picture-for-your-readme) · [Sharing a history](#sharing-a-history) · [A history that updates itself](#a-history-that-updates-itself)

## Pictures on every pull request

![A comment on a pull request. Two pictures show the same part of a page, today and with the pull request, with red rings around a button that is gone and a link that is new. Below, a list says what changes, and a warning says that the new link leads to a page that does not exist.](pull-request.webp)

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

## A letter every week

GitHub can tell you once a week [what is different](guide.md#catching-up), by mail. Save this file as `.github/workflows/week.yml`:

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

## A picture for your README

<p align="center"><img src="readme.webp" width="760" alt="The app in the frame of a window, with a phone in front of it that shows the same page."></p>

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

The branch holds nothing but the newest picture, so your repository does not grow. When the app looks the same, nothing is written. If you have a branch called `lookback` that Lookback did not make, it is left alone. **Picture for the README**, at the bottom of the history, does the same once and gives you the line to copy. If you [recorded data](guide.md#apps-with-a-server-or-a-sign-in) of your app, the picture shows it.

## Sharing a history

```sh
npx github:meruw/lookback you/your-app --share my-history
```

This saves a folder with a web page, the pictures and what changed between any two versions. Put it on GitHub Pages or any other website, or open `index.html` on your computer. Visitors need nothing else. [This is what they see](https://meruw.dev/lookback/).

Whoever opens the page sees the pictures and the titles of their commits, also when the repository is private. The words on the pages are in it too, so that people can search for them. Names of people, code, what you wrote in a form, and versions that did not build are left out. When you recorded data of your app, the pictures show it. Lookback only saves the folder. Publishing it is up to you.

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
- **A letter every week.** With `week: true` and the permissions `issues: write` and `contents: write`, it also writes [what changed](guide.md#catching-up), at most once in a week.
- **More settings:** `phone` (on by default), `dark`, `languages`, `pages`, `app`, `language`, `settings`, `answers` and `max`. They are explained in [`action.yml`](../action.yml). A file for `answers` becomes part of your repository, so record it with made-up data.

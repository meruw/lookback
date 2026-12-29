# GitHub Action

Each workflow below does one job. With **Allow changes** on, you can turn on the first three under **GitHub Action** in Lookback. Or copy the ones you need.

<!-- contents -->

- [Screenshots on pull requests](#screenshots-on-pull-requests) · [Weekly email](#weekly-email) · [Screenshot for your README](#screenshot-for-your-readme) · [Share a history](#share-a-history) · [Publish the history automatically](#publish-the-history-automatically)

<!-- /contents -->

## Screenshots on pull requests

![A pull request comment with a before and an after screenshot and a list of changes](pull-request.webp)

Save this as `.github/workflows/looks.yml`:

```yaml
name: Looks
on: pull_request
permissions:
  contents: write       # stores the screenshots, outside your branches
  pull-requests: write  # posts the comment
  statuses: write       # adds the check for required elements
jobs:
  looks:
    runs-on: ubuntu-latest
    steps:
      - uses: meruw/lookback@v1
        with:
          build: true  # only if your app has a build step
```

Each pull request gets one comment with before and after screenshots, on desktop and phone, and a list of new problems. It's updated when you push again. If nothing visible changed, there's no comment.

- In a private repo, the screenshots show on GitHub but not in its notification emails.
- For pull requests from forks, the list goes into the summary of the workflow run, without screenshots.
- Don't use `pull_request_target`. It gives code from a fork write access to your repo, so Lookback refuses to run with it.
- With `build: true`, the pull request's code runs in the same job as a token that can write to your repo. Lookback disables install scripts and doesn't pass the token to the build, but malicious code could still look for it.

To do this once, without a workflow, run `npx github:meruw/lookback you/your-app --pull 12`.

## Weekly email

Save this as `.github/workflows/week.yml` to get a [summary of what changed](guide.md#since-your-last-visit) every Monday:

```yaml
name: Week
on:
  schedule:
    - cron: '0 7 * * 1'  # Mondays at 7:00 UTC
permissions:
  contents: write  # stores the screenshots, outside your branches
  issues: write    # writes the summary
jobs:
  week:
    runs-on: ubuntu-latest
    steps:
      - uses: meruw/lookback@v1
        with:
          week: true
          publish: false
          build: true  # only if your app has a build step
```

The first summary is an issue and the next ones are comments on it, so GitHub emails them to everyone who watches the repo. In a private repo, the emails have no screenshots. Weeks without visible changes are skipped. Close the issue to stop.

## Screenshot for your README

<p align="center"><img src="readme.webp" width="760" alt="A browser window and a phone, both showing the same app"></p>

This workflow stores a screenshot of the latest version on a branch called `lookback`. Save it as `.github/workflows/picture.yml`:

```yaml
name: Picture
on:
  push:
    branches: [main]
permissions:
  contents: write  # updates the lookback branch
jobs:
  picture:
    runs-on: ubuntu-latest
    steps:
      - uses: meruw/lookback@v1
        with:
          picture: true
          publish: false
          max: 1       # only the latest version is needed
          build: true  # only if your app has a build step
```

Then add this line to your README, with your own names:

```markdown
![Screenshot](https://github.com/you/your-app/blob/lookback/app.webp?raw=true)
```

The branch only holds the latest screenshot, so your repo doesn't grow. To create the image once, use **README screenshot** in the ⋯ menu.

## Share a history

```sh
npx github:meruw/lookback you/your-app --share my-history
```

This saves the history as a web page, like [the demo](https://lookback.meruw.dev/demo/). Upload the folder to any host, or open `index.html` on your computer.

The page contains the screenshots, their text and the commit titles, even if the repo is private. Recorded data is visible in the screenshots. Code, author names, text typed into forms and build errors aren't included.

## Publish the history automatically

This workflow publishes that page on GitHub Pages and updates it when you push. Save it as `.github/workflows/history.yml`:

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
        uses: meruw/lookback@v1
        with:
          build: true  # only if your app has a build step
```

Then go to **Settings → Pages** in your repo and choose **GitHub Actions** as the source. This [example repo](https://github.com/meruw/lookback-example) uses it for [its history](https://meruw.dev/lookback-example/).

- If the repo already has a website on GitHub Pages, Lookback stops instead of replacing it. Use `publish: false` to only create the folder.
- GitHub Pages for private repos needs a paid plan, and the page is public either way.
- `alerts: true` with `issues: write` opens an issue when a button, a form field or a page disappears, and closes it when it's back.
- `picture: true` with `contents: write` also updates the [README screenshot](#screenshot-for-your-readme).
- `week: true` with `issues: write` and `contents: write` also writes the [weekly summary](#weekly-email).

All other settings are in [`action.yml`](../action.yml). An `answers` file is stored in your repo, so record it with test data.

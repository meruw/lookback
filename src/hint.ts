// When a project has nothing to show, there is a reason, and often a way. This finds both in its files.
import type { Project } from './github.ts';
import type { Repo } from './repo.ts';

/** `option` is what to add to the command, and `page` or `branch` what to follow instead. */
export type Hint = { text: string; option: string | null; page?: string; branch?: string };

/** GitHub itself makes these pages out of templates. As they are, people would see the template. */
export const isTemplate = (html: string): boolean => /^\uFEFF?---\s*\r?\n/.test(html);

/** Places where people put a page that shows what a project does, the best ones first. */
const LIKELY = /^(docs?|demos?|public|site|www|web|examples?|dist|build|src|app)\//i;

export async function hint({ commits, branch, published, folder }: Project, repo: Repo): Promise<Hint | null> {
  const last = commits.at(-1);
  if (!last) return null;
  if (published && published !== branch)
    return {
      text: `The website of this project comes from another branch, ${published}.`,
      option: `--branch ${published}`,
      branch: published
    };
  const files = [...(await repo.files(last.sha)).keys()].filter(p => !/(^|\/)(node_modules|vendor|tests?)\//.test(p)),
    has = (pattern: RegExp) => files.some(p => pattern.test(p)),
    made = (by: string) => ({
      text: `This website has to be made with ${by} first, and Lookback cannot do that yet.`,
      option: null
    });
  if (has(/^(docs\/)?_config\.ya?ml$/)) return made('Jekyll');
  if (has(/(^|\/)(hugo|config)\.(toml|ya?ml)$/) && has(/(^|\/)(archetypes|layouts|content)\//)) return made('Hugo');
  const pages = files
    .filter(p => /\.html?$/i.test(p) && p !== `${folder ? `${folder}/` : ''}index.html`)
    .map(p => ({
      p,
      rank: p.split('/').length * 2 - (/(^|\/)index\.html$/.test(p) ? 1 : 0) - (LIKELY.test(p) ? 1 : 0)
    }))
    .sort((a, b) => a.rank - b.rank || a.p.localeCompare(b.p));
  for (const { p } of pages.slice(0, 5)) {
    if (folder && !p.startsWith(`${folder}/`)) continue;
    if (isTemplate(await repo.text(last.sha, p))) return made('Jekyll');
    const page = folder ? p.slice(folder.length + 1) : p;
    return {
      text: `There is no index.html at the top of this project, but there is ${p}.`,
      option: `--page ${/\s/.test(page) ? `"${page}"` : page}`,
      page
    };
  }
  return { text: 'This project has no web page. Lookback shows websites and web apps.', option: null };
}

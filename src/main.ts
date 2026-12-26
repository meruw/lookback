import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Builder } from './build.ts';
import { Camera } from './capture.ts';
import { GitHubHub, isRepo, readProject } from './github.ts';
import { Repo } from './repo.ts';
import { Restorer } from './restore.ts';
import { serve } from './server.ts';
import { checkFolder, share } from './share.ts';
import { Source } from './source.ts';
import { Album } from './timeline.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    page: { type: 'string', default: '/' }, max: { type: 'string', default: '100' }, port: { type: 'string', default: '4173' }, once: { type: 'boolean', default: false },
    build: { type: 'boolean', default: false }, app: { type: 'string' }, env: { type: 'string' }, restore: { type: 'boolean', default: false }, jobs: { type: 'string' }, lang: { type: 'string' }, share: { type: 'string' }, address: { type: 'string' }
  }
});
const name = positionals[0] ?? '', max = Number(values.max), port = Number(values.port), jobs = Number(values.jobs ?? (values.build ? Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))) : 4));
if (!isRepo(name) || !Number.isInteger(max) || max < 1 || max > 1000 || !Number.isInteger(port) || !Number.isInteger(jobs) || jobs < 1 || jobs > 16 || (values.lang && !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(values.lang)) || (values.address && !/^https?:\/\/[^\s"<>]+$/.test(values.address))) {
  console.error('Usage: node src/main.ts <owner>/<repo> [--build] [--restore] [--app apps/web] [--env .env.local] [--page about/] [--lang en-US] [--max 100] [--jobs 4] [--port 4173] [--share folder] [--address https://example.com/history]');
  process.exit(1);
}

const folder = values.share && resolve(values.share);
if (folder) await checkFolder(folder).catch((e: Error) => { console.error(e.message); process.exit(1); });

const started = performance.now(), cache = join(process.env.LOOKBACK_CACHE ?? join(tmpdir(), 'lookback'), name.replace('/', '__').toLowerCase());
const [project, repo, camera] = await Promise.all([readProject(name, max), Repo.open(`https://github.com/${name}.git`, join(cache, 'repo.git')), Camera.open(values.lang)]);
const builder = new Builder(repo, cache, values.env && resolve(values.env));
const source = new Source(project, repo, values.page, builder, values.build, values.app?.replace(/^[./\\]+|[/\\]+$/g, '').replaceAll('\\', '/'));
const album = new Album(join(cache, 'shots'), `${values.page} ${values.app ?? ''}${builder.tag && ` ${builder.tag}`}${values.lang ? ` in ${values.lang}` : ''}`);
if (values.restore && !project.writable) console.log('You cannot add to this repository, so going back is off.');
const restorer = values.restore && project.writable ? new Restorer(project, repo, new GitHubHub(name, project.branch)) : null;
const host = await serve(project, source, album, port, restorer);
console.log(`Lookback is open at http://localhost:${host.port}`);

const t = await album.fill(project, source, camera, jobs).finally(() => builder.tidy());
console.log(`${project.commits.length} commits became ${t.versions.length} versions you can see, in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
const alone = t.versions.filter(v => v.alone).length;
if (alone) console.log(`  ${alone} of them asked for data from a server that is not running here, so they may look emptier than they were.`);
for (const f of t.failed.slice(0, 12)) console.log(`  No picture for ${f.sha.slice(0, 7)}: ${f.why}`);
if (t.failed.length > 12) console.log(`  And ${t.failed.length - 12} more without a picture.`);
if (values.once) {
  for (const v of t.versions) {
    console.log(`\n${v.date.slice(0, 10)}  ${v.sha.slice(0, 7)}  ${v.title}  (${(v.differs * 100).toFixed(1)}% of the picture)`);
    for (const c of v.changes) console.log(`   ${c.type.padEnd(8)}${c.text}`);
    if (v.unseen.length) console.log(`   + ${v.unseen.length} ${v.unseen.length === 1 ? 'commit' : 'commits'} nobody would notice`);
  }
}
if (folder && t.versions.length) {
  const shared = await share(project, album, camera, folder, values.address);
  console.log(`\nThe history is in ${folder}. Put that folder on any website to share it.`);
  console.log(`Whoever opens it sees ${shared} pictures of ${name} and the titles of their commits${project.hidden ? ', although the repository is private' : ''}.`);
}
await camera.close();
if (values.once || folder) host.close();

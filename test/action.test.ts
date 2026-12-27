// What the action decides before it touches anything. The rest of it runs on GitHub, see test.yml.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command, obstacle, pullOf } from '../action/start.ts';

const at = { html_url: 'https://you.github.io/app/', build_type: 'workflow' };

test('a history is never published over a website', () => {
  assert.equal(obstacle('you/app', at, null), null);
  assert.equal(obstacle('you/app', at, '<title>The history of app</title><script src="history.js"></script>'), null);
  assert.match(
    obstacle('you/app', at, '<h1>My shop</h1>')!,
    /already has a website at https:\/\/you\.github\.io\/app\//
  );
  assert.match(obstacle('you/app', { ...at, build_type: 'legacy' }, null)!, /already has a website/);
  assert.match(obstacle('you/app', null, null)!, /settings\/pages/);
});
test('inputs become a command', () => {
  const env = {
    LOOKBACK_REPOSITORY: 'you/app',
    LOOKBACK_BUILD: 'true',
    LOOKBACK_PHONE: 'false',
    LOOKBACK_PAGES: 'about/\n\n  prices/ ',
    LOOKBACK_APP: '',
    LOOKBACK_LANGUAGE: 'en-US',
    LOOKBACK_MAX: '50'
  };
  assert.deepEqual(command(env, { folder: '/out', address: at.html_url }, null), [
    'you/app',
    '--share',
    '/out',
    '--address',
    at.html_url,
    '--build',
    '--page',
    'about/',
    '--page',
    'prices/',
    '--lang',
    'en-US',
    '--max',
    '50'
  ]);
  assert.deepEqual(
    command(
      { LOOKBACK_REPOSITORY: 'you/app', LOOKBACK_PHONE: 'true' },
      { folder: '/out', address: null },
      '/tmp/x.env'
    ),
    ['you/app', '--share', '/out', '--phone', '--env', '/tmp/x.env']
  );
});
test('on a pull request it says how that one looks, and publishes nothing', () => {
  const env = {
    LOOKBACK_REPOSITORY: 'you/app',
    LOOKBACK_PHONE: 'true',
    LOOKBACK_ALERTS: 'true',
    LOOKBACK_MAX: '50',
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_EVENT_PATH: 'event.json'
  };
  assert.equal(
    pullOf(env, () => '{"number":12}'),
    12
  );
  assert.equal(
    pullOf({ ...env, GITHUB_EVENT_NAME: 'push' }, () => '{}'),
    null
  );
  assert.throws(
    () => pullOf({ ...env, GITHUB_REPOSITORY: 'you/other' }, () => '{"number":12}'),
    /leave out "repository"/
  );
  assert.throws(
    () => pullOf({ ...env, GITHUB_EVENT_NAME: 'pull_request_target' }),
    /anybody could change your project/
  );
  assert.deepEqual(command(env, { pull: 12 }, null), ['you/app', '--pull', '12', '--phone']);
});

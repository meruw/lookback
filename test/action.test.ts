// What the action decides before it touches anything. The rest of it runs on GitHub, see test.yml.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command, obstacle } from '../action/start.ts';

const at = { html_url: 'https://you.github.io/app/', build_type: 'workflow' };

test('a history is never published over a website', () => {
  assert.equal(obstacle('you/app', at, null), null);
  assert.equal(obstacle('you/app', at, '<title>The history of app</title><script src="history.js"></script>'), null);
  assert.match(obstacle('you/app', at, '<h1>My shop</h1>')!, /already has a website at https:\/\/you\.github\.io\/app\//);
  assert.match(obstacle('you/app', { ...at, build_type: 'legacy' }, null)!, /already has a website/);
  assert.match(obstacle('you/app', null, null)!, /settings\/pages/);
});
test('inputs become a command', () => {
  const env = { LOOKBACK_REPOSITORY: 'you/app', LOOKBACK_BUILD: 'true', LOOKBACK_PHONE: 'false', LOOKBACK_PAGES: 'about/\n\n  prices/ ', LOOKBACK_APP: '', LOOKBACK_LANGUAGE: 'en-US', LOOKBACK_MAX: '50' };
  assert.deepEqual(command(env, '/out', at.html_url, null), ['you/app', '--share', '/out', '--address', at.html_url, '--build', '--page', 'about/', '--page', 'prices/', '--lang', 'en-US', '--max', '50']);
  assert.deepEqual(command({ LOOKBACK_REPOSITORY: 'you/app', LOOKBACK_PHONE: 'true' }, '/out', null, '/tmp/x.env'), ['you/app', '--share', '/out', '--phone', '--env', '/tmp/x.env']);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyMailbox } from '../dist/gmail-oauth-flow.js';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'gmcli-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, '.gmcli');
  mkdirSync(dir);
  const write = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value));
  write('aliases.json', { one: 'a@example.org', two: 'b@example.org' });
  write('accounts.json', [{email: 'a@example.org'}, {email: 'b@example.org'}]);
  const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../dist/cli.js', import.meta.url)), ...args], {
    env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8', timeout: 10000,
  });
  return {cli, write};
}

test('default is pinned to an address; explicit alias does not switch it', t => {
  const {cli, write} = fixture(t);
  assert.equal(cli('url', 'demo').status, 1);
  assert.equal(cli('use', 'one').stdout.trim(), 'a@example.org');
  assert.match(cli('two', 'url', 'demo').stdout, /authuser=b%40example.org/);
  write('aliases.json', {one: 'b@example.org'});
  assert.match(cli('url', 'demo').stdout, /authuser=a%40example.org/);
  assert.equal(cli('use', 'typo').status, 1);
  assert.equal(JSON.parse(cli('current', '--json').stdout), 'a@example.org');
  assert.equal(cli('use', 'one').stdout.trim(), 'b@example.org');
});

test('missing accounts are reported once without attempting a network call', t => {
  const {cli, write} = fixture(t);
  write('accounts.json', []);
  const result = cli('accounts', 'status', 'one', 'a@example.org', 'two', '--json');
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout), [
    {alias:'one', email:'a@example.org', status:'missing'},
    {alias:'two', email:'b@example.org', status:'missing'},
  ]);
});

test('mismatched Google identity is rejected before token storage', async () => {
  const auth = {request: async () => ({data: {emailAddress: 'A@example.org'}})};
  await verifyMailbox(auth, 'a@example.org');
  await assert.rejects(verifyMailbox(auth, 'b@example.org'), /different mailbox/);
});

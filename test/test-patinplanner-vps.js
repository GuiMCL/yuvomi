import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const bash = process.platform === 'win32'
  ? join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
  : 'bash';
const unavailable = process.platform === 'win32' && !existsSync(bash);
const run = (...args) => spawnSync(bash, args, { cwd: root, encoding: 'utf8', timeout: 10_000 });

test('VPS installer and launcher have valid Bash syntax', { skip: unavailable }, () => {
  for (const file of ['install-patinplanner.sh', 'deploy/vps/install.sh']) {
    const result = run('-n', file);
    assert.equal(result.status, 0, result.stderr);
  }
});

test('the VPS launcher explains the domain and port without installing anything', { skip: unavailable }, () => {
  const result = run('install-patinplanner.sh', '--help');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /patinplanner\.duckdns\.org/);
  assert.match(result.stdout, /8189/);
});

test('invalid deployment arguments fail before installing packages or changing the host', { skip: unavailable }, () => {
  for (const args of [
    ['--domain', 'https://patinplanner.duckdns.org'],
    ['--domain', 'example.org; touch /tmp/invalid-installer-command'],
    ['--app-port', '65536'],
    ['--app-port', '8189', '--https-port', '8189'],
    ['--https-port', '80'],
    ['--install-dir', '/'],
    ['--install-dir', '/opt/../etc'],
    ['--app-port'],
    ['--invalid-option'],
  ]) {
    const result = run('install-patinplanner.sh', ...args);
    assert.equal(result.status, 1, `${args.join(' ')}: ${result.stderr}`);
    assert.match(result.stderr, /ERRO:/);
    assert.doesNotMatch(result.stdout, /Instalando|Construindo/);
  }
});

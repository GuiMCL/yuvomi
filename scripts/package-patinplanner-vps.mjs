import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const outputDir = resolve(root, 'artifacts');
const tempRoot = realpathSync(tmpdir());
const staging = mkdtempSync(join(tempRoot, 'patinplanner-vps-'));
const sourceEntries = [
  'Dockerfile', '.dockerignore', '.npmrc', 'package.json', 'package-lock.json',
  'vite.config.ts', 'entrypoint.sh', 'setup.js', 'LICENSE', 'CHANGELOG.md',
  'install-patinplanner.sh', 'compose.patinplanner.yaml', 'public', 'server',
  'scripts/build', 'scripts/build-third-party-notices.mjs', 'scripts/check-runtime-deps.mjs',
  'deploy/vps',
];
const textExtensions = new Set(['.js', '.mjs', '.ts', '.json', '.sql', '.sh', '.md', '.yaml', '.yml', '.html', '.css', '.svg', '.template']);
const hashes = [];
const sourceRoot = join(staging, 'patinplanner');

function copySource(rel) {
  const source = join(root, rel);
  const destination = join(sourceRoot, rel);
  const stat = lstatSync(source);
  if (stat.isSymbolicLink()) throw new Error(`Symlinks are not included in deployment packages: ${rel}`);
  if (stat.isDirectory()) {
    mkdirSync(destination, { recursive: true });
    for (const name of readdirSync(source).sort()) {
      if (name === '.env' || name.startsWith('.env.') || name === '.secrets' || /\.db(?:$|[.-])/.test(name)) {
        throw new Error(`Private data inside the source allowlist: ${join(rel, name)}`);
      }
      copySource(join(rel, name));
    }
    return;
  }
  if (!stat.isFile()) throw new Error(`Unsupported source entry: ${rel}`);
  mkdirSync(dirname(destination), { recursive: true });
  if (textExtensions.has(extname(source)) || sourceEntries.includes(rel)) {
    writeFileSync(destination, readFileSync(source, 'utf8').replaceAll('\r\n', '\n'));
  } else {
    copyFileSync(source, destination);
  }
  if (extname(source) === '.sh') chmodSync(destination, 0o755);
  hashes.push(`${createHash('sha256').update(readFileSync(destination)).digest('hex')}  ${rel.split(sep).join('/')}`);
}

try {
  for (const entry of sourceEntries) {
    if (!existsSync(join(root, entry))) throw new Error(`Required deployment source is missing: ${entry}`);
    copySource(entry);
  }
  copyFileSync(join(sourceRoot, 'deploy/vps/README.pt-BR.md'), join(sourceRoot, 'LEIA-ME.md'));
  hashes.push(`${createHash('sha256').update(readFileSync(join(sourceRoot, 'LEIA-ME.md'))).digest('hex')}  LEIA-ME.md`);
  writeFileSync(join(sourceRoot, 'SHA256SUMS'), hashes.sort().join('\n') + '\n');
  mkdirSync(outputDir, { recursive: true });
  const archive = join(outputDir, 'patinplanner-vps.tar.gz');
  const result = spawnSync('tar', ['-czf', archive, '-C', staging, 'patinplanner'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`tar failed with exit code ${result.status}`);
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  writeFileSync(`${archive}.sha256`, `${digest}  ${basename(archive)}\n`);
  console.log(`Created ${archive}\nSHA-256: ${digest}\nSource files: ${hashes.length}`);
} finally {
  // Verify the absolute target before recursively removing our own temporary directory.
  const absolute = resolve(staging);
  const withinTemp = relative(tempRoot, absolute);
  if (!withinTemp || isAbsolute(withinTemp) || withinTemp.startsWith(`..${sep}`) || !basename(absolute).startsWith('patinplanner-vps-')) {
    throw new Error(`Refusing to remove unexpected staging path: ${absolute}`);
  }
  rmSync(absolute, { recursive: true, force: true });
}

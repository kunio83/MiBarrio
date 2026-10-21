// Local release while the GitHub Actions artifact quota blocks the automatic workflow.
// Builds the signed APK + signed OTA bundle (same native fingerprint as CI), the Pages site,
// and pushes everything to the gh-pages branch. Usage: node scripts/publish-local.mjs --run N [--no-push] [--skip-check]
import { readFileSync, writeFileSync, copyFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync, lstatSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join, resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';

const args = process.argv.slice(2), flag = name => args.includes(name), option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const repo = 'kunio83/MiBarrio', origin = 'https://mibarrio-api-production.up.railway.app', pagesBase = 'https://kunio83.github.io/MiBarrio/';
const run = Number(option('--run')), attempt = 90;
if (!Number.isInteger(run) || run < 1) throw Error('Indicar --run N (número de corrida del workflow de Pages; ver gh run list)');
const versionCode = 100000 + run * 100 + attempt, versionName = `0.2.${run}-r${attempt}`;
if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) throw Error('Hay cambios sin commitear: la versión OTA se identifica por el commit publicado');
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const credentials = JSON.parse(readFileSync('data/android-signing/credentials.json', 'utf8'));
const sdk = join(process.env.LOCALAPPDATA, 'Android/Sdk'), java = 'C:/Program Files/Android/Android Studio/jbr';
if (!existsSync(join(sdk, 'platforms/android-36/android.jar')) || !existsSync(join(java, 'bin/java.exe'))) throw Error('Falta SDK 36 o Java 21 de Android Studio');
for (const url of [pagesBase + 'downloads/android.json', origin + '/api/releases/android']) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (!response.ok) throw Error('No se pudo comprobar la versión publicada: ' + url);
  const current = await response.json(); if (current.available && current.versionCode >= versionCode) throw Error(`Usar un --run mayor: ya existe ${current.versionName}`);
}
const env = { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, ANDROID_KEYSTORE_PATH: resolve('data/android-signing/mibarrio-release.jks'), ANDROID_KEYSTORE_PASSWORD: credentials.storePassword, ANDROID_KEY_PASSWORD: credentials.keyPassword, ANDROID_KEY_ALIAS: credentials.alias || 'mibarrio', APK_VERSION_CODE: String(versionCode), APK_VERSION_NAME: versionName, VITE_NATIVE_API_URL: origin, VITE_NATIVE_PUSH_CONFIGURED: 'true', GITHUB_SHA: commit, GITHUB_RUN_NUMBER: String(run), GITHUB_RUN_ATTEMPT: String(attempt) };
for (const name of ['PAGES_BASE_PATH', 'PAGES_OUT_DIR', 'VITE_PAGES_MODE', 'OTA_SIGNING_KEY']) delete env[name];
copyFileSync('data/firebase/google-services.json', 'android/app/google-services.json');
const google = JSON.parse(readFileSync('android/app/google-services.json', 'utf8'));
if (!google.client?.some(c => c.client_info?.android_client_info?.package_name === 'app.mibarrio.mobile')) throw Error('Firebase incorrecto');
const release = '.artifacts/local-release', site = join(release, 'site');
mkdirSync(release, { recursive: true });
writeFileSync(join(release, 'build-info.json'), JSON.stringify({ versionCode, versionName, commit, run, attempt, origin }, null, 2));
// cmd /s strips the outer quotes, so quoted program paths survive; verbatim keeps node from re-quoting.
// Programs in the current directory are always spelled with .\ because cmd may skip the cwd lookup.
function sh(command, extra = {}, cwd = process.cwd()) {
  console.log('> ' + command);
  const result = spawnSync(process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', '"' + command + '"'], { cwd, env: { ...env, ...extra }, stdio: 'inherit', windowsVerbatimArguments: true });
  if (result.status !== 0) throw Error(`Falló: ${command} (código ${result.status})`);
}
console.log(`Compilando ${versionName} / ${versionCode} desde ${commit}`);
if (!flag('--skip-check')) sh('pnpm check');
sh('pnpm android:sync');
sh('.\\gradlew.bat assembleRelease --no-daemon --console=plain', {}, resolve('android'));
const metadata = JSON.parse(readFileSync('android/app/build/outputs/apk/release/output-metadata.json', 'utf8'));
if (!metadata.elements?.some(e => e.versionCode === versionCode && e.versionName === versionName)) throw Error('Gradle no generó la APK ' + versionName);
sh('node scripts/package-android.mjs');
sh('node scripts/package-ota.mjs', { OTA_SIGNING_KEY: readFileSync('data/ota/private.pem', 'utf8') }); // the key only reaches this step
const apkTool = join(sdk, 'build-tools/36.0.0/apksigner.bat');
if (existsSync(apkTool)) sh(`"${apkTool}" verify --print-certs android/app/build/outputs/apk/release/app-release.apk`);
// Presentation site for Pages (public routes), plus the downloads produced above.
rmSync(site, { recursive: true, force: true });
sh('pnpm build', { PAGES_BASE_PATH: '/MiBarrio/', PAGES_OUT_DIR: site, VITE_PAGES_MODE: 'true', VITE_APP_URL: origin });
sh('node --import tsx scripts/pages-build.mts', { PAGES_OUT_DIR: site });
mkdirSync(join(site, 'downloads'), { recursive: true });
const downloads = ['mibarrio.apk', 'android.json', 'ota.json', 'native.json', 'ota-' + commit + '.zip'];
for (const name of downloads) cpSync(join('.artifacts/android-release', name), join(site, 'downloads', name));
writeFileSync(join(site, 'publication.json'), JSON.stringify({ commit, version: versionName, versionCode, publishedFrom: 'local' }, null, 2));
const android = JSON.parse(readFileSync(join(site, 'downloads/android.json'), 'utf8')), ota = JSON.parse(JSON.parse(readFileSync(join(site, 'downloads/ota.json'), 'utf8')).payload);
if (android.commit !== commit || android.versionCode !== versionCode || ota.version !== 'ota-' + commit || ota.native !== android.nativeFingerprint) throw Error('Metadatos de publicación inconsistentes');
if (createHash('sha256').update(readFileSync(join(site, 'downloads/mibarrio.apk'))).digest('hex') !== android.sha256) throw Error('Integridad APK incorrecta');
(function validate(dir) { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name), name = relative(site, p).replaceAll('\\', '/'); if (lstatSync(p).isSymbolicLink() || /(?:private\.pem|service-account|google-services\.json|credentials|admin-access|\.env(?:\.|$)|\.(?:jks|keystore)$)/i.test(name)) throw Error('Archivo no publicable: ' + name); if (e.isDirectory()) validate(p); } })(site);
console.log(`Publicación preparada: ${versionName}, huella ${android.nativeFingerprint.slice(0, 8)}…, OTA secuencia ${ota.sequence}`);
if (flag('--no-push')) process.exit(0);
// Publish on top of the existing gh-pages history so Pages rebuilds from the branch.
const work = join(tmpdir(), 'mibarrio-gh-pages');
rmSync(work, { recursive: true, force: true });
const git = (a, cwd = work) => execFileSync('git', a, { cwd, encoding: 'utf8', timeout: 300000, stdio: ['ignore', 'pipe', 'inherit'] });
git(['clone', '--branch', 'gh-pages', '--single-branch', '--depth', '1', `https://github.com/${repo}.git`, work], process.cwd());
for (const e of readdirSync(work)) if (e !== '.git') rmSync(join(work, e), { recursive: true, force: true });
cpSync(site, work, { recursive: true });
writeFileSync(join(work, '.gitattributes'), '* -text\n');
git(['config', 'user.name', 'MiBarrio publish']); git(['config', 'user.email', 'kunio83@users.noreply.github.com']); git(['config', 'core.autocrlf', 'false']);
git(['add', '--all']); git(['add', '--force', ...downloads.map(n => 'downloads/' + n)]);
git(['commit', '-m', `Publish MiBarrio ${versionName} (interfaz) from local build of ${commit.slice(0, 7)}`]);
let pushed = false;
for (let i = 0; i < 3 && !pushed; i++) { try { git(['push', 'origin', 'gh-pages']); pushed = true; } catch (error) { console.log('Reintentando push…'); if (i === 2) throw error; } }
const branchCommit = git(['rev-parse', 'HEAD']).trim();
writeFileSync(join(release, 'publication-commit.json'), JSON.stringify({ branchCommit, sourceCommit: commit, version: versionName }, null, 2));
// Pages normally deploys from the workflow (blocked by the quota). Point it at the branch just long
// enough to build this publication, then restore the workflow source so CI keeps working later.
const api = (method, path, body) => JSON.parse(execFileSync('gh', ['api', '--method', method, `repos/${repo}/${path}`, ...(body ? ['--input', '-'] : [])], { input: body ? JSON.stringify(body) : undefined, encoding: 'utf8', timeout: 45000 }) || '{}');
const before = api('GET', 'pages');
api('PUT', 'pages', { build_type: 'legacy', source: { branch: 'gh-pages', path: '/' } });
api('POST', 'pages/builds');
let status = 'queued';
for (let i = 0; i < 36 && !['built', 'errored'].includes(status); i++) { await new Promise(r => setTimeout(r, 5000)); status = api('GET', 'pages/builds/latest').status; console.log('Pages: ' + status); }
api('PUT', 'pages', { build_type: before.build_type, source: before.source });
if (status !== 'built') throw Error('Pages no terminó de publicar: ' + status);
const live = await (await fetch(pagesBase + 'publication.json?t=' + Date.now(), { cache: 'no-store' })).json();
if (live.commit !== commit) throw Error('Pages sirve otra publicación: ' + live.commit);
console.log(JSON.stringify({ branchCommit, version: versionName, site: pagesBase, pages: status }));

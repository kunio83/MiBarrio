import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if ((!sdk || !existsSync(sdk)) && !existsSync('android/local.properties')) {
  console.error('Falta Android SDK. Instalá Android Studio y configurá ANDROID_HOME; ver android/README.md.');
  process.exit(1);
}
const command = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const result = spawnSync(command, ['assembleDebug'], { cwd: 'android', stdio: 'inherit', shell: process.platform === 'win32' });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);

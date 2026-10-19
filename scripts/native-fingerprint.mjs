import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
export function nativeFingerprint() {
  const hash=createHash('sha256');
  const add=(name,value)=>hash.update(name.replaceAll('\\','/')+'\0').update(/\.(?:xml|java|kt|gradle|properties|ts|json)$/.test(name)?value.toString().replaceAll('\r\n','\n'):value).update('\0');
  function walk(dir){for(const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
    const path=join(dir,entry.name); if(path.replaceAll('\\','/').includes('/assets')||path.replaceAll('\\','/').endsWith('/res/xml/config.xml'))continue; if(entry.isDirectory())walk(path);else add(relative('.',path),readFileSync(path));
  }}
  walk('android/app/src/main');
  for(const file of ['android/app/build.gradle','android/build.gradle','android/variables.gradle','android/gradle/wrapper/gradle-wrapper.properties','capacitor.config.ts','config/ota-public-key.json']){
    add(file,readFileSync(file));
  }
  const pkg=JSON.parse(readFileSync('package.json','utf8'));
  const lock=readFileSync('pnpm-lock.yaml','utf8');
  // Conservatively require a new shell when the dependency lock changes.
  add('native-lock',lock.replaceAll('\r\n','\n'));
  add('plugins',JSON.stringify(Object.entries(pkg.dependencies).filter(([name])=>name.startsWith('@capacitor/')||name.startsWith('@capgo/')).sort()));
  add('api-origin',process.env.VITE_NATIVE_API_URL||'');
  return hash.digest('hex');
}

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {nativeFingerprint} from '../scripts/native-fingerprint.mjs';
test('OTA: native compatibility ignores web assets and changes with native permissions/configuration',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mibarrio-ota-')),before=process.cwd(),origin=process.env.VITE_NATIVE_API_URL;
 const put=(file:string,text:string)=>{mkdirSync(dirname(join(dir,file)),{recursive:true});writeFileSync(join(dir,file),text);};
 try{
 for(const name of ['android/app/build.gradle','android/build.gradle','android/variables.gradle','android/gradle/wrapper/gradle-wrapper.properties','capacitor.config.ts','config/ota-public-key.json'])put(name,'config');
 put('android/app/src/main/AndroidManifest.xml','permission-one');
 put('package.json',JSON.stringify({dependencies:{'@capacitor/core':'8'}}));put('pnpm-lock.yaml','locked');
 process.chdir(dir);process.env.VITE_NATIVE_API_URL='https://example.com';
 const first=nativeFingerprint();
 put('src/App.tsx','new web screen');put('android/app/src/main/assets/public/index.html','generated-web');
 put('android/app/src/main/res/xml/config.xml','generated capacitor config');
 assert.equal(nativeFingerprint(),first);
 put('android/app/src/main/AndroidManifest.xml','permission-two');assert.notEqual(nativeFingerprint(),first);
 put('android/app/src/main/AndroidManifest.xml','permission-one');assert.equal(nativeFingerprint(),first);
 put('pnpm-lock.yaml','updated dependencies');assert.notEqual(nativeFingerprint(),first);
 put('pnpm-lock.yaml','locked');process.env.VITE_NATIVE_API_URL='https://other.example.com';assert.notEqual(nativeFingerprint(),first);
 }finally{process.chdir(before);if(origin===undefined)delete process.env.VITE_NATIVE_API_URL;else process.env.VITE_NATIVE_API_URL=origin;rmSync(dir,{recursive:true,force:true});}
});

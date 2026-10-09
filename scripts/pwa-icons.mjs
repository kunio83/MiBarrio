import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync } from 'node:fs';
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'chrome' : 'chromium', headless: true });
try {
  const page = await browser.newPage();
  mkdirSync('public/icons', { recursive: true });
  const svg = readFileSync('public/icon.svg', 'utf8');
  for (const size of [180, 192, 512]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:#122e2a}svg{width:100vw;height:100vh}</style>${svg}`);
    await page.screenshot({ path: `public/icons/icon-${size}.png` });
  }
  await page.setViewportSize({ width: 512, height: 512 });
  await page.setContent(`<style>html,body{margin:0;background:#122e2a}svg{position:absolute;width:70vw;height:70vh;left:15vw;top:15vh}</style>${svg}`);
  await page.screenshot({ path: 'public/icons/maskable-512.png' });
} finally { await browser.close(); }

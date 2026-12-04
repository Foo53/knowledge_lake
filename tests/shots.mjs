// スクリーンショット撮影（ローカル確認用）。実データが写るので保存先は gitignore 済みの tmp-shots/。
//   node tests/shots.mjs <出力フォルダ名> [route ...]
//   例: node tests/shots.mjs after-1 "#/galaxy" "#/library"
// 端末幅は 1440×900 / 1280×800 / 768×1024 / 390×844。--vp=1440x900 で絞り込める。
import { chromium } from 'playwright-core';
import { promises as fs } from 'fs';
import path from 'path';

const BASE = process.env.KL_URL || 'http://localhost:5173/';
const args = process.argv.slice(2);
const vpArg = args.find((a) => a.startsWith('--vp='));
const waitArg = args.find((a) => a.startsWith('--wait='));
const rest = args.filter((a) => !a.startsWith('--'));
const outName = rest[0] || 'shots';
const routes = rest.slice(1).length ? rest.slice(1) : ['#/'];
const VIEWPORTS = [
  [1440, 900],
  [1280, 800],
  [768, 1024],
  [390, 844],
].filter(([w, h]) => !vpArg || vpArg.slice(5).split(',').includes(`${w}x${h}`));

const out = path.resolve('tmp-shots', outName);
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const [w, h] of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  // KL_PREFS='{"preset":"lowPower",...}' で表示設定を指定して撮れる
  await ctx.addInitScript((prefs) => {
    if (!localStorage.getItem('kl.settings')) localStorage.setItem('kl.settings', JSON.stringify({ source: 'local' }));
    if (prefs) localStorage.setItem('kl.prefs', prefs);
  }, process.env.KL_PREFS || '');
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && logs.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  for (const r of routes) {
    await page.goto(BASE + r, { waitUntil: 'load' });
    await page.waitForTimeout(waitArg ? Number(waitArg.slice(7)) : 2500);
    if (process.env.KL_SEARCH) {
      await page.keyboard.press('Control+k');
      await page.keyboard.type(process.env.KL_SEARCH);
      await page.waitForTimeout(300);
    }
    const file = path.join(out, `${r.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'root'}-${w}x${h}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  }
  if (logs.length) console.log(`[${w}x${h}] console:\n  ` + logs.join('\n  '));
  await ctx.close();
}
await browser.close();

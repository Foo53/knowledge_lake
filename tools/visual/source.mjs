// 図解を作るための材料を表示する（本文の節・ハッシュ・リンク先の一言説明）。
//   node tools/visual/source.mjs <id> [<id> ...]
//   node tools/visual/source.mjs --tier1            … 手作業で図解する候補の ID 一覧（図解済みは ✓、古いものは !）
//   node tools/visual/source.mjs --stale [--ids]    … 作り直しが要る図解（本文が変わった・項目が消えた）
import { promises as fs } from 'fs';
import path from 'path';
import { parseArgs, loadModel, sourceHash, tier1, fragmentMeta } from './lib.mjs';

const opts = parseArgs(process.argv.slice(2));
const { idx, model } = await loadModel(opts);
if (opts.stale) {
  // visual/ にある図解のうち、本文が変わったもの（!）と、項目が消えたもの（?）。--ids で ID だけを出す
  const files = (await fs.readdir(opts.visualDir).catch(() => [])).filter((f) => /\.html$/.test(f));
  let n = 0;
  for (const f of files) {
    const id = f.replace(/\.html$/, '');
    const e = idx.byId.get(id);
    const sec = model.sections.get(id);
    const meta = fragmentMeta(await fs.readFile(path.join(opts.visualDir, f), 'utf8'));
    if (e && meta && meta.src === sourceHash(sec && sec.markdown)) continue;
    n++;
    console.log(opts.ids ? id : `${e ? '!' : '?'} ${id}\t${e ? e.title : '（データに無い ID）'}`);
  }
  if (!opts.ids) console.log(`図解 ${files.length} 件のうち、作り直しが要るもの ${n} 件`);
} else if (opts.tier1) {
  for (const id of tier1(idx)) {
    const e = idx.byId.get(id);
    const sec = model.sections.get(id);
    let mark = ' ';
    try {
      const meta = fragmentMeta(await fs.readFile(path.join(opts.visualDir, id + '.html'), 'utf8'));
      mark = meta && meta.src === sourceHash(sec && sec.markdown) ? '✓' : '!';
    } catch (e2) { /* 未作成 */ }
    console.log(`${mark} ${id}\t${e.genre}\t${sec ? sec.markdown.length : 0}字\t${e.title}`);
  }
} else {
  for (const id of opts.rest) {
    const e = idx.byId.get(id);
    if (!e) { console.log(`===== ${id}：データに無い ID`); continue; }
    const sec = model.sections.get(id);
    console.log(`===== ${id}`);
    console.log(JSON.stringify({ title: e.title, oneLine: e.oneLine, genre: e.genre, type: e.type, maturity: e.maturity, verified: e.verified, updated: e.updated, scores: e.scores, tags: e.tags, file: e.file, 'data-src': sourceHash(sec && sec.markdown) }, null, 1));
    console.log('----- 本文の節（これが図解の元。情報を落とさない）');
    console.log(sec ? sec.markdown : '(本文の節が見つからない)');
    const links = model.explicit.filter((x) => x.source === id);
    if (links.length) {
      console.log('----- 本文からリンクしている項目（data-sel に使う ID と、その一言説明）');
      links.forEach((x) => { const t = idx.byId.get(x.target); console.log(`- ${x.kind}\t${x.target}\t${t.title}\t${t.oneLine}`); });
    }
  }
}

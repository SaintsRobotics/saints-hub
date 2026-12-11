// Adds the Parts Inventory page to the Saints Hub.
//
// Run it from the root of the saints-hub repository (the folder that holds src/, scripts/ and firebase/):
//     node path/to/apply-inventory.mjs            makes the changes
//     node path/to/apply-inventory.mjs --check    only checks that every change can be made, touches nothing
//
// It is all-or-nothing: if any one of the edits cannot be matched exactly, it stops before changing anything.
// Running it twice is safe; edits that are already in place are skipped.
// It never talks to GitHub or Firebase. It only edits files in the folder you run it in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = process.cwd();
const checkOnly = process.argv.includes('--check');
const rd = p => fs.readFileSync(path.join(repo, p), 'utf8');
/* The package files can sit in folders (src/js/..., firebase/...) or all together in one flat folder next to this script. */
const fromPkg = p => { const a = path.join(here, p); return fs.readFileSync(fs.existsSync(a) ? a : path.join(here, path.basename(p)), 'utf8'); };

if (!fs.existsSync(path.join(repo, 'src/js')) || !fs.existsSync(path.join(repo, 'scripts/build.mjs'))) {
  console.error('This does not look like the saints-hub folder (no src/js or scripts/build.mjs). Run this from the repository root.');
  process.exit(1);
}

/* One edit = replace `find` (which must occur exactly once) with `put`. If `put` is already in the file, it is skipped. */
const edits = [
  { file: 'src/js/00-setup.js', why: 'lets the page run database transactions',
    find: 'deleteField,writeBatch}', put: 'deleteField,writeBatch,runTransaction}' },
  { file: 'src/js/10-core-and-tasks.js', why: 'adds the Parts Inventory tab for everyone',
    find: "if(canOrders(m))t.push('Orders');", put: "if(canOrders(m))t.push('Orders');t.push('Parts Inventory');" },
  { file: 'src/js/10-core-and-tasks.js', why: 'adds "Parts taken right now" to the engineering director view',
    find: "${tdetail('dir'+dpage)}", put: "${tdetail('dir'+dpage)}${dpage=='Engineering'?partsInv.widget():''}" },
  { file: 'src/js/11-security.js', why: 'connects the tab to its page',
    find: "const V={'Directors view':vDir,", put: "const V={'Parts Inventory':partsInv.view,'Directors view':vDir," },
  { file: 'scripts/build.mjs', why: 'includes the inventory styles in the build',
    find: "'/*@STYLES*/': rd('src/styles.css')", put: "'/*@STYLES*/': rd('src/styles.css') + '\\n' + rd('src/styles-inventory.css')" },
  { file: 'firebase/firestore.rules', why: 'adds the rules for the inventory collections (publish them by hand in the Firebase console)',
    find: '    // ---------- wiki ----------\n', put: null /* filled in below: the block + the same line */,
    doneMarker: '// ---------- parts inventory ----------' },
];
const block = fromPkg('firebase/inventory-rules-block.txt');
edits[edits.length - 1].put = block.replace(/\n*$/, '\n\n') + edits[edits.length - 1].find;

const newFiles = [
  { to: 'src/js/29-parts-inventory.js', from: 'src/js/29-parts-inventory.js' },
  { to: 'src/styles-inventory.css', from: 'src/styles-inventory.css' },
];

/* ---- plan everything in memory first ---- */
const text = {}, problems = [], report = [];
for (const e of edits) {
  if (!(e.file in text)) {
    try { text[e.file] = rd(e.file); } catch (err) { problems.push(e.file + ': cannot read the file (' + err.code + ')'); text[e.file] = null; }
  }
  const t = text[e.file];
  if (t == null) continue;
  const marker = e.doneMarker || e.put;
  if (t.includes(marker)) { report.push('already done : ' + e.file + ' (' + e.why + ')'); continue; }
  const n = t.split(e.find).length - 1;
  if (n !== 1) { problems.push(e.file + ': expected to find this exactly once but found it ' + n + ' times:\n    ' + e.find.trim()); continue; }
  text[e.file] = t.replace(e.find, () => e.put);
  report.push('will change  : ' + e.file + ' (' + e.why + ')');
}
for (const f of newFiles) {
  try { fromPkg(f.from); } catch (err) { problems.push(f.from + ': missing from the package folder next to this script'); }
  report.push((fs.existsSync(path.join(repo, f.to)) ? 'will replace : ' : 'will add     : ') + f.to);
}
/* The inventory page copies every change into the hub's History through the hub's own ev() and syncOut(). Make sure both still exist. */
const otherJs = fs.readdirSync(path.join(repo, 'src/js')).filter(f => f.endsWith('.js') && f !== '29-parts-inventory.js').map(f => rd('src/js/' + f)).join('\n');
for (const fn of ['ev', 'syncOut']) {
  if (!new RegExp('function\\s+' + fn + '\\s*\\(').test(otherJs)) problems.push('src/js: the hub no longer has a function ' + fn + '(), which the inventory page uses to write the hub History.');
}
console.log(report.join('\n'));
if (problems.length) {
  console.error('\nNothing was changed, because:\n  - ' + problems.join('\n  - '));
  console.error('\nThe hub files probably changed since this package was made. Send the message above to Claude and it will update the package.');
  process.exit(2);
}
if (checkOnly) { console.log('\nCheck passed. Run again without --check to apply.'); process.exit(0); }

/* ---- write ---- */
for (const f of newFiles) {
  const body = fromPkg(f.from);
  fs.mkdirSync(path.dirname(path.join(repo, f.to)), { recursive: true });
  fs.writeFileSync(path.join(repo, f.to), body.endsWith('\n') ? body : body + '\n');
}
for (const [file, t] of Object.entries(text)) if (t != null) fs.writeFileSync(path.join(repo, file), t);

/* ---- check the joined script still parses (catches a doubled name or a typo before it reaches the site) ---- */
const jsDir = path.join(repo, 'src/js');
const joined = fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).sort().map(f => fs.readFileSync(path.join(jsDir, f), 'utf8')).join('');
const tmp = path.join(os.tmpdir(), 'saints-hub-check-' + process.pid + '.mjs');
fs.writeFileSync(tmp, joined);
const r = spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8' });
fs.rmSync(tmp, { force: true });
if (r.status !== 0) {
  console.error('\nThe files were changed, but the joined script does not parse:\n' + r.stderr);
  console.error('Do not publish this. Undo with `git checkout -- .` and `git clean -fd src`, then send the message above to Claude.');
  process.exit(3);
}
console.log('\nDone. The joined script parses cleanly.');
console.log('Next: node scripts/build.mjs, open dist through a local server and try the Parts Inventory tab.');
console.log('Then publish the rules: firebase/firestore.rules -> Firebase console -> Firestore -> Rules -> Publish (before the new site goes live).');

// End-to-end smoke test against a running `npm run dev` server (iPad-sized browser).
// Usage: node tests/smoke.mjs [baseURL] [screenshotDir]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:8787';
const SHOTS = process.argv[3] || 'test-results';
mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: false });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(BASE);
await page.waitForSelector('.library');
await page.screenshot({ path: `${SHOTS}/01-empty-library.png` });
check('library loads', true);

// --- make a folder + sub-folder
async function prompt(text) {
  await page.waitForSelector('.sheet .text-input');
  await page.fill('.sheet .text-input', text);
  await page.click('.sheet .btn.primary');
  await page.waitForTimeout(250);
}
await page.click('text=New folder');
await prompt('Business ideas');
await page.click('.row:has-text("Business ideas") .row-more');
await page.click('.action:has-text("New sub-folder")');
await prompt('Etsy');
check('folder + sub-folder', await page.locator('.row:has-text("Etsy")').count() === 1);

// --- new note with the lined template
async function newNoteWith(templateName) {
  await page.click('text=New note');
  await page.waitForSelector('.tpl-grid');
  await page.click(`.tpl-tile[aria-label="${templateName}"]`);
  await page.waitForSelector('.editor .page canvas.ink');
  await page.waitForTimeout(300);
}
await newNoteWith('Lined · Stone');
check('editor opens', await page.locator('.editor').count() === 1);

async function pageBox(i = 0) { return page.locator('.page').nth(i).boundingBox(); }
async function draw(points, { hold = 0 } = {}) {
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 2 });
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.up();
  await page.waitForTimeout(120);
}
const strokeCount = () => page.evaluate(async () => {
  const req = indexedDB.open('braindump');
  const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
  const pages = await new Promise((r) => { const q = db.transaction('pages').objectStore('pages').getAll(); q.onsuccess = () => r(q.result); });
  return pages.reduce((n, p) => n + (p.strokes || []).length, 0);
});

const b = await pageBox();
// write a "word" (a wiggle)
const word = [];
for (let i = 0; i <= 40; i++) word.push([b.x + 120 + i * 5, b.y + 240 + Math.sin(i / 2) * 12]);
await draw(word);
const word2 = word.map(([x, y]) => [x + 260, y]);
await draw(word2);
await page.waitForTimeout(900);
check('pen writes strokes', (await strokeCount()) === 2, `count=${await strokeCount()}`);

// scratch out the second word
const scratch = [];
for (let k = 0; k < 6; k++) { scratch.push([b.x + 375, b.y + 230 + (k % 2) * 8]); scratch.push([b.x + 590, b.y + 236 + (k % 2) * 8]); }
await draw(scratch);
await page.waitForTimeout(900);
check('scratch-out erases', (await strokeCount()) === 1, `count=${await strokeCount()}`);

// undo brings it back, redo removes again
await page.click('[aria-label="Undo"]');
await page.waitForTimeout(900);
check('undo restores', (await strokeCount()) === 2);
await page.click('[aria-label="Redo"]');
await page.waitForTimeout(900);
check('redo re-applies', (await strokeCount()) === 1);

// letters that double back on themselves must not count as a scratch-out, even when they touch other ink
{
  const before = await strokeCount();
  const at = (pts, x, y, s) => pts.map(([px, py]) => [x + px * s, y + py * s]);
  const letters = {
    a: [[.75, .15], [.4, 0], [.05, .45], [.3, 1], [.75, .6], [.8, .05], [.78, .6], [.85, 1], [1, .9]],
    g: [[.75, .15], [.35, 0], [0, .45], [.35, .95], [.78, .5], [.8, 0], [.7, 1.6], [.3, 1.9], [.1, 1.5], [1.1, .8]],
    y: [[0, 0], [.1, .8], [.45, .9], [.8, 0], [.7, 1.5], [.3, 1.9], [.1, 1.5], [1.1, .8]],
    m: [[0, 0], [0, 1], [.05, .2], [.3, 0], [.45, .3], [.45, 1], [.5, .2], [.75, 0], [.9, .3], [.9, 1]],
  };
  let n = 0;
  for (const s of [18, 30]) {
    let x = b.x + 120;
    const y = b.y + 330 + (s - 18) * 5;
    for (const k of 'magymgyamg') { await draw(at(letters[k], x, y, s)); x += s * 0.8; n++; }
  }
  await page.waitForTimeout(900);
  const added = (await strokeCount()) - before;
  check('letters a, g, y, m never erase', added === n, `kept=${added}/${n}`);
  for (let i = 0; i < n; i++) await page.click('[aria-label="Undo"]');
  await page.waitForTimeout(900);
  check('undo clears the test letters', (await strokeCount()) === before);
}

// draw a wobbly circle and hold → snaps to a circle
const circle = [];
for (let i = 0; i <= 60; i++) { const t = (i / 60) * Math.PI * 2; circle.push([b.x + 250 + Math.cos(t) * (80 + Math.sin(t * 5) * 4), b.y + 520 + Math.sin(t) * (78 + Math.cos(t * 3) * 4)]); }
await draw(circle, { hold: 800 });
// wobbly rectangle
const rect = [];
const R = [[b.x + 420, b.y + 450], [b.x + 640, b.y + 455], [b.x + 636, b.y + 600], [b.x + 418, b.y + 596], [b.x + 421, b.y + 452]];
for (let s = 0; s < 4; s++) for (let i = 0; i < 12; i++) { const t = i / 12; rect.push([R[s][0] + (R[s + 1][0] - R[s][0]) * t + Math.random() * 3, R[s][1] + (R[s + 1][1] - R[s][1]) * t + Math.random() * 3]); }
rect.push(R[4]);
await draw(rect, { hold: 800 });
// star (pentagram in one stroke)
const star = [];
for (let k = 0; k <= 5; k++) { const a = -Math.PI / 2 + (k * 4 * Math.PI) / 5; star.push([b.x + 250 + Math.cos(a) * 90, b.y + 800 + Math.sin(a) * 90]); }
const starPts = [];
for (let s = 0; s < 5; s++) for (let i = 0; i < 10; i++) { const t = i / 10; starPts.push([star[s][0] + (star[s + 1][0] - star[s][0]) * t, star[s][1] + (star[s + 1][1] - star[s][1]) * t]); }
starPts.push(star[5]);
await draw(starPts, { hold: 800 });
// a straight-ish line
const ln = [];
for (let i = 0; i <= 30; i++) ln.push([b.x + 420 + i * 8, b.y + 800 + Math.sin(i) * 2]);
await draw(ln, { hold: 800 });
await page.waitForTimeout(900);
const shapes = await page.evaluate(async () => {
  const req = indexedDB.open('braindump');
  const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
  const pages = await new Promise((r) => { const q = db.transaction('pages').objectStore('pages').getAll(); q.onsuccess = () => r(q.result); });
  return pages.flatMap((p) => p.strokes).filter((s) => s.shape).map((s) => s.pts.length / 3);
});
check('shapes snap (circle, rectangle, star, line)', shapes.length === 4, `snapped=${JSON.stringify(shapes)}`);
await page.screenshot({ path: `${SHOTS}/02-editor-ink.png` });

// eraser tool
await page.click('[aria-label="Eraser"]');
await draw([[b.x + 420, b.y + 800], [b.x + 520, b.y + 802]]);
await page.waitForTimeout(900);
check('eraser removes a stroke', (await strokeCount()) === 4, `count=${await strokeCount()}`);
await page.click('[aria-label="Pen"]');

// brightness + dark paper
await page.click('[aria-label="Page brightness"]');
await page.locator('.popover input[type=range]').fill('60');
await page.locator('.popover input[type=checkbox]').check();
await page.screenshot({ path: `${SHOTS}/03-dark-paper.png` });
await page.mouse.click(5, 1170);
const dark = await page.evaluate(() => getComputedStyle(document.querySelector('.page')).filter);
check('dark paper + dim applied', dark.includes('invert') && dark.includes('0.6'), dark);
await page.click('[aria-label="Page brightness"]');
await page.locator('.popover input[type=checkbox]').uncheck();
await page.locator('.popover input[type=range]').fill('100');
await page.mouse.click(5, 1170);

// add page, rename note
await page.click('[aria-label="Add page"]');
await page.click('.add-pop .btn.primary');
await page.waitForTimeout(500);
check('add page', await page.locator('.page').count() === 2);
await page.fill('.title-input', 'Grocery list');
await page.press('.title-input', 'Enter');
await page.waitForTimeout(300);
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
check('note listed with new title', await page.locator('.row:has-text("Grocery list")').count() === 1);

// new pages can go BEFORE the current page (remembered per note)
await newNoteWith('Lined · Peach');
const pb = await pageBox();
await draw([[pb.x + 150, pb.y + 300], [pb.x + 400, pb.y + 320]]); // mark the original page
await page.waitForTimeout(900);
await page.click('[aria-label="Add page"]');
await page.click('.place-opt:has-text("Before")');
await page.click('.add-pop .btn.primary');
await page.waitForTimeout(900);
const order = await page.evaluate(async () => {
  const req = indexedDB.open('braindump');
  const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
  const get = (store, id) => new Promise((r) => { const q = db.transaction(store).objectStore(store).get(id); q.onsuccess = () => r(q.result); });
  const all = await new Promise((r) => { const q = db.transaction('items').objectStore('items').getAll(); q.onsuccess = () => r(q.result); });
  const note = all.filter((i) => i.type === 'note' && i.title !== 'Grocery list').sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const pages = await Promise.all(note.pageIds.map((id) => get('pages', id)));
  return { strokes: pages.map((p) => p.strokes.length), addBefore: note.addBefore };
});
check('"Before" puts the new page in front of the current one', JSON.stringify(order.strokes) === '[0,1]' && order.addBefore === true, JSON.stringify(order));
await page.click('[aria-label="Add page"]');
const remembered = await page.locator('.place-opt.on').textContent();
check('before/after choice is remembered for the note', /Before/.test(remembered), remembered);
await page.mouse.click(5, 1170);
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
await newNoteWith('Lemon Week');
await page.click('[aria-label="Add page"]');
const plannerDefault = await page.locator('.place-opt.on').textContent();
check('weekly planner defaults to adding pages before', /Before/.test(plannerDefault), plannerDefault);
await page.screenshot({ path: `${SHOTS}/11-add-page-menu.png` });
await page.mouse.click(5, 1170);
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');

// ---- select tool: lasso, move, resize, recolor, delete, undo; plus pen colours
await newNoteWith('Lined · Stone');
const readStrokes = () => page.evaluate(async () => {
  const req = indexedDB.open('braindump');
  const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
  const all = await new Promise((r) => { const q = db.transaction('items').objectStore('items').getAll(); q.onsuccess = () => r(q.result); });
  const note = all.filter((i) => i.type === 'note').sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const pg = await new Promise((r) => { const q = db.transaction('pages').objectStore('pages').get(note.pageIds[0]); q.onsuccess = () => r(q.result); });
  return pg.strokes.map((st) => {
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (let i = 0; i < st.pts.length; i += 3) { minX = Math.min(minX, st.pts[i]); maxX = Math.max(maxX, st.pts[i]); minY = Math.min(minY, st.pts[i + 1]); maxY = Math.max(maxY, st.pts[i + 1]); }
    return { c: st.c, s: st.s, minX, minY, maxX, maxY };
  });
});
const sb2 = await pageBox();
const k = 1640 / sb2.width; // page units per CSS pixel
// pen colour from the palette
await page.click('[aria-label="Ink color"]');
await page.click('.palette [aria-label="Aqua"]');
const wig = [];
for (let i = 0; i <= 30; i++) wig.push([sb2.x + 200 + i * 5, sb2.y + 300 + Math.sin(i / 2) * 10]);
await draw(wig);
await page.waitForTimeout(900);
let st = await readStrokes();
check('pen draws in a chosen colour', st.length === 1 && st[0].c === '#3ddbe1', JSON.stringify(st.map((x) => x.c)));
// lasso it
await page.click('[aria-label="Select"]');
await draw([[sb2.x + 170, sb2.y + 260], [sb2.x + 400, sb2.y + 255], [sb2.x + 410, sb2.y + 345], [sb2.x + 175, sb2.y + 350], [sb2.x + 170, sb2.y + 262]]);
await page.waitForTimeout(300);
check('lasso selects the writing', (await page.locator('.sel-box').count()) === 1);
await page.screenshot({ path: `${SHOTS}/12-selection.png` });
// move it 100px right, 80px down
const before = st[0];
const box = await page.locator('.sel-box').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 40, { steps: 4 });
await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 + 80, { steps: 4 });
await page.mouse.up();
await page.waitForTimeout(900);
st = await readStrokes();
const dx = (st[0].minX - before.minX) / k, dy = (st[0].minY - before.minY) / k;
check('drag moves the selection', Math.abs(dx - 100) < 4 && Math.abs(dy - 80) < 4, `moved ${dx.toFixed(1)}, ${dy.toFixed(1)} px`);
// resize from the bottom-right corner
const se = await page.locator('.sel-handle.se').boundingBox();
const w0 = st[0].maxX - st[0].minX;
await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
await page.mouse.down();
await page.mouse.move(se.x + se.width / 2 + 60, se.y + se.height / 2 + 20, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(900);
const st2 = await readStrokes();
const grow = (st2[0].maxX - st2[0].minX) / w0;
check('corner handle resizes (and thickens) the writing', grow > 1.2 && st2[0].s > st[0].s, `x${grow.toFixed(2)}, size ${st[0].s}→${st2[0].s}`);
// recolour from the selection bar
await page.click('.sel-bar [aria-label="Hot pink"]');
await page.waitForTimeout(900);
st = await readStrokes();
check('selection bar recolours', st[0].c === '#ff23aa', st[0].c);
// undo recolour → back to aqua
await page.click('[aria-label="Undo"]');
await page.waitForTimeout(900);
st = await readStrokes();
check('undo reverses the recolour', st[0].c === '#3ddbe1', st[0].c);
// tap-select the stroke, then delete it, then undo the delete
await page.mouse.click(sb2.x + (st[0].minX + st[0].maxX) / 2 / k, sb2.y + (st[0].minY + st[0].maxY) / 2 / k);
await page.waitForTimeout(300);
const tapSelected = (await page.locator('.sel-box').count()) === 1;
await page.click('.sel-bar [aria-label="Delete selection"]');
await page.waitForTimeout(900);
const afterDelete = (await readStrokes()).length;
await page.click('[aria-label="Undo"]');
await page.waitForTimeout(900);
check('tap selects, delete removes, undo brings back', tapSelected && afterDelete === 0 && (await readStrokes()).length === 1, `tap=${tapSelected} afterDelete=${afterDelete}`);

// ---- copy / cut / paste (same page, another page, another note)
const strokesPerPage = () => page.evaluate(async () => {
  const req = indexedDB.open('braindump');
  const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
  const all = await new Promise((r) => { const q = db.transaction('items').objectStore('items').getAll(); q.onsuccess = () => r(q.result); });
  const note = all.filter((i) => i.type === 'note').sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const out = [];
  for (const id of note.pageIds) out.push(await new Promise((r) => { const q = db.transaction('pages').objectStore('pages').get(id); q.onsuccess = () => r((q.result.strokes || []).length); }));
  return out;
});
const pasteDisabledAtStart = await page.locator('[aria-label="Paste"]').isDisabled();
st = await readStrokes();
await page.mouse.click(sb2.x + (st[0].minX + st[0].maxX) / 2 / k, sb2.y + (st[0].minY + st[0].maxY) / 2 / k);
await page.waitForTimeout(300);
await page.screenshot({ path: `${SHOTS}/12b-selection-copy-bar.png` });
await page.click('.sel-bar [aria-label="Copy"]');
await page.waitForTimeout(200);
const pasteEnabled = !(await page.locator('[aria-label="Paste"]').isDisabled());
check('Copy on the selection bar turns on Paste', pasteDisabledAtStart && pasteEnabled, `before=${pasteDisabledAtStart} after=${pasteEnabled}`);
await page.click('[aria-label="Paste"]');
await page.waitForTimeout(900);
const dup = await readStrokes();
check('paste on the same page makes an offset copy, selected', dup.length === 2 && (dup[1].minX !== dup[0].minX || dup[1].minY !== dup[0].minY) && (await page.locator('.sel-box').count()) === 1,
  JSON.stringify(dup.map((x) => [x.minX, x.minY])));
await page.click('[aria-label="Undo"]');
await page.waitForTimeout(900);
check('undo removes the pasted copy', (await readStrokes()).length === 1);
// paste onto a second page
await page.click('.add-page-end');
await page.waitForTimeout(900);
await page.click('[aria-label="Paste"]');
await page.waitForTimeout(900);
const perPage = await strokesPerPage();
check('paste onto another page of the note', perPage.length === 2 && perPage[0] === 1 && perPage[1] === 1, JSON.stringify(perPage));
// cut from page 2 and paste back on page 1
await page.click('.sel-bar [aria-label="Cut"]');
await page.waitForTimeout(900);
const afterCut = await strokesPerPage();
await page.locator('.page').first().scrollIntoViewIfNeeded();
await page.evaluate(() => document.querySelector('.pages').scrollTo({ top: 0 }));
await page.waitForTimeout(500);
await page.click('[aria-label="Paste"]');
await page.waitForTimeout(900);
const afterPasteBack = await strokesPerPage();
check('cut removes, paste puts it on the page you are on', afterCut[1] === 0 && afterPasteBack[0] === 2 && afterPasteBack[1] === 0, `${JSON.stringify(afterCut)} → ${JSON.stringify(afterPasteBack)}`);
// paste into a different note
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
await newNoteWith('Lined · Peach');
await page.click('[aria-label="Paste"]');
await page.waitForTimeout(900);
await page.screenshot({ path: `${SHOTS}/12c-pasted-into-other-note.png` });
check('paste into a different note', (await strokesPerPage())[0] === 1);

// ---- due dates + "Coming up"
const dayOffset = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
await page.click('.due-btn');
await page.click('.due-quick .btn:has-text("Tomorrow")');
await page.waitForTimeout(400);
const dueText = await page.locator('.due-btn').innerText();
check('due date set from the note shows in the top bar', /Tomorrow/.test(dueText), dueText);
const crowded = await page.evaluate(() => { const a = document.querySelector('.due-btn').getBoundingClientRect(); const b = document.querySelector('[aria-label="Pen"]').getBoundingClientRect(); return a.right > b.left && a.top < b.bottom && b.top < a.bottom; });
check('date button does not overlap the pen tools', !crowded);
await page.screenshot({ path: `${SHOTS}/13-due-date-in-note.png` });
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library .upcoming');
// give a second note an overdue date from the list's ⋯ menu
await page.click('.tree > .row:has-text("Grocery list") .row-more');
await page.click('.action:has-text("Add a due date")');
await page.waitForSelector('.sheet .text-input[type="date"]');
await page.fill('.sheet .text-input', dayOffset(-2));
await page.click('.sheet .btn.primary');
await page.waitForTimeout(400);
const groups = await page.locator('.upcoming-group').allInnerTexts();
const upTitles = await page.locator('.up-row .row-title').allInnerTexts();
check('Coming up lists dated notes, soonest first, grouped', groups.join('|').toLowerCase() === 'overdue|today'.replace('today', 'next 7 days') && upTitles[0] === 'Grocery list', `${groups.join('|')} / ${upTitles.join('|')}`);
await page.screenshot({ path: `${SHOTS}/14-coming-up.png` });
await page.click('.up-row:has-text("Grocery list") .up-done');
await page.waitForTimeout(400);
check('Done takes a note off Coming up', (await page.locator('.up-row').count()) === 1);
await page.locator('.up-row .row-main').first().click();
await page.waitForSelector('.editor');
await page.click('.due-btn');
await page.click('.popover .btn:has-text("Remove due date")');
await page.waitForTimeout(300);
await page.click('[aria-label="Pen"]');
await page.click('[aria-label="Ink color"]');
await page.click('.palette [aria-label="Black"]');
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
await page.waitForTimeout(300);
check('removing the last date hides Coming up', (await page.locator('.upcoming').count()) === 0);

// ---- starter notebooks
await page.screenshot({ path: `${SHOTS}/15-library-buttons.png` });
await page.click('text=Starter notebooks');
await page.waitForSelector('.starter-list');
const preset = await page.locator('.starter.on .starter-name').allInnerTexts();
await page.click('.starter[aria-label="Gift Ideas"]');
await page.screenshot({ path: `${SHOTS}/16-starter-notebooks.png` });
await page.click('.sheet .btn.primary:has-text("Add 4 notebooks")');
await page.waitForTimeout(800);
const starterRows = await page.locator('.row .row-title').allInnerTexts();
check('starter notebooks preselect To-Buy, Recipes, Meal Planning', preset.join('|') === '🛒 To-Buy|📖 Recipes|🍽️ Meal Planning', preset.join('|'));
check('adding starters makes the folders, each with a first note', ['🛒 To-Buy', '📖 Recipes', '🍽️ Meal Planning', '🎁 Gift Ideas'].every((t) => starterRows.includes(t))
  && starterRows.some((t) => t.startsWith('Shopping list')) && starterRows.some((t) => t.startsWith('Week of')), starterRows.join('|'));
await page.screenshot({ path: `${SHOTS}/17-starters-added.png` });
// a new note in To-Buy skips the picker and uses the checklist page
await page.click('.row:has-text("🛒 To-Buy") .row-more');
await page.click('.action:has-text("New note in this folder")');
await page.waitForSelector('.editor .page img.bg');
await page.waitForFunction(() => { const i = document.querySelector('.page img.bg'); return i && i.complete && i.naturalWidth > 0; });
const toBuyBg = await page.evaluate(() => document.querySelector('.page img.bg').getAttribute('src'));
check('new note in a starter notebook opens on its page style', /checklists-bright/.test(toBuyBg) && (await page.locator('.tpl-grid').count()) === 0, toBuyBg);
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
await page.click('text=Starter notebooks');
await page.waitForSelector('.starter-list');
const doneCount = await page.locator('.starter.done').count();
await page.click('.sheet [aria-label="Close"]');
check('starters already added are marked', doneCount === 4, `done=${doneCount}`);
await page.waitForTimeout(300);

// ---- tick boxes on the Canva checklist pages
await newNoteWith('4 Checklists · Bright');
await page.waitForSelector('.page .tick');
const tickCount = await page.locator('.page').first().locator('.tick').count();
const pageState = () => page.evaluate(async () => {
  const req = indexedDB.open('braindump');
  const db = await new Promise((r) => { req.onsuccess = () => r(req.result); });
  const all = await new Promise((r) => { const q = db.transaction('items').objectStore('items').getAll(); q.onsuccess = () => r(q.result); });
  const note = all.filter((i) => i.type === 'note').sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const pg = await new Promise((r) => { const q = db.transaction('pages').objectStore('pages').get(note.pageIds[0]); q.onsuccess = () => r(q.result); });
  return { checks: Object.keys(pg.checks || {}).map(Number).sort((a, b) => a - b), strokes: pg.strokes.length, inkAt: pg.inkAt };
});
const firstPage = page.locator('.page').first();
await firstPage.locator('.tick').nth(0).click();
await firstPage.locator('.tick').nth(4).click();
await page.waitForTimeout(900);
let ps = await pageState();
check('tapping printed boxes ticks them (44 on the page, no stray ink)', tickCount === 44 && JSON.stringify(ps.checks) === '[0,4]' && ps.strokes === 0 && !ps.inkAt, JSON.stringify({ tickCount, ...ps }));
await page.screenshot({ path: `${SHOTS}/13-ticks.png` });
await firstPage.locator('.tick').nth(4).click();
await page.waitForTimeout(900);
ps = await pageState();
check('tapping again clears a tick', JSON.stringify(ps.checks) === '[0]', JSON.stringify(ps.checks));
await firstPage.locator('.tick').nth(10).click();
await page.click('[aria-label="More"]');
await page.click('.action:has-text("Uncheck all boxes on this page")');
await page.waitForTimeout(900);
const cleared = (await pageState()).checks.length;
await page.click('[aria-label="Undo"]');
await page.waitForTimeout(900);
ps = await pageState();
check('"Uncheck all" clears the page, undo brings ticks back', cleared === 0 && JSON.stringify(ps.checks) === '[0,10]', `cleared=${cleared} after undo=${JSON.stringify(ps.checks)}`);
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
await newNoteWith('Lemon Week');
await page.waitForSelector('.page .tick');
const lemonTicks = await page.locator('.page').first().locator('.tick').count();
await page.locator('.page').first().locator('.tick').nth(15).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${SHOTS}/14-lemon-ticks.png` });
check('lemon planner has 22 tappable circles', lemonTicks === 22, `found ${lemonTicks}`);
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');

// tabbed notebook
await newNoteWith('Tabbed notebook');
const tabs = await page.locator('.page').first().locator('.tab').count();
check('tabbed notebook has 6 tabs + 6 pages', tabs === 6 && (await page.locator('.page').count()) === 6, `tabs=${tabs}`);
await page.locator('.page').first().locator('.tab').nth(3).click();
await page.waitForTimeout(900);
const num = await page.textContent('.page-num');
check('tab jumps to its section', /Page 4 of 6/.test(num), num);
await page.screenshot({ path: `${SHOTS}/04-tabbed.png` });
await page.click('[aria-label="Back to notes"]');

// other templates render
for (const name of ['4 Checklists · Bright', 'Five Boxes', 'Lined · Lavender', 'Lined · Charcoal']) {
  await newNoteWith(name);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/05-${name.replace(/\s+/g, '-').toLowerCase()}.png` });
  await page.click('[aria-label="Back to notes"]');
  await page.waitForSelector('.library');
}

// the owner's Canva pages are in the picker and load as page backgrounds
await page.click('text=New note');
await page.waitForSelector('.tpl-grid');
const canvaTiles = await page.locator('.tpl-tile[aria-label^="Lined · "], .tpl-tile[aria-label="Lemon Week"], .tpl-tile[aria-label="Blocks"]').count();
await page.screenshot({ path: `${SHOTS}/09-picker.png` });
const hidden = await page.locator('.tpl-tile[aria-label="Weekly planner"], .tpl-tile[aria-label="Four lists"], .tpl-tile[aria-label="Dark night"], .tpl-tile[aria-label="Lined"], .tpl-tile[aria-label="Blank"]').count();
const tabbedShown = await page.locator('.tpl-tile[aria-label="Tabbed notebook"]').count();
check('picker shows only Canva pages + Tabbed notebook', hidden === 0 && tabbedShown === 1, `hidden=${hidden} tabbed=${tabbedShown}`);
await page.click('.tpl-tile[aria-label="Lemon Week"]');
await page.waitForSelector('.editor .page img.bg');
await page.waitForFunction(() => { const i = document.querySelector('.page img.bg'); return i && i.complete && i.naturalWidth > 0; });
const lemon = await page.evaluate(() => { const i = document.querySelector('.page img.bg'); return { src: i.getAttribute('src'), w: i.naturalWidth }; });
check('Canva pages in picker and load (8 tiles checked)', canvaTiles === 8 && lemon.src === '/templates/lemon-week.png' && lemon.w === 1640, JSON.stringify({ canvaTiles, ...lemon }));
await page.screenshot({ path: `${SHOTS}/10-lemon.png` });
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
await newNoteWith('Lined · Black');
const blackDark = await page.evaluate(() => document.querySelector('.page').classList.contains('is-dark'));
check('black Canva page is treated as a dark page', blackDark);
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');

// move "Grocery list" into Business ideas › Etsy, then search
await page.click('.row:has-text("Grocery list") .row-more');
await page.click('.action:has-text("Move to")');
await page.click('.move-row:has-text("Etsy")');
await page.waitForTimeout(400);
await page.fill('.search-input', 'grocery');
await page.waitForTimeout(500);
const res = await page.locator('.result').first().textContent();
check('search finds note with folder path', res.includes('Grocery list') && res.includes('Business ideas › Etsy'), res);
await page.fill('.search-input', '');
await page.waitForTimeout(300);

// delete + restore
await page.click('.row:has-text("Dark night") .row-more').catch(() => {});
const darkRow = page.locator('.row', { hasText: 'note' }).first();
await darkRow.locator('.row-more').click();
await page.click('.action:has-text("Delete")');
await page.click('.sheet .btn.danger');
await page.waitForTimeout(400);
await page.click('.trash-head');
await page.waitForTimeout(200);
const restoreBtns = await page.locator('.row.deleted button').count();
check('deleted note shows in Recently deleted', restoreBtns === 1);
await page.locator('.row.deleted button').first().click();
await page.waitForTimeout(400);
check('restore works', (await page.locator('.row.deleted').count()) === 0);
await page.screenshot({ path: `${SHOTS}/06-library.png` });

// import scans: one photo + a 2-page PDF become one note with 3 pages
const pdfMaker = await ctx.newPage();
await pdfMaker.setContent('<h1 style="font:48px serif">Vet: call Tues re: shots</h1><div style="page-break-after:always"></div><h1>Page two</h1>');
const pdfBuf = await pdfMaker.pdf({ format: 'Letter' });
await pdfMaker.close();
const pngBuf = await page.screenshot();
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('text=Import scans')]);
await chooser.setFiles([{ name: 'scan.png', mimeType: 'image/png', buffer: pngBuf }, { name: 'notes.pdf', mimeType: 'application/pdf', buffer: pdfBuf }]);
await page.waitForSelector('.editor .page img.bg', { timeout: 30000 });
await page.waitForTimeout(1500);
check('import scans (photo + 2-page PDF) → 3 pages', (await page.locator('.page').count()) === 3, `pages=${await page.locator('.page').count()}`);
const sb = await pageBox();
await draw([[sb.x + 100, sb.y + 100], [sb.x + 300, sb.y + 140]]);
await page.screenshot({ path: `${SHOTS}/08-scan.png` });
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');

// custom template from a "Canva" PNG
const tplPage = await ctx.newPage();
await tplPage.setViewportSize({ width: 820, height: 1180 });
await tplPage.setContent('<body style="margin:0;background:#fde2c8;font:bold 60px sans-serif;display:flex;align-items:start;justify-content:center;padding-top:40px">MY CANVA PAGE</body>');
const tplPng = await tplPage.screenshot();
await tplPage.close();
await page.click('text=New note');
await page.waitForSelector('.tpl-grid');
const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tpl-tile.add')]);
await chooser2.setFiles([{ name: 'Peach page.png', mimeType: 'image/png', buffer: tplPng }]);
await prompt('Peach page');
await page.waitForSelector('.editor .page img.bg', { timeout: 15000 });
await page.waitForTimeout(800);
const bgSrc = await page.locator('.page img.bg').first().getAttribute('src');
check('custom template used for new note', bgSrc && bgSrc.startsWith('blob:'), bgSrc && bgSrc.slice(0, 20));
await page.click('[aria-label="Back to notes"]');
await page.waitForSelector('.library');
await page.click('text=New note');
await page.waitForSelector('.tpl-grid');
await page.waitForSelector('.tpl-tile[aria-label="Peach page"]', { timeout: 5000 }).catch(() => {});
check('custom template appears in picker', (await page.locator('.tpl-tile[aria-label="Peach page"]').count()) === 1);
await page.keyboard.press('Escape');
await page.click('.sheet-head [aria-label="Close"]');
await page.waitForTimeout(300);

// --- rearrange by dragging
const titlesIn = (pg, parent) => pg.evaluate((t) => {
  const rows = [...document.querySelectorAll('.tree > .row[data-id]')];
  const pid = t ? rows.find((r) => r.querySelector('.row-title').textContent === t).dataset.id : '';
  return rows.filter((r) => r.dataset.parent === pid).map((r) => r.querySelector('.row-title').textContent);
}, parent);
const gripOf = (t) => page.locator('.tree > .row', { has: page.locator('.row-title', { hasText: new RegExp(`^${t}$`) }) }).locator('.row-grip');
async function dragRow(from, to, past = 12) {
  await gripOf(from).scrollIntoViewIfNeeded();
  const a = await gripOf(from).boundingBox();
  const x = a.x + a.width / 2, y0 = a.y + a.height / 2;
  await page.mouse.move(x, y0);
  await page.mouse.down();
  await page.mouse.move(x, y0 + 5); // an open folder folds up here, so look for the target after
  const z = await gripOf(to).boundingBox();
  await page.mouse.move(x, z.y + z.height / 2 + (z.y > a.y ? past : -past), { steps: 12 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/17-dragging.png` });
  await page.mouse.up();
  await page.waitForTimeout(350);
}
await page.evaluate(async () => {
  const s = await import('/js/store.js');
  for (const t of ['Zed A', 'Zed B', 'Zed C']) await s.createFolder({ title: t });
  const p = (await s.allItems()).find((i) => i.title === 'Zed B');
  for (const t of ['One', 'Two', 'Three']) { await s.createNote({ parentId: p.id, title: t }); await new Promise((r) => setTimeout(r, 5)); }
});
await page.waitForTimeout(300);
await page.locator('.tree > .row:has-text("Zed B") .row-main').click();
await page.waitForTimeout(200);
check('untouched lists still sort themselves', (await titlesIn(page, 'Zed B')).join() === 'Three,Two,One');
const agoBefore = await page.evaluate(async () => { const s = await import('/js/store.js'); return (await s.allItems()).filter((i) => i.type === 'note').map((i) => i.id + s.editedAt(i)).sort().join(); });
await dragRow('One', 'Three');
check('drag a note to the top of its folder', (await titlesIn(page, 'Zed B')).join() === 'One,Three,Two', (await titlesIn(page, 'Zed B')).join());
const zeds = async (pg) => (await titlesIn(pg, '')).filter((t) => t.startsWith('Zed')).join();
await dragRow('Zed B', 'Zed A');
check('drag an open folder above another, contents come along', (await zeds(page)) === 'Zed B,Zed A,Zed C' && (await titlesIn(page, 'Zed B')).join() === 'One,Three,Two', await zeds(page));
await dragRow('Zed B', 'Zed C');
check('drag an open folder down', (await zeds(page)) === 'Zed A,Zed C,Zed B' && (await titlesIn(page, '')).indexOf('Zed B') === (await titlesIn(page, '')).indexOf('Zed C') + 1, (await titlesIn(page, '')).join());
const agoAfter = await page.evaluate(async () => { const s = await import('/js/store.js'); return (await s.allItems()).filter((i) => i.type === 'note').map((i) => i.id + s.editedAt(i)).sort().join(); });
check('rearranging keeps "last changed" times', agoBefore === agoAfter);
await page.reload();
await page.waitForSelector('.tree > .row');
await page.waitForTimeout(300);
check('order survives closing and reopening', (await zeds(page)) === 'Zed A,Zed C,Zed B' && (await titlesIn(page, 'Zed B')).join() === 'One,Three,Two');
await page.evaluate(async () => {
  const s = await import('/js/store.js');
  const items = await s.allItems();
  await s.renameItem(items.find((i) => i.title === 'Two').id, 'Two');
  await new Promise((r) => setTimeout(r, 5));
  await s.createNote({ parentId: items.find((i) => i.title === 'Zed B').id, title: 'Four' });
});
await page.waitForTimeout(300);
check('editing keeps the order; a new note goes on top', (await titlesIn(page, 'Zed B')).join() === 'Four,One,Three,Two', (await titlesIn(page, 'Zed B')).join());
await page.screenshot({ path: `${SHOTS}/18-rearranged.png` });

await page.locator('.tree > .row:has-text("Three") .row-more').click();
await page.click('.action:has-text("Sort this list automatically")');
await page.waitForTimeout(400);
check('a list can go back to automatic order', (await titlesIn(page, 'Zed B')).join() === 'Four,Two,Three,One', (await titlesIn(page, 'Zed B')).join());

// backup: set password, push, then a second "device" pulls everything
await page.click('.sync-status');
await page.waitForSelector('.settings');
await page.fill('.settings input[type=password]', 'purple spider waffle');
await page.click('.settings .btn.primary');
await page.waitForTimeout(2500);
await page.screenshot({ path: `${SHOTS}/07-settings.png` });
const status = await page.textContent('.settings .set-card');
check('backup turns on', /Backed up|Backing up/.test(status), status.replace(/\s+/g, ' ').slice(0, 80));
await page.keyboard.press('Escape');

const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const mac = await ctx2.newPage();
await mac.goto(BASE);
await mac.waitForSelector('.library');
await mac.click('.sync-status');
await mac.fill('.settings input[type=password]', 'purple spider waffle');
await mac.click('.settings .btn.primary');
await mac.waitForTimeout(3000);
await mac.keyboard.press('Escape');
await mac.reload();
await mac.waitForSelector('.library');
await mac.waitForTimeout(800);
const macRows = await mac.locator('.row').count();
check('second device restores notes from backup', macRows >= 3, `rows=${macRows}`);
check('second device gets the same order', (await zeds(mac)) === 'Zed A,Zed C,Zed B', await zeds(mac));
const wrong = await (await mac.request.post(`${BASE}/api/setup`, { data: { token: 'x'.repeat(64) } })).status();
check('wrong password rejected once set', wrong === 409);

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);

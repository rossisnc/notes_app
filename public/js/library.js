// The table of contents: folders, sub-folders, notes and sub-notes in one simple list, plus search.
import * as store from './store.js';
import * as db from './db.js';
import { el, icon, iconBtn, actions, confirmBox, promptBox, toast, ago, escapeHTML, sheet } from './ui.js';
import { pickTemplate } from './picker.js';
import { importScansAsNote } from './importer.js';

let L = null;

export async function showLibrary({ openNote, openSettings, syncStatus }) {
  const expanded = new Set(await db.getMeta('expanded', []));
  const search = el('input', { class: 'search-input', type: 'search', placeholder: 'Search titles and handwriting', 'aria-label': 'Search', autocomplete: 'off' });
  const list = el('div', { class: 'tree', role: 'tree' });
  const status = el('button', { class: 'sync-status', onclick: openSettings });
  const root = el('section', { class: 'library' },
    el('header', { class: 'toolbar lib-bar' },
      el('h1', { class: 'app-title' }, 'Brain Dump'),
      el('div', { class: 'search-wrap', html: icon('search', 18) }, search),
      iconBtn('gear', 'Settings', openSettings)),
    el('div', { class: 'lib-actions' },
      el('button', { class: 'btn primary big', html: icon('plus') + '<span>New note</span>', onclick: () => newNote(null) }),
      el('button', { class: 'btn big', html: icon('folder') + '<span>New folder</span>', onclick: () => newFolder(null) }),
      el('button', { class: 'btn big', html: icon('scan') + '<span>Import scans</span>', onclick: () => importScans(null) }),
      el('button', { class: 'btn big', html: icon('starter') + '<span>Starter notebooks</span>', onclick: () => startersSheet() })),
    list,
    status);
  document.getElementById('app').append(root);
  L = { root, list, search, status, expanded, openNote, syncStatus, query: '' };
  search.addEventListener('input', () => { clearTimeout(L.searchT); L.searchT = setTimeout(() => { L.query = search.value.trim(); render(); }, 150); });
  store.bus.addEventListener('items-changed', onChanged);
  store.bus.addEventListener('page-saved', onChanged);
  await render();
  updateStatus();
}

function onChanged() {
  if (!L) return;
  clearTimeout(L.renderT);
  L.renderT = setTimeout(render, 80);
}

export function hideLibrary() {
  if (!L) return;
  store.bus.removeEventListener('items-changed', onChanged);
  store.bus.removeEventListener('page-saved', onChanged);
  L.root.remove();
  L = null;
}

export function updateStatus() {
  if (!L) return;
  const s = L.syncStatus();
  L.status.innerHTML = icon('cloud', 18) + `<span>${escapeHTML(s.text)}</span>`;
  L.status.classList.toggle('warn', !!s.warn);
}

function saveExpanded() { db.setMeta('expanded', [...L.expanded]); }

// ---------------------------------------------------------------- actions
function defaultTitle(bg) {
  const now = new Date();
  const day = store.niceDate(now);
  const id = bg.kind === 'template' ? bg.id : '';
  if (id === 'weekly' || id === 'lemon-week') {
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    return `Week of ${store.niceDate(monday)}`;
  }
  if (id === 'lists4' || id.startsWith('checklists') || id === 'notes-checklist') return `Lists · ${day}`;
  if (id === 'tabbed') return `Notebook · ${day}`;
  return `${day}, ${now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

// ---------------------------------------------------------------- starter notebooks
// Ready-made folders. Each one remembers a page style, so new notes inside skip the style picker.
const STARTERS = [
  { key: 'to-buy', title: '🛒 To-Buy', bg: 'checklists-bright', note: 'Shopping list', hint: '4 Checklists · Bright' },
  { key: 'recipes', title: '📖 Recipes', bg: 'lined-peach', note: 'Recipe', hint: 'Lined · Peach' },
  { key: 'meals', title: '🍽️ Meal Planning', bg: 'lemon-week', note: null, hint: 'Lemon Week' },
  { key: 'to-do', title: '✅ To-Do', bg: 'notes-checklist', note: 'To-do', hint: 'Notes + Checklist' },
  { key: 'gifts', title: '🎁 Gift Ideas', bg: 'checklists-soft', note: 'Gift ideas', hint: '4 Checklists · Soft' },
  { key: 'business', title: '💡 Business Ideas', bg: 'lined-lavender', note: 'Idea', hint: 'Lined · Lavender' },
  { key: 'travel', title: '✈️ Travel Plans', bg: 'blocks', note: 'Trip', hint: 'Blocks' },
  { key: 'remember', title: '🧠 Remember This', bg: 'lined-stone', note: 'Note', hint: 'Lined · Stone' },
];
const PRESELECT = new Set(['to-buy', 'recipes', 'meals']);

/** The nearest folder (this one or above) that has a page style for new notes. */
function folderStyle(items, parentId) {
  const byId = new Map(items.map((i) => [i.id, i]));
  let cur = parentId && byId.get(parentId);
  let guard = 0;
  while (cur && guard++ < 50) {
    if (cur.type === 'folder' && cur.defaultBg) return cur;
    cur = cur.parentId && byId.get(cur.parentId);
  }
  return null;
}

function starterNoteTitle(folder, bg) {
  const s = STARTERS.find((x) => x.key === folder.starter);
  if (!s || !s.note) return defaultTitle(bg);
  return `${s.note} · ${store.niceDate()}`;
}

async function startersSheet() {
  const live = (await store.allItems()).filter((i) => !i.deletedAt);
  const have = new Set(live.filter((i) => i.type === 'folder' && i.starter).map((i) => i.starter));
  const chosen = new Set([...PRESELECT].filter((k) => !have.has(k)));
  const list = el('div', { class: 'starter-list' });
  const go = el('button', { class: 'btn primary big' });
  const draw = () => {
    list.replaceChildren(...STARTERS.map((st) => {
      const done = have.has(st.key);
      const on = chosen.has(st.key);
      return el('button', {
        class: `starter ${on ? 'on' : ''} ${done ? 'done' : ''}`, role: 'checkbox', 'aria-checked': String(on || done), disabled: done,
        'aria-label': st.title.replace(/^\S+\s/, ''),
        onclick: () => { on ? chosen.delete(st.key) : chosen.add(st.key); draw(); },
      },
      el('img', { class: 'starter-thumb', src: `/templates/thumbs/${st.bg}.jpg`, alt: '', loading: 'lazy' }),
      el('span', { class: 'starter-text' }, el('span', { class: 'starter-name' }, st.title),
        el('span', { class: 'muted small' }, done ? 'Already in your notes' : `Pages: ${st.hint}`)),
      el('span', { class: 'starter-check', html: on || done ? icon('check', 20) : '' }));
    }));
    go.textContent = chosen.size ? `Add ${chosen.size} notebook${chosen.size > 1 ? 's' : ''}` : 'Pick at least one';
    go.disabled = !chosen.size;
  };
  draw();
  go.addEventListener('click', async () => {
    const picks = STARTERS.filter((st) => chosen.has(st.key));
    s.close();
    for (const st of picks) {
      const bg = { kind: 'template', id: st.bg };
      const folder = await store.createFolder({ title: st.title });
      folder.starter = st.key;
      folder.defaultBg = bg;
      await store.saveItem(folder);
      await store.createNote({ parentId: folder.id, bg, title: starterNoteTitle(folder, bg) });
      L && L.expanded.add(folder.id);
    }
    if (L) saveExpanded();
    toast(picks.length > 1 ? `Added ${picks.length} notebooks.` : `Added ${picks[0].title}.`);
  });
  const s = sheet({ title: 'Starter notebooks', content: el('div', {},
    el('p', { class: 'muted small' }, 'Ready-made folders, each with its own page style. New notes inside them open straight onto that style. You can rename or delete them like any folder.'),
    list, el('div', { class: 'row-end' }, go)) });
}

async function newNote(parentId) {
  const styled = parentId ? folderStyle(await store.allItems(), parentId) : null;
  const bg = styled ? styled.defaultBg : await pickTemplate({ title: 'New note — pick a page style' });
  if (!bg) return;
  const note = await store.createNote({ parentId, bg, title: styled ? starterNoteTitle(styled, bg) : defaultTitle(bg) });
  if (parentId) { L.expanded.add(parentId); saveExpanded(); }
  L.openNote(note.id);
}

async function newFolder(parentId) {
  const title = await promptBox(parentId ? 'New sub-folder' : 'New folder', '', { ok: 'Create', placeholder: 'e.g. Business ideas' });
  if (!title || !title.trim()) return;
  await store.createFolder({ parentId, title: title.trim() });
  if (parentId) { L.expanded.add(parentId); saveExpanded(); }
}

async function importScans(parentId) {
  const note = await importScansAsNote(parentId);
  if (note) L.openNote(note.id);
}

async function moveDialog(item) {
  const items = (await store.allItems()).filter((i) => !i.deletedAt);
  return new Promise((resolve) => {
    const list = el('div', { class: 'move-list' });
    const pick = async (pid) => {
      try { await store.moveItem(item.id, pid); if (pid) { L.expanded.add(pid); saveExpanded(); } toast('Moved'); }
      catch (e) { toast(e.message); }
      s.close();
    };
    list.append(el('button', { class: 'move-row', html: icon('notes') + '<span>Top level (not in a folder)</span>', onclick: () => pick(null) }));
    const walk = (pid, depth) => {
      const kids = store.childrenOf(items, pid);
      for (const k of kids) {
        if (k.id === item.id || store.isWithin(items, k.id, item.id)) continue;
        list.append(el('button', { class: 'move-row', style: { paddingLeft: 14 + depth * 22 + 'px' },
          html: icon(k.type === 'folder' ? 'folder' : 'note') + `<span>${escapeHTML(k.title)}</span>`, onclick: () => pick(k.id) }));
        walk(k.id, depth + 1);
      }
    };
    walk(null, 0);
    const s = sheet({ title: `Move "${item.title}" to…`, content: list, onClose: () => resolve() });
  });
}

async function rowMenu(item) {
  const isFolder = item.type === 'folder';
  const handSorted = store.childrenOf(await store.allItems(), item.parentId).some((i) => Number.isFinite(i.order));
  const choice = await actions(item.title, [
    !isFolder ? { label: 'Open', value: 'open', icon: 'note' } : null,
    { label: isFolder ? 'New note in this folder' : 'Add a sub-note', value: 'sub-note', icon: 'plus' },
    isFolder ? { label: 'New sub-folder', value: 'sub-folder', icon: 'folder' } : null,
    isFolder ? { label: 'Import scans into this folder', value: 'scan', icon: 'scan' } : null,
    isFolder ? { label: item.defaultBg ? 'Page style for new notes…' : 'Set a page style for new notes…', value: 'style', icon: 'page' } : null,
    isFolder && item.defaultBg ? { label: 'Ask me the page style each time', value: 'style-off' } : null,
    !isFolder ? { label: item.due ? `Due ${store.dueLabel(item.due)} · change…` : 'Add a due date…', value: 'due', icon: 'calendar' } : null,
    { label: 'Rename', value: 'rename' },
    { label: 'Move to…', value: 'move' },
    handSorted ? { label: 'Sort this list automatically again', value: 'auto-sort' } : null,
    { label: 'Delete', value: 'delete', icon: 'trash', danger: true },
  ]);
  if (choice === 'open') L.openNote(item.id);
  else if (choice === 'sub-note') newNote(item.id);
  else if (choice === 'sub-folder') newFolder(item.id);
  else if (choice === 'scan') importScans(item.id);
  else if (choice === 'style') {
    const bg = await pickTemplate({ title: `New notes in "${item.title}" use…` });
    if (bg) { item.defaultBg = bg; await store.saveItem(item); toast('New notes in this folder will use that page style.'); }
  } else if (choice === 'style-off') {
    delete item.defaultBg; await store.saveItem(item); toast("New notes here will ask for a page style.");
  } else if (choice === 'due') {
    const d = await promptBox('Due date', item.due || '', { type: 'date', ok: 'Save' });
    if (d !== null) await store.setDue(item.id, d || null);
  } else if (choice === 'rename') {
    const t = await promptBox('Rename', item.title);
    if (t && t.trim()) await store.renameItem(item.id, t);
  } else if (choice === 'move') moveDialog(item);
  else if (choice === 'auto-sort') { await store.sortAutomatically(item.parentId); toast('Back to folders A to Z, then newest notes.'); }
  else if (choice === 'delete') {
    if (await confirmBox(`Delete "${item.title}"${isFolder ? ' and everything in it' : ''}? You can restore it from "Recently deleted" for 30 days.`, { ok: 'Delete', danger: true })) {
      await store.deleteItem(item.id);
    }
  }
}

// ---------------------------------------------------------------- rendering
async function render() {
  if (!L || L.drag) return; // a drag re-draws the list itself when it ends
  const all = await store.allItems();
  if (!L || L.drag) return;
  const live = all.filter((i) => !i.deletedAt);
  if (L.query) return renderSearch(live);
  const frag = document.createDocumentFragment();
  const kidsOf = (pid) => store.childrenOf(live, pid);
  const countDeep = (id) => kidsOf(id).length;
  const walk = (pid, depth) => {
    const group = kidsOf(pid);
    for (const item of group) {
      const kids = kidsOf(item.id);
      const open = L.expanded.has(item.id);
      frag.append(row(item, depth, kids.length, open, countDeep(item.id), group.length > 1));
      if (open && kids.length) walk(item.id, depth + 1);
    }
  };
  const upcoming = renderUpcoming(live);
  if (upcoming) frag.append(upcoming);
  walk(null, 0);
  if (!live.length) {
    frag.append(el('div', { class: 'empty' },
      el('p', {}, 'Nothing here yet.'),
      el('p', { class: 'muted' }, 'Tap "New note" to start writing, "Starter notebooks" for ready-made To-Buy, Recipes and Meal Planning folders, or "Import scans" to bring in photos or PDFs of your paper notes.')));
  }
  // recently deleted (30 days)
  const cutoff = Date.now() - 30 * 864e5;
  const deleted = all.filter((i) => i.deletedAt && i.deletedAt > cutoff && !(i.parentId && all.find((p) => p.id === i.parentId && p.deletedAt === i.deletedAt)));
  if (deleted.length) {
    const open = L.expanded.has('__trash');
    frag.append(el('button', { class: 'trash-head', onclick: () => { open ? L.expanded.delete('__trash') : L.expanded.add('__trash'); saveExpanded(); render(); },
      html: `<span class="chev ${open ? 'open' : ''}">${icon('chevron', 16)}</span>${icon('trash', 18)}<span>Recently deleted (${deleted.length})</span>` }));
    if (open) {
      for (const d of deleted.sort((a, b) => b.deletedAt - a.deletedAt)) {
        frag.append(el('div', { class: 'row deleted' },
          el('span', { class: 'row-icon', html: icon(d.type === 'folder' ? 'folder' : 'note', 20) }),
          el('span', { class: 'row-title' }, d.title),
          el('span', { class: 'row-meta' }, `deleted ${ago(d.deletedAt)}`),
          el('button', { class: 'btn small', html: icon('restore', 16) + '<span>Restore</span>', onclick: () => store.restoreItem(d.id) })));
      }
    }
  }
  L.list.replaceChildren(frag);
}

function row(item, depth, kidCount, open, count, canDrag) {
  const isFolder = item.type === 'folder';
  const chev = el('button', {
    class: `chev ${open ? 'open' : ''} ${kidCount ? '' : 'none'}`, 'aria-label': open ? 'Collapse' : 'Expand', html: icon('chevron', 16),
    onclick: (e) => { e.stopPropagation(); toggle(item.id); },
  });
  const main = el('button', {
    class: 'row-main',
    onclick: () => (isFolder ? toggle(item.id) : L.openNote(item.id)),
  },
  el('span', { class: `row-icon ${isFolder ? 'folder' : ''}`, html: icon(isFolder ? 'folder' : 'note', 20) }),
  el('span', { class: 'row-title' }, item.title),
  !isFolder && item.due ? dueChip(item.due) : el('span', { class: 'row-meta' }, isFolder ? (count ? `${count}` : '') : ago(store.editedAt(item))));
  return el('div', { class: 'row', role: 'treeitem', 'data-id': item.id, 'data-parent': item.parentId || '', 'data-depth': depth, style: { paddingLeft: 6 + depth * 26 + 'px' } },
    chev, main,
    iconBtn('more', `Options for ${item.title}`, () => rowMenu(item), { class: 'icon-btn row-more' }),
    iconBtn('grip', `Move ${item.title}`, null, {
      class: `icon-btn row-grip ${canDrag ? '' : 'none'}`, title: 'Drag to rearrange',
      onpointerdown: (e) => startDrag(e, item.id), onkeydown: (e) => gripKey(e, item.id),
    }));
}

// ---------------------------------------------------------------- rearranging (drag the handle at the end of a row)
/** The rows beside this one, each as a block with whatever is showing inside it. */
function siblingBlocks(id) {
  const rows = [...L.list.querySelectorAll(':scope > .row[data-id]')];
  const me = rows.find((r) => r.dataset.id === id);
  if (!me) return [];
  const blocks = [];
  rows.forEach((r, i) => {
    if (r.dataset.parent !== me.dataset.parent) return;
    const els = [r];
    for (let j = i + 1; j < rows.length && +rows[j].dataset.depth > +r.dataset.depth; j++) els.push(rows[j]);
    const top = r.getBoundingClientRect().top;
    blocks.push({ id: r.dataset.id, els, top, height: els[els.length - 1].getBoundingClientRect().bottom - top });
  });
  return blocks;
}

function startDrag(e, id) {
  if (!L || L.drag || e.button) return;
  e.preventDefault();
  const lib = L, list = L.list, grip = e.currentTarget;
  let blocks = siblingBlocks(id);
  const from = blocks.findIndex((b) => b.id === id);
  if (from < 0 || blocks.length < 2) return;
  let me = blocks[from], min = 0, max = 0;
  let startY = e.clientY, startScroll = list.scrollTop;
  let y = startY, to = from, moved = false, raf = 0;
  const shift = (b, px) => { for (const n of b.els) n.style.transform = px ? `translateY(${px}px)` : ''; };
  L.drag = true;
  grip.setPointerCapture(e.pointerId);
  list.classList.add('sorting');
  me.els[0].classList.add('dragging');

  // An open folder folds up while it's dragged, so it lands where the finger is.
  const begin = () => {
    moved = true;
    const wasTop = me.top;
    for (const n of me.els.slice(1)) n.remove();
    blocks = siblingBlocks(id);
    me = blocks[from];
    startY += me.top - wasTop; // the list may have scrolled when it got shorter
    startScroll = list.scrollTop;
    const last = blocks[blocks.length - 1];
    min = blocks[0].top - me.top;
    max = last.top + last.height - (me.top + me.height);
  };
  const place = () => {
    const dy = Math.max(min, Math.min(max, y - startY + list.scrollTop - startScroll));
    const top = me.top + dy, bottom = top + me.height;
    to = from;
    blocks.forEach((b, i) => {
      if (i === from) return;
      const mid = b.top + b.height / 2;
      const by = i < from && top < mid ? me.height : i > from && bottom > mid ? -me.height : 0;
      if (by > 0) to--; else if (by < 0) to++;
      shift(b, by);
    });
    shift(me, dy);
  };
  // keep scrolling while held near the top or bottom edge
  const edge = () => {
    raf = requestAnimationFrame(edge);
    const box = list.getBoundingClientRect(), zone = 70;
    const push = y < box.top + zone ? y - box.top - zone : y > box.bottom - zone ? y - box.bottom + zone : 0;
    if (!moved || !push) return;
    const was = list.scrollTop;
    list.scrollTop += Math.max(-14, Math.min(14, push / 5));
    if (list.scrollTop !== was) place();
  };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    y = ev.clientY;
    if (!moved && Math.abs(y - startY) < 4) return;
    if (!moved) begin();
    place();
  };
  const end = async (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    cancelAnimationFrame(raf);
    for (const t of ['pointermove', 'pointerup', 'pointercancel']) grip.removeEventListener(t, t === 'pointermove' ? move : end);
    const drop = ev.type === 'pointerup' && moved && to !== from;
    try { if (drop) await store.placeItem(id, to); }
    catch (err) { console.warn('rearrange', err); toast("Couldn't save the new order. Try again."); }
    if (ev.type === 'pointerup' && !moved) toast('Hold this handle and drag up or down to rearrange.');
    lib.drag = false;
    list.classList.remove('sorting');
    if (L === lib) render();
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  raf = requestAnimationFrame(edge);
}

async function gripKey(e, id) {
  const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
  if (!step || !L || L.drag) return;
  e.preventDefault();
  const at = siblingBlocks(id).findIndex((b) => b.id === id);
  await store.placeItem(id, at + step);
  await render();
  L && L.list.querySelector(`.row[data-id="${id}"] .row-grip`)?.focus();
}

// ---------------------------------------------------------------- coming up (notes with a due date)
function dueChip(due) {
  const today = store.dayStr();
  return el('span', { class: `due-chip ${due < today ? 'overdue' : ''} ${due === today ? 'today' : ''}`, html: icon('calendar', 14) + `<span>${escapeHTML(store.dueLabel(due))}</span>` });
}

function renderUpcoming(live) {
  const dated = live.filter((i) => i.type === 'note' && i.due).sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
  if (!dated.length) return null;
  const closed = L.expanded.has('__upcoming_closed');
  const byId = new Map(live.map((i) => [i.id, i]));
  const box = el('div', { class: 'upcoming' },
    el('button', { class: 'upcoming-head', 'aria-expanded': String(!closed), onclick: () => { closed ? L.expanded.delete('__upcoming_closed') : L.expanded.add('__upcoming_closed'); saveExpanded(); render(); },
      html: `<span class="chev ${closed ? '' : 'open'}">${icon('chevron', 16)}</span>${icon('calendar', 20)}<span>Coming up</span><span class="count">${dated.length}</span>` }));
  if (closed) return box;
  let group = null;
  for (const n of dated) {
    const g = store.dueGroup(n.due);
    if (g !== group) { group = g; box.append(el('div', { class: `upcoming-group ${g === 'Overdue' ? 'overdue' : ''}` }, g)); }
    const path = pathOf(n, byId);
    box.append(el('div', { class: 'up-row' },
      el('button', { class: 'row-main', onclick: () => L.openNote(n.id) },
        el('span', { class: 'row-icon', html: icon('note', 20) }),
        el('span', { class: 'row-title' }, n.title),
        path ? el('span', { class: 'up-path' }, path) : null,
        dueChip(n.due)),
      el('button', { class: 'up-done', 'aria-label': `Done with ${n.title}`, title: 'Done: take the date off',
        html: icon('check', 16) + '<span>Done</span>',
        onclick: async () => { await store.setDue(n.id, null); toast(`"${n.title}" is off Coming up.`); } })));
  }
  return box;
}

function toggle(id) {
  if (L.expanded.has(id)) L.expanded.delete(id); else L.expanded.add(id);
  saveExpanded();
  render();
}

function pathOf(item, byId) {
  const parts = [];
  let cur = item.parentId && byId.get(item.parentId);
  let guard = 0;
  while (cur && guard++ < 50) { parts.unshift(cur.title); cur = cur.parentId && byId.get(cur.parentId); }
  return parts.join(' › ');
}

function snippet(text, words) {
  const lower = text.toLowerCase();
  let at = -1;
  for (const w of words) { at = lower.indexOf(w); if (at >= 0) break; }
  if (at < 0) return '';
  const start = Math.max(0, at - 40);
  let s = escapeHTML(text.slice(start, at + 80).replace(/\s+/g, ' '));
  for (const w of words) s = s.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>');
  return (start > 0 ? '…' : '') + s + '…';
}

async function renderSearch(live) {
  const words = L.query.toLowerCase().split(/\s+/).filter(Boolean);
  const byId = new Map(live.map((i) => [i.id, i]));
  const pages = await db.getAll('pages');
  const textByNote = new Map();
  for (const p of pages) {
    if (p.deletedAt || !p.ocrText) continue;
    if (!textByNote.has(p.noteId)) textByNote.set(p.noteId, []);
    textByNote.get(p.noteId).push(p);
  }
  const results = [];
  for (const item of live) {
    const title = item.title.toLowerCase();
    const notePages = (textByNote.get(item.id) || []).filter((p) => (item.pageIds || []).includes(p.id));
    const hay = title + ' ' + notePages.map((p) => p.ocrText.toLowerCase()).join(' ');
    if (!words.every((w) => hay.includes(w))) continue;
    const hitPage = notePages.find((p) => words.some((w) => p.ocrText.toLowerCase().includes(w)));
    const score = words.filter((w) => title.includes(w)).length * 10 + (item.updatedAt || 0) / 1e13;
    results.push({ item, hitPage, score });
  }
  results.sort((a, b) => b.score - a.score);
  const frag = document.createDocumentFragment();
  if (!results.length) frag.append(el('div', { class: 'empty' }, el('p', {}, `Nothing found for "${L.query}".`),
    el('p', { class: 'muted small' }, 'Handwriting becomes searchable a minute or so after you write it, once handwriting search is on (Settings).')));
  for (const { item, hitPage } of results.slice(0, 100)) {
    const isFolder = item.type === 'folder';
    const path = pathOf(item, byId);
    frag.append(el('button', {
      class: 'result',
      onclick: () => (isFolder ? (L.search.value = '', L.query = '', expandTo(item, byId)) : L.openNote(item.id, hitPage && hitPage.id)),
    },
    el('span', { class: 'row-icon', html: icon(isFolder ? 'folder' : 'note', 20) }),
    el('span', { class: 'result-text' },
      el('span', { class: 'row-title' }, item.title),
      path ? el('span', { class: 'row-meta' }, path) : null,
      hitPage ? el('span', { class: 'snippet', html: snippet(hitPage.ocrText, words) }) : null)));
  }
  L.list.replaceChildren(frag);
}

function expandTo(item, byId) {
  let cur = item;
  while (cur) { L.expanded.add(cur.id); cur = cur.parentId && byId.get(cur.parentId); }
  saveExpanded();
  render();
}

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const arr = (x) => (Array.isArray(x) ? x : []);
const paths = {
  branch: 'M4 5h6v5H4z M14 14h6v5h-6z M7 10v6h7 M10 7h8v4',
  layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  folder: 'M3 19V5h7l2 3h9v3 M3 19l3-8h16l-3 8z',
  down: 'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
  save: 'M4 3h12l4 4v14H4z M8 3v6h8V3 M8 21v-8h8v8',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5',
  panel: 'M3 4h18v16H3z M14 4v16',
  fit: 'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
  target: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M12 1v5m0 12v5M1 12h5m12 0h5 M11 12h2',
  book: 'M12 6q-4-3-10-2v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15',
  source: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h5',
  chat: 'M3 4h18v13H9l-6 4z M7 9h10 M7 13h6',
};
const icon = (k) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach((i) => (i.outerHTML = icon(i.dataset.icon)));
const kinds = ['profession', 'function', 'task', 'action'],
  labels = ['Профессия', 'Функция', 'Задача', 'Действие'];
const columns = ['Профессия', 'Функции', 'Задачи', 'Действия'];
const small = matchMedia('(max-width:920px)');
const demo = () => JSON.parse($('demo').textContent);
const offline = location.protocol === 'file:';
const stage = $('viewport'),
  scene = $('scene');
let dirty = false;
let data, nodes, root, chosen, view, key, visible, activeMapId, toastTimer, drag, linkDrag = null;
let reparentPreview = null, dropCandidate = null, dropInvalid = null, lastStructuralUndo = null;
const btn = (action, text, id = '', cls = 'secondary') =>
  `<button type="button" class="${cls}" data-do="${action}" data-id="${esc(id)}">${esc(text)}</button>`;
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').hidden = false;
  $('toast').textContent = message;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}
function modal(title, html) {
  $('heading').textContent = title;
  $('body').innerHTML = html + '<div role="alert" id="error" hidden class="box warn"></div>';
  if (!$('dialog').open) $('dialog').showModal();
  $('body').scrollTop = 0;
}
function fail(error) {
  const el = $('error');
  if ($('dialog').open && el) {
    el.hidden = false;
    el.textContent = error.message;
    el.scrollIntoView({ block: 'nearest' });
  } else if(!$("workspace").hidden){
    $("problem").textContent=error.message;
    $("problem").hidden=false;
  } else toast(error.message);
}
function readLocal(k) {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
}
function remember() {
  if (!view) return;
  view.selected = chosen.id;
  try {
    localStorage.setItem(key, JSON.stringify(view));
  } catch {}
}
function normalize(input) {
  const m = input?.map ?? input;
  if (!Array.isArray(m?.nodes) || !m.nodes.length)
    throw Error('Карта пуста. Нужен JSON с непустым массивом nodes.');
  if (m.nodes.length > 5000) throw Error('Карта больше 5000 узлов. Загрузите отдельную ветвь.');
  const map = { ...m };
  for (const k of ['research_id', 'snapshot_id', 'version']) {
    if (input[k] != null && m[k] != null && m[k] !== input[k]) throw Error('В пакете не совпадает ' + k);
    map[k] ??= input[k];
  }
  for (const k of ['interview', 'sources', 'zun_items', 'action_zun_links', 'transcript'])
    map[k] ??= input[k];
  const index = new Map();
  if (m.nodes.some((n) => n?.parent_id != null && typeof n.parent_id !== 'string'))
    throw Error('Неверный ID родителя.');
  for (const n of m.nodes) {
    if (!n || typeof n.id !== 'string' || !n.id.trim() || index.has(n.id))
      throw Error('Пустой или повторяющийся ID узла: ' + n?.id);
    const depth = kinds.indexOf(n.kind);
    if (depth < 0 || typeof n.title !== 'string' || !n.title.trim())
      throw Error('Проверьте тип и название узла ' + n.id);
    index.set(n.id, { ...n, depth, children: [] });
  }
  const roots = [];
  for (const n of index.values()) {
    if (!n.depth && n.parent_id == null) {
      roots.push(n);
      continue;
    }
    const p = index.get(n.parent_id);
    if (!p || p.depth !== n.depth - 1)
      throw Error(`Узел ${n.id}: отсутствует или неверно указан родитель ${n.parent_id}.`);
    p.children.push(n);
  }
  if (roots.length !== 1) throw Error('У карты должна быть одна профессия.');
  if (map.profession && typeof map.profession === 'string' && map.profession.trim() !== roots[0].title.trim())
    throw Error('Название профессии не совпадает с корнем карты.');
  map.profession = roots[0].title;
  map.version ??= 1;
  if (!Number.isSafeInteger(map.version) || map.version < 1) throw Error('Некорректная версия карты.');
  for (const k of ['zun_items', 'action_zun_links', 'sources', 'transcript']) {
    if (map[k] != null && (!Array.isArray(map[k]) || map[k].some((x) => !x || typeof x !== 'object')))
      throw Error('Проверьте массив ' + k);
  }
  if (
    map.interview?.messages != null &&
    (!Array.isArray(map.interview.messages) ||
      map.interview.messages.some((x) => !x || typeof x !== 'object'))
  )
    throw Error('Проверьте реплики интервью.');
  for (const [name, items] of [
    ['ЗУН', map.zun_items],
    ['связи', map.action_zun_links],
    ['источника', map.sources],
    ['реплики', map.interview?.messages ?? map.transcript],
  ]) {
    const ids = new Set();
    for (const item of arr(items)) {
      const id = name === 'источника' ? (item.source_id ?? item.id) : item.id;
      if (!id || ids.has(id)) throw Error('Пустой или повторяющийся ID ' + name + ': ' + id);
      ids.add(id);
    }
  }
  const positions = {};
  for (const [id, p] of Object.entries(map.positions || {})) {
    if (index.has(id) && p && Number.isFinite(p.x) && Number.isFinite(p.y))
      positions[id] = { x: p.x, y: p.y };
  }
  map.positions = positions;
  const connIds = new Set();
  const pairs = new Set();
  map.connections = arr(m.connections ?? input.connections)
    .filter((c) => c && typeof c === 'object')
    .map((c) => {
      const from = c.from ?? c.source,
        to = c.to ?? c.target;
      if (
        typeof from !== 'string' ||
        typeof to !== 'string' ||
        from === to ||
        !index.has(from) ||
        !index.has(to)
      )
        return null;
      const pair = from + '|' + to;
      if (pairs.has(pair)) return null;
      pairs.add(pair);
      let id = typeof c.id === 'string' && c.id.trim() ? c.id : '';
      if (!id || connIds.has(id)) id = 'c-' + crypto.randomUUID().slice(0, 8);
      connIds.add(id);
      return { ...c, id, from, to };
    })
    .filter(Boolean);
  return { map, index, top: roots[0] };
}
const ancestors = (n) => (n ? [...ancestors(nodes.get(n.parent_id)), n] : []);
const links = (id) => arr(data.action_zun_links).filter((l) => l.action_id === id);
const sourceIds = (n) => [
  ...new Set([...arr(n.evidence_source_ids), ...arr(n.evidence?.evidence_source_ids)]),
];
const messageIds = (n) => [
  ...new Set([...arr(n.evidence_message_ids), ...arr(n.evidence?.evidence_message_ids)]),
];
const isExample = () =>
  data.example_only ||
  data.data_mode === 'mock' ||
  data.nodes.some((n) => n.is_mock) ||
  data.interview?.example_only;
function load(input, mapId = null) {
  const { map, index, top } = normalize(input);
  screenPage("map");
  const same = data?.research_id && data.research_id === map.research_id && data.snapshot_id===map.snapshot_id;
  if (!same) interviewDraft = { question: "", answer: "", mode: "manual", proof: null, status: "" };
  const previous = same
    ? ancestors(chosen)
        .reverse()
        .find((n) => index.has(n.id))
    : null;
  remember();
  dirty = false;
  lastStructuralUndo = null;
  data = map;
  nodes = index;
  root = top;
  activeMapId = mapId;
  key = 'modeus:layout3:' + JSON.stringify([map.research_id || root.title, map.snapshot_id, map.version]);
  const saved = readLocal(key);
  view = saved || { z: 1, x: 0, y: 0, folded: [], offsets: [], expanded: [], positions: {} };
  view.folded = arr(view.folded);
  view.offsets = arr(view.offsets);
  view.expanded = arr(view.expanded);
  view.positions ??= {};
  view.zunPositions ??= {};
  const all = [...nodes.values()];
  chosen =
    nodes.get(view.selected) ||
    nodes.get(previous?.id) ||
    all.find((n) => n.depth === 3 && links(n.id).length) ||
    all.find((n) => n.depth === 3) ||
    root;
  view.branch = null;
  reveal();
  $('title').textContent = root.title;
  $('subtitle').innerHTML =
    btn(
      'meta',
      isExample()
        ? 'Учебный пример'
        : map.interview?.mode === 'synthetic'
          ? 'Синтетическое интервью'
          : 'Карта деятельности',
      '',
      'chip',
    ) + `<span>·</span> Версия ${map.version} <span>·</span> <span id="scope"></span>`;
  $('search').value = '';
  $('matches').hidden = true;
  document.body.classList.toggle('hide', small.matches);
  $('dialog').close();
  layout();
  inspect();
  if (saved && saved.w === stage.clientWidth && saved.h === stage.clientHeight && nodes.has(view.selected))
    transform();
  else fit();
}
function reveal() {
  const parents = ancestors(chosen).slice(0, -1);
  view.folded = view.folded.filter((id) => nodes.has(id) && !parents.some((n) => n.id === id));
}
function overview() {
  view.branch = null;
  view.folded = [];
  layout();
  fit();
}
function layout() {
  visible = [];
  const branch = nodes.get(view.branch);
  const activePath = ancestors(branch);
  if (!activePath.includes(chosen) && chosen.parent_id !== view.branch) view.branch = null;
  let cursor = 0;
  const shifts = new Map(view.offsets);
  function visit(n) {
    visible.push(n);
    const kids = view.folded.includes(n.id)
      ? []
      : view.branch && n.depth < 2
        ? n.children.filter((c) => activePath.includes(c))
        : n.children;
    n.x = [0, 214, 458, 721][n.depth];
    n.w = [170, 200, 219, 232][n.depth];
    n.h = 88;
    if (kids.length) {
      kids.forEach(visit);
      n.y = (kids[0].y + kids.at(-1).y) / 2;
    } else {
      const height = n.kind==='action' ? Math.max(110,links(n.id).length*(ZUN_H+14)) : 110;
      n.y = cursor + (height-110)/2;
      cursor += height;
    }
  }
  visit(root);
  $('scope').innerHTML = view.branch
    ? btn('overview', 'Ветвь · ' + visible.length + ' из ' + nodes.size + ' · Показать все', '', 'chip')
    : 'Узлов ' + nodes.size;
  const pinned = data.positions || {},
    localPinned = view.positions || {};
  for (const n of visible) {
    const pos = pinned[n.id] || localPinned[n.id];
    if (pos) {
      n.x = pos.x;
      n.y = pos.y;
    } else {
      const [dx, dy] = shifts.get(n.id) || [0, 0];
      n.x += dx;
      n.y += dy;
    }
  }
  draw();
}
const ZUN_W = 210, ZUN_H = 84;
function zunPlacements() {
  const out = [], byAction = new Map();
  for (const l of arr(data.action_zun_links)) {
    const z = arr(data.zun_items).find((z) => z.id === l.zun_id);
    const a = nodes.get(l.action_id);
    if (!z || !a || a.depth !== 3 || !visible.includes(a)) continue;
    if (!byAction.has(a.id)) byAction.set(a.id, []);
    byAction.get(a.id).push({ l, z, a });
  }
  for (const rows of byAction.values()) {
    rows.forEach(({ l, z, a }, i) => {
      const saved = (data.zun_positions || {})[l.id] || (view.zunPositions || {})[l.id];
      out.push({
        link: l, zun: z, action: a,
        x: saved?.x ?? a.x + a.w + 64,
        y: saved?.y ?? a.y + (i - (rows.length - 1) / 2) * (ZUN_H + 14),
        w: ZUN_W, h: ZUN_H,
      });
    });
  }
  return out;
}
function zunHtml() {
  return zunPlacements().map((p) => `<div class="zun-node" data-zun="${esc(p.link.id)}" style="left:${p.x}px;top:${p.y}px;width:${p.w}px"><button type="button" class="zcard kind-${esc(p.zun.kind)}" data-do="qualityGo" data-id="link:${esc(p.link.id)}" title="ЗУН ${esc(p.zun.id)} · открыть в инспекторе"><span class="ztag">${esc(zunNames[p.zun.kind] || p.zun.kind)}</span><span class="zname">${esc(p.zun.description || 'ЗУН')}</span><small>${esc(p.zun.id)} · ${esc(statusNames[p.link.review_status] || 'На проверке')}</small></button></div>`).join('');
}
function draw() {
  const route = ancestors(chosen);
  $('nodes').innerHTML =
    visible
      .map((n) => {
        const folded = view.folded.includes(n.id),
          status = nodeStatus(n);
        return `<div class="node ${n === chosen ? 'selected' : route.includes(n) ? 'path' : ''} ${n === root ? 'root' : ''}" data-node="${esc(n.id)}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px">
  <button class="card" data-do="select" data-id="${esc(n.id)}" aria-pressed="${n === chosen}" title="${esc(n.id + ' · ' + n.title + ' — ' + status.text)}">
  <span class="type"><small>${esc(n.id)}</small> · ${labels[n.depth].toLowerCase()}${n.depth === 3 ? `<span class="dot ${status.cls}"></span>` : ''}</span>
  <span class="name">${esc(n.title)}</span></button>
  ${n.depth ? '<i class="port"></i>' : ''}
  ${n.children.length ? `<button class="fold ${folded ? 'closed' : ''}" data-id="${esc(n.id)}" data-do="fold" aria-expanded="${!folded}" title="${folded ? 'Раскрыть' : 'Свернуть'} ветвь">${folded ? '+' + n.children.length : '−'}</button>` : ''}
  <button type="button" class="link-handle" data-id="${esc(n.id)}" title="Потяните за кружок к другому блоку, чтобы создать связь" aria-label="Создать связь от узла ${esc(n.id)}"></button></div>`;
      })
      .join('') + zunHtml();
  edges();
  $('trail').innerHTML = route
    .map((n, i) => btn('jump', i === 3 && n.id.length < 9 ? n.id : n.title, n.id, ''))
    .join('›');
}
function edgePath(from, to) {
  const sx = from.x + from.w,
    sy = from.y + from.h / 2,
    tx = to.x,
    ty = to.y + to.h / 2,
    d = Math.max(40, Math.abs(tx - sx) * 0.45);
  return `M${sx} ${sy} C${sx + d} ${sy},${tx - d} ${ty},${tx} ${ty}`;
}
function edges() {
  const route = ancestors(chosen);
  const shown = new Set(visible.map((n) => n.id));
  const parts = [
    '<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>',
  ];
  for (const n of visible) {
    if (!n.parent_id || !shown.has(n.parent_id)) continue;
    const p = nodes.get(n.parent_id);
    if (!p) continue;
    const x = p.x + p.w,
      y = p.y + p.h / 2,
      t = n.y + n.h / 2,
      d = Math.max(26, (n.x - x) * 0.55);
    parts.push(
      `<path class="tree ${route.includes(n) ? 'lit' : ''}" d="M${x} ${y} C${x + d} ${y},${n.x - d} ${t},${n.x} ${t}"/>`,
    );
  }
  if (reparentPreview) {
    const p = nodes.get(reparentPreview.from),
      c = nodes.get(reparentPreview.to);
    if (p && c) {
      const x = p.x + p.w,
        y = p.y + p.h / 2,
        t = c.y + c.h / 2,
        d = Math.max(26, (c.x - x) * 0.55);
      parts.push(
        `<path class="tree preview" d="M${x} ${y} C${x + d} ${y},${c.x - d} ${t},${c.x} ${t}"/>`,
      );
    }
  }
  for (const c of arr(data.connections)) {
    const a = nodes.get(c.from),
      b = nodes.get(c.to);
    if (!a || !b || !shown.has(a.id) || !shown.has(b.id)) continue;
    const d = edgePath(a, b);
    const hot = a === chosen || b === chosen;
    const sx = a.x + a.w, sy = a.y + a.h / 2, tx = b.x, ty = b.y + b.h / 2;
    const mx = (sx + tx) / 2, my = (sy + ty) / 2;
    parts.push(
      `<g class="link-group"><path class="link ${hot ? 'lit' : ''}" marker-end="url(#arrow)" d="${d}"/><path class="link-hit" data-link="${esc(c.id)}" d="${d}"><title>Связь ${esc(a.title)} → ${esc(b.title)}. Нажмите, чтобы удалить.</title></path><g class="link-del" data-link="${esc(c.id)}"><circle cx="${mx}" cy="${my}" r="10"/><text x="${mx}" y="${my}">×</text><title>Удалить связь</title></g></g>`,
    );
  }
  for (const p of zunPlacements()) parts.push(`<path class="zun-link" d="${edgePath(p.action, p)}"/>`);
  if (linkDrag) {
    const a = linkDrag.from,
      sx = a.x + a.w,
      sy = a.y + a.h / 2,
      tx = linkDrag.wx,
      ty = linkDrag.wy,
      d = Math.max(30, Math.abs(tx - sx) * 0.45);
    parts.push(`<path class="link temp" d="M${sx} ${sy} C${sx + d} ${sy},${tx - d} ${ty},${tx} ${ty}"/>`);
  }
  $('edges').innerHTML = parts.join('');
}
$('edges').addEventListener('click', (e) => {
  const hit = e.target.closest?.('[data-link]');
  if (!hit) return;
  e.stopPropagation();
  removeConnection(hit.dataset.link);
});
function removeConnection(id) {
  const before = arr(data.connections).length;
  data.connections = arr(data.connections).filter((c) => c.id !== id);
  if (data.connections.length === before) return;
  data.edit_kind = 'edited';
  dirty = true;
  edges();
  inspect();
  remember();
  toast('Связь удалена');
}
function transform() {
  scene.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
  $('percent').textContent = Math.round(view.z * 100) + '%';
}
function fit() {
  const w = stage.clientWidth,
    h = stage.clientHeight;
  const zs = zunPlacements();
  const l = Math.min(...visible.map((n) => n.x), ...zs.map((p) => p.x), 0),
    r = Math.max(...visible.map((n) => n.x + n.w), ...zs.map((p) => p.x + p.w), 953);
  const t = Math.min(...visible.map((n) => n.y), ...zs.map((p) => p.y), 0) - 40,
    b = Math.max(...visible.map((n) => n.y + n.h), ...zs.map((p) => p.y + p.h));
  const sr = stage.getBoundingClientRect();
  const palette = document.body.dataset.tab === 'map' ? $('palette') : null;
  const paletteBottom = palette ? palette.getBoundingClientRect().bottom - sr.top + 14 : 0;
  const bottomBar = document.querySelector('.bottom');
  const bottomTop = bottomBar ? bottomBar.getBoundingClientRect().top - sr.top - 10 : h;
  const pad = Math.max(w < 710 ? 140 : h < 687 ? 94 : 116, paletteBottom),
    foot = Math.max(w < 710 ? 125 : h < 687 ? 108 : 135, h - bottomTop);
  view.z = Math.max(0.08, Math.min(1.15, (w * 0.935) / (r - l), (h - pad - foot) / (b - t)));
  view.x = (w - (r + l) * view.z) / 2;
  view.y = (h + pad - foot - (b + t) * view.z) / 2;
  view.w = w;
  view.h = h;
  transform();
  remember();
}
function center() {
  view.x = stage.clientWidth / 2 - (chosen.x + chosen.w / 2) * view.z;
  view.y = stage.clientHeight / 2 - (chosen.y + chosen.h / 2) * view.z;
  transform();
  remember();
}
function zoom(z, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
  z = Math.max(0.08, Math.min(z, 2.6));
  view.x = x - ((x - view.x) * z) / view.z;
  view.y = y - ((y - view.y) * z) / view.z;
  view.z = z;
  transform();
  remember();
}
function select(id, focus = false) {
  if (!nodes.has(id)) return;
  chosen = nodes.get(id);
  reveal();
  layout();
  inspect();
  remember();
  $('matches').hidden = true;
  $('search').value = '';
  if (focus && view.z < 0.72) view.z = 0.9;
  if (!small.matches || !focus) document.body.classList.remove('hide');
  else document.body.classList.add('hide');
  if (focus) center();
}
function fold(id) {
  const n = nodes.get(id);
  if (view.folded.includes(id)) view.folded = view.folded.filter((v) => v !== id);
  else {
    view.folded.push(id);
    if (ancestors(chosen).includes(n)) {
      chosen = n;
      inspect();
    }
  }
  layout();
  fit();
}
stage.onwheel = (e) => {
  e.preventDefault();
  const r = stage.getBoundingClientRect();
  zoom(view.z * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
};
let dragged = false;
stage.onpointerdown = (e) => {
  if (e.button !== 0 || e.target.closest('.fold') || e.target.closest('.link-handle') || !e.isPrimary)
    return;
  dragged = false;
  const zc = e.target.closest?.('.zun-node');
  if (zc) {
    const p = zunPlacements().find((v) => v.link.id === zc.dataset.zun);
    if (!p) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, n: null, zn: p.link.id, x0: p.x, y0: p.y, card: zc };
    return;
  }
  const card = e.target.closest('.card'),
    n = card && nodes.get(card.dataset.id);
  drag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    n,
    x0: n ? n.x : view.x,
    y0: n ? n.y : view.y,
    card,
    shift: new Map(view.offsets).get(n?.id) || [0, 0],
  };
};
stage.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (!dragged && Math.hypot(dx, dy) < 4) return;
  dragged = true;
  stage.setPointerCapture(e.pointerId);
  if (drag.zn) {
    const p = zunPlacements().find((v) => v.link.id === drag.zn);
    if (!p) return;
    p.x = drag.x0 + dx / view.z;
    p.y = drag.y0 + dy / view.z;
    (data.zun_positions ??= {})[drag.zn] = { x: p.x, y: p.y };
    (view.zunPositions ??= {})[drag.zn] = { x: p.x, y: p.y };
    Object.assign(drag.card.style, { left: p.x + 'px', top: p.y + 'px' });
    edges();
    return;
  }
  const n = drag.n;
  if (n) {
    n.x = drag.x0 + dx / view.z;
    n.y = drag.y0 + dy / view.z;
    Object.assign(drag.card.parentElement.style, { left: n.x + 'px', top: n.y + 'px' });
    updateReparentPreview(e, n);
    edges();
  } else {
    view.x = drag.x0 + dx;
    view.y = drag.y0 + dy;
    transform();
  }
};
window.addEventListener('pointerup', finishDrag);
window.addEventListener('pointercancel', finishDrag);
function cardAtPoint(x, y, ignore) {
  const host = ignore ? ignore.closest('.node') || ignore : null;
  if (host) host.style.pointerEvents = 'none';
  const under = document.elementFromPoint(x, y)?.closest('.card');
  if (host) host.style.pointerEvents = '';
  return under ? nodes.get(under.dataset.id) : null;
}
function pinPositions() {
  data.positions ??= {};
  view.positions ??= {};
  for (const n of visible) {
    if (!data.positions[n.id] && !view.positions[n.id]) {
      const pos = { x: n.x, y: n.y };
      data.positions[n.id] = pos;
      view.positions[n.id] = { ...pos };
    }
  }
}
function worldPoint(clientX, clientY) {
  const r = stage.getBoundingClientRect();
  return { x: (clientX - r.left - view.x) / view.z, y: (clientY - r.top - view.y) / view.z };
}
function nearestNodeAtDepth(depth, x, y) {
  let best = null,
    score = Infinity;
  for (const n of nodes.values()) {
    if (n.depth !== depth || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
    const d = (n.x + n.w / 2 - x) ** 2 + (n.y + n.h / 2 - y) ** 2;
    if (d < score) {
      score = d;
      best = n;
    }
  }
  return best;
}
function nodeEl(id) {
  return [...document.querySelectorAll('#nodes .node')].find((el) => el.dataset.node === id) || null;
}
function validReparentTarget(n, target) {
  return Boolean(
    target &&
      n &&
      n.depth > 0 &&
      target.depth === n.depth - 1 &&
      target.id !== n.id &&
      (!ancestors(n).includes(target) || target.id === n.parent_id),
  );
}
function clearReparentMarks() {
  document
    .querySelectorAll('#nodes .node')
    .forEach((el) => el.classList.remove('canParent', 'dropTarget', 'dropInvalid'));
  reparentPreview = null;
  dropCandidate = null;
  dropInvalid = null;
}
function updateReparentPreview(e, n) {
  clearReparentMarks();
  if (!n || n.depth === 0) return;
  for (const candidate of visible) {
    if (candidate.depth === n.depth - 1 && (!ancestors(n).includes(candidate) || candidate.id === n.parent_id))
      nodeEl(candidate.id)?.classList.add('canParent');
  }
  const target = cardAtPoint(e.clientX, e.clientY, drag.card);
  if (!target) return;
  if (validReparentTarget(n, target)) {
    nodeEl(target.id)?.classList.add('dropTarget');
    dropCandidate = target.id;
    reparentPreview = { from: target.id, to: n.id };
  } else {
    nodeEl(target.id)?.classList.add('dropInvalid');
    dropInvalid = target.id;
  }
}
function invalidDropMessage(n, target) {
  if (target.id === n.id) return 'Нельзя перенести узел внутрь самого себя.';
  if (ancestors(n).includes(target)) return 'Нельзя вложить узел в его собственный потомок.';
  const need = n.depth > 0 ? labels[n.depth - 1] : '—';
  return `Нельзя вложить ${labels[n.depth].toLowerCase()} «${n.title}» в ${labels[target.depth].toLowerCase()}: нужен родитель уровня «${need}».`;
}
function reparentNode(n, target, position = null) {
  const raw = data.nodes.find((x) => x.id === n.id);
  if (!raw || !target || target.id === n.id || !validReparentTarget(n, target)) return false;
  lastStructuralUndo = {
    nodes: JSON.parse(JSON.stringify(data.nodes)),
    positions: JSON.parse(JSON.stringify(data.positions || {})),
    viewPositions: JSON.parse(JSON.stringify(view.positions || {})),
    selected: chosen.id,
  };
  pinPositions();
  data.positions[n.id] = { x: n.x, y: n.y };
  view.positions[n.id] = { x: n.x, y: n.y };
  view.offsets = [];
  const oldParent = nodes.get(raw.parent_id);
  if (oldParent) oldParent.children = oldParent.children.filter((c) => c.id !== n.id);
  raw.parent_id = target.id;
  const oldIndex = data.nodes.findIndex((x) => x.id === n.id);
  if (oldIndex >= 0) data.nodes.splice(oldIndex, 1);
  const siblings = data.nodes.filter((x) => x.parent_id === target.id);
  let insertAt = data.nodes.length;
  if (position !== null && position !== undefined && !Number.isNaN(Number(position))) {
    const pos = Math.max(0, Math.min(siblings.length, Number(position)));
    if (pos < siblings.length) insertAt = data.nodes.findIndex((x) => x.id === siblings[pos].id);
  } else if (siblings.length) {
    insertAt = data.nodes.findIndex((x) => x.id === siblings[siblings.length - 1].id) + 1;
  }
  data.nodes.splice(insertAt, 0, raw);
  n.parent_id = target.id;
  if (!target.children.some((c) => c.id === n.id)) target.children.push(n);
  const order = new Map(data.nodes.map((x, i) => [x.id, i]));
  for (const p of nodes.values()) p.children.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  view.folded = view.folded.filter((id) => id !== target.id);
  data.edit_kind = 'edited';
  dirty = true;
  chosen = nodes.get(n.id) || n;
  layout();
  inspect();
  remember();
  return true;
}
function undoMove() {
  if (!lastStructuralUndo) {
    toast('Нет переноса для отмены');
    return;
  }
  const u = lastStructuralUndo;
  const selected = chosen.id;
  const restored = normalize({
    ...data,
    nodes: JSON.parse(JSON.stringify(u.nodes)),
    positions: JSON.parse(JSON.stringify(u.positions)),
  });
  data = restored.map;
  nodes = restored.index;
  root = restored.top;
  view.positions = JSON.parse(JSON.stringify(u.viewPositions || {}));
  view.offsets = [];
  chosen = nodes.get(selected) || nodes.get(u.selected) || root;
  lastStructuralUndo = null;
  data.edit_kind = 'edited';
  dirty = true;
  reveal();
  layout();
  inspect();
  remember();
  toast('Перенос отменён');
}
function finishDrag(e) {
  if (linkDrag) {
    finishLink(e);
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.zn) { drag = null; edges(); remember(); return; }
  if (!dragged) { drag = null; return; }
  const n = drag.n;
  if (dragged && n) {
    const target = cardAtPoint(e.clientX, e.clientY, drag.card);
    clearReparentMarks();
    if (target && n.depth > 0) {
      if (validReparentTarget(n, target)) {
        reparentNode(n, target);
        drag = null;
        toast(`«${n.title}» перенесён в «${target.title}». Отменить перенос можно кнопкой «Отменить перенос» в инспекторе.`);
        return;
      }
      n.x = drag.x0;
      n.y = drag.y0;
      layout();
      inspect();
      remember();
      drag = null;
      toast(invalidDropMessage(n, target));
      return;
    }
    pinPositions();
    data.positions[n.id] = { x: n.x, y: n.y };
    view.positions[n.id] = { x: n.x, y: n.y };
    view.offsets = [];
  } else {
    clearReparentMarks();
  }
  edges();
  drag = null;
  remember();
}
function finishLink(e) {
  if (!linkDrag || e.pointerId !== linkDrag.id) return;
  const { from, target } = linkDrag;
  linkDrag = null;
  document.body.classList.remove('linking');
  document.querySelectorAll('.node.link-target').forEach((el) => el.classList.remove('link-target'));
  if (target && target.id !== from.id) {
    data.connections ??= [];
    if (!data.connections.some((c) => c.from === from.id && c.to === target.id)) {
      data.connections.push({
        id: 'c-' + crypto.randomUUID().slice(0, 8),
        from: from.id,
        to: target.id,
        origin: 'manual',
      });
      data.edit_kind = 'edited';
      dirty = true;
      toast(`Связь: «${from.title}» → «${target.title}»`);
    } else toast('Такая связь уже есть');
  }
  edges();
  inspect();
  remember();
}
stage.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest?.('.link-handle');
  if (!handle || e.button !== 0 || !e.isPrimary) return;
  const n = nodes.get(handle.dataset.id);
  if (!n) return;
  e.preventDefault();
  e.stopPropagation();
  dragged = false;
  const p = worldPoint(e.clientX, e.clientY);
  linkDrag = { id: e.pointerId, from: n, target: null, wx: p.x, wy: p.y };
  document.body.classList.add('linking');
  try {
    stage.setPointerCapture(e.pointerId);
  } catch {}
  edges();
});
stage.addEventListener('pointermove', (e) => {
  if (!linkDrag || e.pointerId !== linkDrag.id) return;
  const p = worldPoint(e.clientX, e.clientY);
  linkDrag.wx = p.x;
  linkDrag.wy = p.y;
  const over = cardAtPoint(e.clientX, e.clientY, null);
  const target = over && over.id !== linkDrag.from.id ? over : null;
  if (linkDrag.target?.id !== target?.id) {
    linkDrag.target = target;
    document.querySelectorAll('.node.link-target').forEach((el) => el.classList.remove('link-target'));
    if (target) {
      const el = [...document.querySelectorAll('.node')].find((v) => v.dataset.node === target.id);
      el?.classList.add('link-target');
    }
  }
  edges();
});
let pendingBlock = null;
function validParentFor(kind, targetId) {
  if (kind === 'zun') {
    const t = targetId ? nodes.get(targetId) : null;
    if (t && t.depth === 3) return t;
    if (chosen.depth === 3) return chosen;
    return [...nodes.values()].find((n) => n.depth === 3) || null;
  }
  const depth = kinds.indexOf(kind) - 1;
  if (depth < 0) return null;
  const t = targetId ? nodes.get(targetId) : null;
  if (t && t.depth === depth) return t;
  let n = chosen;
  while (n && n.depth > depth) n = nodes.get(n.parent_id);
  if (n && n.depth === depth) return n;
  return [...nodes.values()].find((x) => x.depth === depth) || null;
}
function openBlockForm(kind, targetId, point = null) {
  if (kind === 'zun') {
    let action = targetId ? nodes.get(targetId) : null;
    if (!action || action.depth !== 3)
      action = point ? nearestNodeAtDepth(3, point.x, point.y) : validParentFor('zun', targetId);
    if (!action) {
      modal(
        'Сначала добавьте действие',
        '<p>ЗУН привязываются к действию. Сейчас в карте нет действий — создайте действие, и оно появится на холсте вместе с будущей ячейкой ЗУН.</p>' +
          btn('block:action', 'Добавить действие', '', 'primary'),
      );
      return;
    }
    addZ(action.id);
    return;
  }
  if (kind === 'profession' || !kinds.includes(kind)) return;
  const needDepth = kinds.indexOf(kind) - 1;
  let parent = targetId ? nodes.get(targetId) : null;
  if (!parent || parent.depth !== needDepth)
    parent = point ? nearestNodeAtDepth(needDepth, point.x, point.y) : null;
  if (!parent) parent = validParentFor(kind, targetId);
  if (!parent) {
    const need = kind === 'function' ? 'профессию' : kind === 'task' ? 'функцию' : 'задачу';
    toast(`Сначала добавьте ${need}, чтобы добавить новый блок`);
    return;
  }
  pendingBlock = { kind, parent_id: parent.id, point };
  const label = labels[kinds.indexOf(kind)];
  const hint =
    kind === 'function'
      ? 'Например: Разрабатывать API'
      : kind === 'task'
        ? 'Например: Проверить работу сервиса'
        : 'Например: Сверить ответ API с контрактом';
  modal(
    `Новый блок · ${label}`,
    `<p class="muted">Блок появится на холсте в точке, куда вы его перетащили. Для структуры карты родитель: <b>${esc(parent.title)}</b> (${esc(labels[parent.depth])}). Связи с любыми другими блоками проводите за кружок на правом краю карточки.</p>
  <label>Название<textarea id="nodeName" placeholder="${esc(hint)}"></textarea></label>
  <label>Контекст<textarea id="nodeContext" placeholder="Где и когда выполняется"></textarea></label>
  <label>Ожидаемый результат<input id="nodeResult" placeholder="Что должно получиться"></label>
  ${btn('createBlock', 'Добавить в карту', '', 'primary')}`,
  );
  setTimeout(() => $('nodeName')?.focus(), 0);
}
function createBlock() {
  if (!pendingBlock) throw Error('Не выбран родитель.');
  const { kind, parent_id, point } = pendingBlock;
  const title = $('nodeName').value.trim();
  if (!title) throw Error('Укажите название блока.');
  const parent = nodes.get(parent_id);
  if (!parent || parent.depth !== kinds.indexOf(kind) - 1)
    throw Error('Родитель не подходит для этого типа блока.');
  const depth = kinds.indexOf(kind),
    w = [170, 200, 219, 232][depth],
    h = 88;
  let pos;
  if (point) pos = { x: point.x - w / 2, y: point.y - h / 2 };
  else {
    const r = stage.getBoundingClientRect();
    const center = worldPoint(r.left + r.width / 2, r.top + r.height / 2);
    const shift = (nodes.size % 5) * 26;
    pos = { x: center.x - w / 2 + shift, y: center.y - h / 2 + (nodes.size % 4) * 24 };
  }
  pinPositions();
  const id = 'u-' + crypto.randomUUID().slice(0, 8);
  const n = {
    id,
    parent_id,
    title,
    kind,
    context: $('nodeContext').value.trim(),
    expected_result: $('nodeResult').value.trim(),
    operationality: 'uncertain',
    review_status: 'needs_evidence',
    origin: 'manual',
  };
  data.nodes.push(n);
  nodes.set(id, { ...n, depth, children: [] });
  parent.children.push(nodes.get(id));
  data.positions ??= {};
  data.positions[id] = pos;
  view.positions ??= {};
  view.positions[id] = { ...pos };
  view.folded = arr(view.folded).filter((x) => x !== parent.id);
  pendingBlock = null;
  data.edit_kind = 'edited';
  dirty = true;
  view.branch = null;
  $('dialog').close();
  layout();
  select(id);
  toast(`Добавлено: ${title}`);
}
let paletteBlock = null;
function clearDropMarks() {
  document.querySelectorAll('.node.dropTarget,.node.dropInvalid').forEach((el) => el.classList.remove('dropTarget', 'dropInvalid'));
}
document.querySelectorAll('.palette-item').forEach((el) => {
  el.addEventListener('dragstart', (e) => {
    paletteBlock = el.dataset.block;
    el.classList.add('dragging');
    document.body.classList.add('palette-drag');
    e.dataTransfer.setData('text/plain', paletteBlock);
    e.dataTransfer.effectAllowed = 'copy';
  });
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging');
    document.body.classList.remove('palette-drag');
    paletteBlock = null;
    clearDropMarks();
  });
  el.addEventListener('click', () => openBlockForm(el.dataset.block, chosen?.id));
});
$('canvas').addEventListener('dragover', (e) => {
  if (!paletteBlock || document.body.dataset.tab !== 'map') return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  clearDropMarks();
  const holder = e.target.closest?.('.node');
  if (!holder) return;
  const id = holder.querySelector('.card')?.dataset.id;
  const want = paletteBlock === 'zun' ? 3 : kinds.indexOf(paletteBlock) - 1;
  if (id && nodes.get(id)?.depth === want) holder.classList.add('dropTarget');
});
$('canvas').addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) clearDropMarks();
});
$('canvas').addEventListener('drop', (e) => {
  if (!paletteBlock) return;
  e.preventDefault();
  const block = paletteBlock;
  const id = e.target.closest?.('.node')?.querySelector('.card')?.dataset.id || null;
  const point = worldPoint(e.clientX, e.clientY);
  paletteBlock = null;
  document.body.classList.remove('palette-drag');
  clearDropMarks();
  try {
    openBlockForm(block, id, point);
  } catch (err) {
    fail(err);
  }
});
stage.addEventListener(
  'click',
  (e) => {
    if (dragged && e.detail) {
      e.stopPropagation();
      dragged = false;
    }
  },
  true,
);
function search() {
  const q = $('search').value.trim().toLowerCase();
  const found = [...nodes.values()].filter((n) => (n.id + ' ' + n.title).toLowerCase().includes(q));
  $('matches').innerHTML =
    found
      .map(
        (n) =>
          `<button data-do="jump" data-id="${esc(n.id)}"><small>${labels[n.depth]} · ${esc(n.id)}</small>${esc(n.title)}</button>`,
      )
      .join('') || 'Узлы не найдены';
  $('matches').hidden = false;
}
$('search').oninput = search;
$('search').onfocus = search;
document.addEventListener('keydown', (e) => {
  if (!$('workspace').hidden || $('dialog').open || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') {
    $('matches').hidden = true;
    $('search').blur();
    return;
  }
  if (e.target === $('search')) {
    if (e.key === 'Enter') $('matches').querySelector('button')?.click();
    if (e.key === 'ArrowDown') $('matches').querySelector('button')?.focus();
    return;
  }
  if (e.key === '/') {
    e.preventDefault();
    $('search').focus();
  }
  if (['+', '='].includes(e.key)) zoom(view.z + 0.1);
  if (e.key === '-') zoom(view.z - 0.1);
  if (e.key === '0') overview();
  if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    view.x += { ArrowRight: -48, ArrowLeft: 48 }[e.key] || 0;
    view.y += { ArrowUp: 48, ArrowDown: -48 }[e.key] || 0;
    transform();
    remember();
  }
});
small.addEventListener('change', () => {
  document.body.classList.toggle('hide', small.matches);
  if (view && $('workspace').hidden) fit();
});
window.addEventListener('resize', () => {
  if (!view || !$('workspace').hidden) return;
  fit();
  if (stage.clientWidth < 710) {
    view.z = 0.86;
    center();
  }
});
window.addEventListener('pagehide', remember);

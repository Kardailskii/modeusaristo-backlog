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
let data, nodes, root, chosen, view, key, visible, activeMapId, toastTimer, drag;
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
  const previous = same
    ? ancestors(chosen)
        .reverse()
        .find((n) => index.has(n.id))
    : null;
  remember();
  dirty = false;
  data = map;
  nodes = index;
  root = top;
  activeMapId = mapId;
  key = 'modeus:layout3:' + JSON.stringify([map.research_id || root.title, map.snapshot_id, map.version]);
  const saved = readLocal(key);
  view = saved || { z: 1, x: 0, y: 0, folded: [], offsets: [], expanded: [] };
  const all = [...nodes.values()];
  chosen =
    nodes.get(view.selected) ||
    nodes.get(previous?.id) ||
    all.find((n) => n.depth === 3 && links(n.id).length) ||
    all.find((n) => n.depth === 3) ||
    root;
  if (!saved && chosen.depth === 3 && all.filter((n) => !n.children.length).length > 7)
    view.branch = chosen.parent_id;
  if (view.branch && !nodes.has(view.branch)) view.branch = null;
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
  if (!saved && view.z < 0.64) {
    view.z = Math.min(1, Math.max(0.82, (stage.clientWidth * 0.93) / 953));
    center();
    if (stage.clientWidth >= 800) {
      view.x = (stage.clientWidth - 953 * view.z) / 2;
      const lower = Math.max(...visible.map((n) => n.y + n.h));
      view.y = Math.min(150, Math.max(view.y, stage.clientHeight - 135 - lower * view.z));
      transform();
      remember();
    }
  }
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
      n.y = cursor;
      cursor += 110;
    }
  }
  visit(root);
  $('scope').innerHTML = view.branch
    ? btn('overview', 'Ветвь · ' + visible.length + ' из ' + nodes.size + ' · Показать все', '', 'chip')
    : 'Узлов ' + nodes.size;
  for (const n of visible) {
    const [dx, dy] = shifts.get(n.id) || [0, 0];
    n.x += dx;
    n.y += dy;
  }
  draw();
}
function draw() {
  const route = ancestors(chosen);
  $('nodes').innerHTML =
    visible
      .map((n) => {
        const folded = view.folded.includes(n.id),
          status = nodeStatus(n);
        return `<div class="node ${n === chosen ? 'selected' : route.includes(n) ? 'path' : ''} ${n === root ? 'root' : ''}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px">
  <button class="card" data-do="select" data-id="${esc(n.id)}" aria-pressed="${n === chosen}" title="${esc(n.id + ' · ' + n.title + ' — ' + status.text)}">
  <span class="type"><small>${esc(n.id)}</small> · ${labels[n.depth].toLowerCase()}${n.depth === 3 ? `<span class="dot ${status.cls}"></span>` : ''}</span>
  <span class="name">${esc(n.title)}</span></button>
  ${n.depth ? '<i class="port"></i>' : ''}
  ${n.children.length ? `<i class="port out"></i><button class="fold ${folded ? 'closed' : ''}" data-id="${esc(n.id)}" data-do="fold" aria-expanded="${!folded}" title="${folded ? 'Раскрыть' : 'Свернуть'} ветвь">${folded ? '+' + n.children.length : '−'}</button>` : ''}</div>`;
      })
      .join('');
  edges();
  $('trail').innerHTML = route
    .map((n, i) => btn('jump', i === 3 && n.id.length < 9 ? n.id : n.title, n.id, ''))
    .join('›');
}
function edges() {
  const route = ancestors(chosen);
  $('edges').innerHTML = visible
    .slice(1)
    .map((n) => {
      const p = nodes.get(n.parent_id),
        x = p.x + p.w,
        y = p.y + p.h / 2,
        t = n.y + n.h / 2,
        d = Math.max(26, (n.x - x) * 0.55);
      return `<path class="${route.includes(n) ? 'lit' : ''}" d="M${x} ${y} C${x + d} ${y},${n.x - d} ${t},${n.x} ${t}"/>`;
    })
    .join('');
}
function transform() {
  scene.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
  $('percent').textContent = Math.round(view.z * 100) + '%';
}
function fit() {
  const w = stage.clientWidth,
    h = stage.clientHeight;
  const l = Math.min(...visible.map((n) => n.x), 0),
    r = Math.max(...visible.map((n) => n.x + n.w), 953);
  const t = Math.min(...visible.map((n) => n.y), 0) - 40,
    b = Math.max(...visible.map((n) => n.y + n.h));
  const pad = w < 710 ? 140 : h < 687 ? 94 : 116,
    foot = w < 710 ? 125 : h < 687 ? 108 : 135;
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
  if (e.button !== 0 || e.target.closest('.fold') || !e.isPrimary) return;
  dragged = false;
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
  const n = drag.n;
  if (n) {
    n.x = drag.x0 + dx / view.z;
    n.y = drag.y0 + dy / view.z;
    Object.assign(drag.card.parentElement.style, { left: n.x + 'px', top: n.y + 'px' });
    edges();
  } else {
    view.x = drag.x0 + dx;
    view.y = drag.y0 + dy;
    transform();
  }
};
window.addEventListener('pointerup', finishDrag);
window.addEventListener('pointercancel', finishDrag);
function finishDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  if (dragged && drag.n) {
    const n = drag.n,
      offsets = new Map(view.offsets);
    offsets.set(n.id, [drag.shift[0] + n.x - drag.x0, drag.shift[1] + n.y - drag.y0]);
    view.offsets = [...offsets];
  }
  drag = null;
  remember();
}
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

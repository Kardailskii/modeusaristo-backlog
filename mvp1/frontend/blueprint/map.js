const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const arr = (x) => (Array.isArray(x) ? x : []);
const paths = {
  home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  arrow:'M4 12h16m-6-6 6 6-6 6',
  code:'M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  check:'M5 12l5 5L20 6',
  history:'M3 4v6h6 M3 10a9 9 0 1 1 2 8 M12 7v5l3 2',
  next:'m9 6 6 6-6 6',
  bars:'M5 19v-5m7 5V9m7 10V4',
  star:'m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z',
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
const edits = [];
function rememberEdit(label) {
  const { nodes, zun_items, action_zun_links } = data;
  edits.push({
    label,
    dirty,
    selected: chosen.id,
    offsets: view.offsets,
    content: structuredClone({ nodes, zun_items, action_zun_links }),
  });
  if (edits.length > 20) edits.shift();
}
function markDirty(value = true) {
  dirty = value;
  if (!value) edits.length = 0;
  $('undoMove').hidden = !edits.length;
  $('undoMove').textContent = 'Отменить ' + (edits.at(-1)?.label || 'правку');
  document.querySelector('[data-do=save]').classList.toggle('unsaved', value);
  document.querySelector('[data-do=save]').title = value ? 'Есть несохранённые изменения' : 'Сохранить карту';
}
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
  } else if (!$('workspace').hidden) {
    $('problem').textContent = error.message;
    $('problem').hidden = false;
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
  screenPage('map');
  const same =
    data?.research_id && data.research_id === map.research_id && data.snapshot_id === map.snapshot_id;
  const previous = same
    ? ancestors(chosen)
        .reverse()
        .find((n) => index.has(n.id))
    : null;
  remember();
  markDirty(false);
  data = map;
  nodes = index;
  root = top;
  activeMapId = mapId;
  key = 'modeus:layout3:' + JSON.stringify([map.research_id || root.title, map.snapshot_id, map.version]);
  let saved = readLocal(key);
  if (
    saved &&
    (!['folded', 'offsets', 'expanded'].every((k) => Array.isArray(saved[k])) ||
      ![saved.x, saved.y, saved.z].every(Number.isFinite) ||
      saved.z <= 0 ||
      saved.offsets.some(
        (pair) =>
          !Array.isArray(pair) ||
          !Array.isArray(pair[1]) ||
          pair[1].length !== 2 ||
          pair[1].some((v) => !Number.isFinite(v) || Math.abs(v) > 100000),
      ))
  )
    saved = null;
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
  if (
    saved &&
    saved.w === stage.clientWidth &&
    saved.h === stage.clientHeight &&
    nodes.has(view.selected) &&
    [view.x, view.y, view.z].every(Number.isFinite) &&
    view.z > 0
  ) {
    keepInFrame();
  } else {
    fit();
    if (view.z < 0.64) {
      view.z = 0.86;
      center();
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
  const plus = document.querySelector('.plusNode');
  plus.title = addLabel(chosen) + ' (Insert)';
  plus.textContent = '＋ ' + addLabel(chosen).slice(9);
  const route = ancestors(chosen);
  $('nodes').innerHTML = visible
    .map((n) => {
      const folded = view.folded.includes(n.id),
        status = nodeStatus(n);
      return `<div class="node ${n === chosen ? 'selected' : route.includes(n) ? 'path' : ''} ${n === root ? 'root' : ''}" style="left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px">
  <button class="card" data-do="select" data-id="${esc(n.id)}" aria-pressed="${n === chosen}" title="${esc(n.id + ' · ' + n.title + ' — ' + status.text)}">
  <span class="type"><small>${esc(n.id)}</small> · ${labels[n.depth].toLowerCase()}${n.depth === 3 ? `<span class="dot ${status.cls}"></span>` : ''}</span>
  <span class="name">${esc(n.title)}</span></button>
  <button class="node-add" data-do="child" data-id="${esc(n.id)}" title="${addLabel(n)}" aria-label="${esc(addLabel(n) + ' · ' + n.title)}">+</button>
  ${n.depth ? '<i class="port"></i>' : ''}
  ${n.children.length ? `<i class="port out"></i><button class="fold ${folded ? 'closed' : ''}" data-id="${esc(n.id)}" data-do="fold" aria-expanded="${!folded}" title="${folded ? 'Раскрыть' : 'Свернуть'} ветвь">${folded ? '›' : '⌄'}</button>` : ''}</div>`;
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
      const preview = drag?.n === n && drag.target?.kind === 'function' && drag.target.id !== n.parent_id;
      const p = preview ? drag.target : nodes.get(n.parent_id),
        x = p.x + p.w,
        y = p.y + p.h / 2,
        t = n.y + n.h / 2,
        d = Math.max(26, (n.x - x) * 0.55);
      return `<path class="${preview ? 'preview' : route.includes(n) ? 'lit' : ''}" d="M${x} ${y} C${x + d} ${y},${n.x - d} ${t},${n.x} ${t}"/>`;
    })
    .join('');
}
function transform() {
  scene.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.z})`;
  $('percent').textContent = Math.round(view.z * 100) + '%';
}
// Camera coordinates are relative to the visible graph, never to the page.
function frame() {
  const { clientWidth: w, clientHeight: h } = stage;
  return { w, h, gap: Math.min(18, w * 0.04, h * 0.04) };
}
function commitView() {
  view.w = stage.clientWidth;
  view.h = stage.clientHeight;
  transform();
  remember();
}
function fit() {
  const { w, h, gap } = frame();
  if (!w || !h || !visible.length) return;
  const left = Math.min(...visible.map((n) => n.x)),
    right = Math.max(...visible.map((n) => n.x + n.w));
  const top = Math.min(...visible.map((n) => n.y)),
    bottom = Math.max(...visible.map((n) => n.y + n.h));
  view.z = Math.min(1.15, (w - 2 * gap) / (right - left), (h - 2 * gap) / (bottom - top));
  view.x = (w - (left + right) * view.z) / 2;
  view.y = (h - (top + bottom) * view.z) / 2;
  commitView();
}
function keepInFrame(focus = false) {
  const { w, h, gap } = frame();
  if (!w || !h || !chosen) return;
  const n = chosen;
  view.z = Math.min(view.z, (w - 2 * gap) / n.w, (h - 2 * gap) / n.h);
  const position = (origin, at, size, limit) =>
    focus
      ? limit / 2 - (at + size / 2) * view.z
      : Math.max(gap - at * view.z, Math.min(origin, limit - gap - (at + size) * view.z));
  view.x = position(view.x, n.x, n.w, w);
  view.y = position(view.y, n.y, n.h, h);
  commitView();
}
function center() {
  keepInFrame(true);
}
function zoom(z, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
  const wheel = arguments.length > 1;
  z = Math.max(0.08, Math.min(z, 2.6));
  view.x = x - ((x - view.x) * z) / view.z;
  view.y = y - ((y - view.y) * z) / view.z;
  view.z = z;
  if (wheel) commitView();
  else keepInFrame();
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
  keepInFrame(focus);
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
  if (e.button !== 0 || e.target.closest('.fold,.node-add') || !e.isPrimary) return;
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
    if (n.kind === 'task') highlightFunctions(e);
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
  if (dragged && (e.type === 'pointercancel' || (drag.n?.kind === 'task' && drag.target))) {
    const { n, target, x0, y0 } = drag;
    drag = null;
    if (!n) {
      view.x = x0;
      view.y = y0;
      transform();
      return;
    }
    layout();
    if (e.type === 'pointercancel') return;
    if (target.kind !== 'function' || target.id === n.parent_id) {
      toast(target.id === n.parent_id ? 'Задача уже в этой функции' : 'Перенесите задачу на другую функцию');
    } else moveTask(n.id, target.id);
    return;
  }
  if (dragged && drag.n) {
    const n = drag.n,
      offsets = new Map(view.offsets);
    offsets.set(n.id, [drag.shift[0] + n.x - drag.x0, drag.shift[1] + n.y - drag.y0]);
    view.offsets = [...offsets];
  }
  if (dragged && drag.n === chosen) keepInFrame();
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
    if (drag) {
      finishDrag({ pointerId: drag.id, type: 'pointercancel' });
      return;
    }
    $('matches').hidden = true;
    $('search').blur();
    return;
  }
  if (e.target === $('search')) {
    if (e.key === 'Enter') $('matches').querySelector('button')?.click();
    if (e.key === 'ArrowDown') $('matches').querySelector('button')?.focus();
    return;
  }
  if (e.key === 'Insert' && !busy) {
    e.preventDefault();
    addNode();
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
small.addEventListener('change', () => document.body.classList.toggle('hide', small.matches));
new ResizeObserver(() => {
  if (!view || !stage.clientWidth || !stage.clientHeight) return;
  if (view.w === stage.clientWidth && view.h === stage.clientHeight) return;
  view.x += (stage.clientWidth - view.w) / 2;
  view.y += (stage.clientHeight - view.h) / 2;
  keepInFrame();
}).observe(stage);
window.addEventListener('pagehide', remember);

function highlightFunctions(e) {
  const card = drag.card.parentElement;
  card.classList.add('carrying');
  const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.node');
  drag.target = nodes.get(hit?.querySelector('.card')?.dataset.id);
  for (const el of $('nodes').children) {
    const n = nodes.get(el.querySelector('.card').dataset.id);
    const allowed = n.kind === 'function' && n.id !== drag.n.parent_id;
    el.classList.toggle('allowed', allowed);
    el.classList.toggle('receiving', allowed && hit === el);
    el.classList.toggle('denied', !allowed && hit === el);
  }
}
function moveTask(id, to) {
  const task = nodes.get(id);
  if (task?.kind !== 'task') return;
  const targets = root.children.filter((f) => f.id !== task.parent_id);
  if (!targets.length) {
    toast('Сначала добавьте другую функцию');
    return;
  }
  modal(
    'Перенести задачу',
    `${field('Сейчас', fullPath(task))}
 <label>Новая функция<select id="destination">${targets.map((f) => `<option value="${esc(f.id)}" ${f.id === to ? 'selected' : ''}>${esc(f.title)} · ${esc(f.id)}</option>`).join('')}</select></label>
 <div class="box" id="destinationPath"></div>
 <h3>Действия и связи сохранятся</h3>
 ${
   task.children
     .map((a) =>
       field(
         a.id + ' · ' + a.title,
         links(a.id)
           .map((l) => l.id + ' → ' + l.zun_id)
           .join(', ') || 'Нет связей ЗУН',
       ),
     )
     .join('') || '<p>У задачи пока нет действий</p>'
 }
 <div class="row">${btn('confirmMove', 'Перенести', id, 'primary')}${btn('close', 'Отмена')}</div>`,
  );
  const preview = () =>
    ($('destinationPath').textContent = fullPath(nodes.get($('destination').value)) + ' → ' + task.title);
  $('destination').onchange = preview;
  preview();
}
function confirmMove(id) {
  if (!$('dialog').open) return;
  const task = nodes.get(id),
    target = nodes.get($('destination').value);
  if (task?.kind !== 'task' || target?.kind !== 'function' || target.id === task.parent_id)
    throw Error('Выберите другую функцию.');
  const raw = data.nodes.find((n) => n.id === id);
  rememberEdit('перенос');
  edits.at(-1).selected = id;
  data.nodes.splice(data.nodes.indexOf(raw), 1);
  raw.parent_id = target.id;
  data.nodes.push(raw);
  view.offsets = view.offsets.filter(([key]) => key !== id);
  markDirty();
  $('dialog').close();
  rebuildTree(id);
  toast('Задача перенесена. Изменения ещё не сохранены.');
}
function rebuildTree(id) {
  const tree = normalize(data);
  nodes = tree.index;
  root = tree.top;
  view.branch = null;
  select(id, true);
}
function undoMove() {
  const entry = edits.pop();
  if (!entry) return;
  Object.assign(data, entry.content);
  view.offsets = entry.offsets;
  markDirty(entry.dirty);
  rebuildTree(entry.selected);
  toast('Изменение отменено');
}

let work = null,
  busy = false;
const recentKey = 'modeus:recent:v1';
const enc = encodeURIComponent;
const query = (path, params) => path + '?' + new URLSearchParams(params);
async function api(url, body) {
  if (offline) throw Error('Для доступа к API откройте /blueprint в запущенной сборке.');
  let res;
  try {
    res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(190000),
    });
  } catch (e) {
    throw Error(
      e.name === 'TimeoutError'
        ? 'Время ожидания истекло. Проверьте состояние сервиса.'
        : 'Нет связи с локальным API. Проверьте запуск сборки.',
    );
  }
  const result = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = result?.detail;
    if (res.status === 409 && url === '/api/maps')
      throw Error(
        'Конфликт версий. На сервере уже версия ' +
          msg.current_version +
          '. Ваши правки остались в этой вкладке. Скачайте JSON и откройте последнюю версию.',
      );
    if (url.endsWith('/compose')) throw Error('Ошибка сборщика · HTTP ' + res.status);
    throw Error(
      `${url.split('?')[0]} · ${res.status}. ${(typeof msg === 'string' ? msg : JSON.stringify(msg || 'Сервис недоступен')).slice(0, 350)}`,
    );
  }
  if (result === null) throw Error('Пустой ответ ' + url);
  return result;
}
const fileAction = () => btn('file', 'Открыть файл JSON', '', 'primary');
function openMenu() {
  const recent = arr(readLocal(recentKey));
  modal(
    'Открыть карту',
    `<p class="muted">Перетащите JSON на холст или выберите файл. Данные не отправляются при открытии.</p>
 <div class="row">${fileAction()}${btn('demo', 'Учебный пример')}</div>
 ${
   offline
     ? ''
     : `<h3>С сервера</h3><label>Идентификатор исследования или карты<input id="ref" placeholder="research-… или map-…" value="${esc(!isExample() ? data.research_id : '')}"></label>
 ${btn('lookup', 'Найти')}<div id="versions"></div><div id="library"></div>
 ${recent.length ? '<h3>Недавние карты</h3>' : ''}
 ${recent.map((r) => btn('remote', r.title + ' · v' + r.version + ' · ' + r.id, r.id, 'item')).join('')}`
 }`,
  );
  if (!offline)
    api('/api/researches')
      .then((rows) => {
        if ($('library'))
          $('library').innerHTML =
            '<h3>Сохранённые исследования</h3>' +
            rows
              .map((r) =>
                btn(
                  'remote',
                  r.profession + ' · ' + r.level + ' · v' + r.version + ' · ' + r.id,
                  r.map_id,
                  'item',
                ),
              )
              .join('');
      })
      .catch(() => {
        if ($('library'))
          $('library').textContent = 'Сервер недоступен. Откройте JSON или вернитесь к текущей карте.';
      });
}
function download(format = 'json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([format === 'json' ? JSON.stringify(data, null, 2) : markdown()], {
      type: format === 'json' ? 'application/json' : 'text/markdown;charset=utf-8',
    }),
  );
  a.download = `ModeusAristo-v${data.version}.${format}`;
  a.click();
  if (format === 'json' && (offline || isExample())) markDirty(false);
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  $('dialog').close();
}
function metadata() {
  modal(
    'О карте',
    `<h3>${esc(data.profession)}</h3>
 ${field('Версия', data.version)}${field('Исследование', data.research_id)}${field('Снимок исследования', data.snapshot_id)}
 ${field('Снимок Scout', data.scout_snapshot_id)}${field('Карта на сервере', activeMapId)}
 ${field('Происхождение', isExample() ? 'Учебные данные. Не использовать как подтверждённое исследование.' : data.interview?.mode === 'synthetic' ? 'Синтетическое интервью' : data.data_mode || 'Внешний файл')}
 ${field(
   'Вопросы методологу',
   arr(data.methodologist_questions)
     .map((q) => q?.question || q)
     .join('\n'),
 )}
 ${
   messages().length
     ? `<details><summary>Интервью · ${messages().length} реплик</summary>${messages()
         .map((m) => field(m.id + ' · ' + (m.speaker || m.role), m.text || m.content))
         .join('')}</details>`
     : ''
 }
 ${arr(data.sources).length ? `<details><summary>Источники · ${data.sources.length}</summary>${data.sources.map((s) => sourceCard(s, s.source_id || s.id, true)).join('')}</details>` : ''}`,
  );
}
function recent(id) {
  const list = arr(readLocal(recentKey)).filter((r) => r.id !== id);
  try {
    localStorage.setItem(
      recentKey,
      JSON.stringify([{ id, title: data.profession, version: data.version }, ...list].slice(0, 8)),
    );
  } catch {}
}
async function lookup(id) {
  if (!id) throw Error('Введите идентификатор.');
  if (id.startsWith('map-')) return remote(id);
  const ticket = ++opening;
  const items = await api(query('/api/maps', { research_id: id }));
  if (ticket !== opening || !$('versions')) return;
  $('versions').innerHTML =
    items
      .map((m) => btn('remote', `Версия ${m.version} · ${m.created_at}`, m.id ?? m.map_id, 'item'))
      .join('') || '<p>Сохранённых версий нет</p>';
}
let opening = 0;
const drafts = new Map();
const draftKey = (m) => JSON.stringify([m.research_id, m.snapshot_id, m.version]);
function keepDraft() {
  if (data?.research_id && work?.rid === data.research_id && work.ref?.snapshot_id === data.snapshot_id) {
    const draft = structuredClone(work);
    draft.running = null;
    draft.pending = null;
    drafts.set(draftKey(data), draft);
  }
}
function restoreWork(map) {
  const saved = drafts.get(draftKey(map));
  if (saved) return structuredClone(saved);
  if (!map.research_id || !map.snapshot_id || !map.scout_snapshot_id || !map.sources?.length) return null;
  const rows = [],
    msgs = arr(map.interview?.messages);
  for (let i = 0; i < msgs.length - 1; i++) {
    const q = msgs[i],
      a = msgs[i + 1];
    if (q.speaker !== 'interviewer') continue;
    const action = map.nodes.find(
      (n) => n.kind === 'action' && messageIds(n).includes(a.id) && a.text.includes(n.title),
    );
    rows.push({
      question: q.text,
      answer: a.text,
      mode: a.speaker === 'persona' ? 'synthetic' : 'manual',
      proof: { action: action?.title, ids: a.source_ids || [] },
    });
  }
  return {
    profession: map.profession,
    level: map.level || 'Junior',
    rid: map.research_id,
    ref: { research_id: map.research_id, snapshot_id: map.snapshot_id },
    corpus: { sources: map.sources, snapshot_id: map.scout_snapshot_id, profession: map.profession },
    lastVersion: map.version,
    rows,
    question: '',
    answer: '',
    mode: 'manual',
    persona: map.agent_profile || null,
    resultId: map.id,
  };
}
async function remote(id) {
  const token = ++opening;
  let pack;
  try {
    pack = await api('/api/maps/' + enc(id));
  } catch (e) {
    if (token !== opening) return;
    throw e;
  }
  if (token !== opening) return;
  if (pack.id !== id || (pack.profession && pack.map?.profession !== pack.profession))
    throw Error('Получена другая карта.');
  const m = normalize(pack).map;
  if (!m.sources?.length && m.research_id && m.snapshot_id) {
    try {
      const snap = await api(`/api/researches/${enc(m.research_id)}/snapshots/${enc(m.snapshot_id)}`);
      const payload = snap.sources;
      if (Array.isArray(payload?.sources)) {
        m.sources = payload.sources;
        m.scout_snapshot_id = payload.snapshot_id;
      }
    } catch {
      toast('Не удалось получить архив источников. Открыта только карта.');
    }
  }
  if (token !== opening) return;
  keepDraft();
  const next = restoreWork(m);
  load(m, id);
  work = next;
  lastProfile={profession:m.profession,level:m.level||'Junior'};
  selectedCorpus = null;
  $('content').replaceChildren();
  recent(id);
}
async function save() {
  if (offline || isExample() || !data.research_id || !data.snapshot_id) {
    modal(
      'Сохранить на устройстве',
      `<p>Для этой карты доступно сохранение в JSON. В файл войдут узлы, обоснования, реплики и ЗУН. Раскладка хранится в браузере.</p>${btn('json', 'Скачать JSON', '', 'primary')}`,
    );
    return;
  }
  modal('Сохранение версии', '<p>Проверяем снимок и доступные версии…</p>');
  const { research_id, snapshot_id } = data;
  const owner = await api('/api/researches/' + enc(research_id));
  if (owner.profession !== data.profession)
    throw Error('Профессия карты отличается от указанной в исследовании.');
  const snap = await api(`/api/researches/${enc(research_id)}/snapshots/${enc(snapshot_id)}`);
  if (snap.research_id !== research_id || (snap.id && snap.id !== snapshot_id))
    throw Error('Снимок не принадлежит исследованию.');
  if (
    data.scout_snapshot_id &&
    snap.sources?.snapshot_id &&
    data.scout_snapshot_id !== snap.sources.snapshot_id
  )
    throw Error('Снимок Scout не совпадает с сохранённым.');
  const version = data.version + 1;
  const map = { ...data, version };
  const saved = await api('/api/maps', {
    research_id,
    snapshot_id,
    expected_version: data.version,
    version,
    map,
  });
  const check = await api('/api/maps/' + enc(saved.map_id));
  if (
    check.id !== saved.map_id ||
    check.version !== version ||
    check.research_id !== research_id ||
    check.snapshot_id !== snapshot_id
  )
    throw Error('Сервер вернул другую версию карты.');
  const sorted = (v) =>
    JSON.stringify(v, (_, o) =>
      o && typeof o === 'object' && !Array.isArray(o)
        ? Object.fromEntries(
            Object.keys(o)
              .sort()
              .map((k) => [k, o[k]]),
          )
        : o,
    );
  if (sorted({ ...map, quality_review: check.map.quality_review }) !== sorted(check.map))
    throw Error('Записанная версия отличается от исходной. Сохраните локальную копию.');
  keepDraft();
  if (work?.rid === research_id && work.ref?.snapshot_id === snapshot_id) work.lastVersion = version;
  const oldView = view;
  load(check, saved.map_id);
  view = oldView;
  remember();
  layout();
  transform();
  inspect();
  recent(saved.map_id);
  toast('Сохранена версия ' + version + ' · ' + saved.map_id);
}
async function research(reset = false, collect = false) {
  if (offline) {
    modal(
      'Исследование',
      `<p>Для работы со Scout и агентами запустите <b>python run_mvp1.py</b> и откройте <a href="http://127.0.0.1:8000/blueprint" target="_blank" rel="noopener">локальный Blueprint</a>.</p><p>Здесь можно просматривать JSON, добавлять ЗУН и экспортировать карту.</p>${fileAction()}`,
    );
    return;
  }
  screenPage('research');
  $('content').innerHTML = '<p>Загружаем список профессий…</p>';
  const list = await api('/api/professions');
  const agentInfo = await api('/api/agents').catch(() => ({}));
  modeLabel =
    agentInfo.mode === 'extractive'
      ? 'Цитаты из источников'
      : agentInfo.mode === 'n8n'
        ? 'n8n'
        : 'Режим не определён';
  if (document.body.dataset.tab !== 'research') return;
  const professions = [...new Set([...list, 'Python Developer', 'Java Developer', 'Data Analyst'])];
  renderScout(professions);
  fetchCorpus(collect).catch(fail);
}
const profile = () => ({ profession: $('profession').value, level: $('level').value });
async function openAgents(useSelection = false) {
  const fromParser = document.body.dataset.tab === 'research' && $('profession');
  const fromHome = !!$('homeRole')&&document.body.dataset.tab==='home';
  const p = fromParser ? profile() : lastProfile;
  if (!useSelection && work && ((!fromParser&&!fromHome) || (work.profession === p.profession && work.level === p.level))) {
    interview();
    return;
  }
  screenPage('agents');
  const epoch = corpusEpoch;
  function showState(message, retry = false) {
    $('content').innerHTML = `<div class="pageHead"><h1>Агенты и интервью</h1></div>
      <section class="surface"><h2>${esc(p.profession)} · ${esc(p.level)}</h2>
      <p role="status">${esc(message)}</p>
      <div class="row">${offline ? '<a href="http://127.0.0.1:8000/blueprint">Открыть локальную сборку</a>' : btn('research', 'К источникам', '', 'primary')}
      ${retry ? btn('snapshot', 'Повторить') : ''}
      ${work ? btn('resumeInterview', 'Продолжить интервью · '+work.profession+' · '+work.level) : ''}</div></section>`;
  }
  if (offline) {
    showState('Для интервью запустите python run_mvp1.py и откройте серверную версию.');
    return;
  }
  showState('Загружаем источники для интервью…');
  try {
    const corpus = fromParser && selectedCorpus?.profession === p.profession
      ? selectedCorpus
      : await api(query('/scout/corpus', { profession: p.profession }));
    if (epoch !== corpusEpoch) return;
    if (!corpus.snapshot_id || !corpus.sources?.length) {
      showState('Для интервью пока нет источников. Запустите сбор в разделе «Источники» или выберите другую профессию.', true);
      return;
    }
    startInterview(p, corpus);
  } catch (error) {
    if (epoch === corpusEpoch) showState(error.message, true);
  }
}
function validateCorpus(p, corpus) {
  if (
    corpus.profession !== p.profession ||
    corpus.sources.some(
      (s) =>
        s.snapshot_id !== corpus.snapshot_id ||
        s.is_mock !== false ||
        s.provenance !== 'real' ||
        !s.source_version ||
        !s.source_id ||
        s.profession !== p.profession,
    )
  )
    throw Error('В корпусе есть неподтверждённые или чужие записи. Проверьте снимок Scout.');
}
function startInterview(p,corpus){
  validateCorpus(p,corpus);
  if (work && work.profession === p.profession && work.corpus.snapshot_id === corpus.snapshot_id && work.level === p.level) {
    interview();
    return;
  }
  if (
    work &&
    (work.rows.length || work.question || work.answer) &&
    !confirm(
      'Сменить исследование? Для сохранённых версий черновик останется в этой вкладке. Несобранный диалог будет сброшен.',
    )
  ) {
    interview();
    return;
  }
  keepDraft();
  work = { ...p, corpus, rows: [], question: '', answer: '', mode: 'manual', persona: null };
  interview();
}
function interview() {
  const w = work,
    sources = w.corpus.sources;
  const count = sources.filter((s) => s.source_type === 'vacancy').length;
  screenPage('agents');
  lastProfile = { profession: w.profession, level: w.level };
  $('content').innerHTML =
    agentHeader(w) +
    `<div class="surface"><div class="row between"><h3>${esc(w.profession)} · ${esc(w.level)}</h3>${btn('new', 'Сменить снимок', '', 'minor')}</div>
 <details><summary>Источники Scout · ${count} вакансий, ${sources.length - count} обсуждений</summary>
 ${field('Снимок', w.corpus.snapshot_id)}${field('Получен', w.corpus.captured_at)}
 ${sources.map((s) => sourceCard(s, s.source_id, true)).join('')}</details>
 <h3>Короткое интервью</h3>
 <p class="muted">Запишите ответ специалиста или запросите синтетический ответ. Данные интервью попадут в карту и её экспорт.</p>
 ${pairs(w)}
 <label>Вопрос<textarea id="question" placeholder="Как вы проверяете результат работы?">${esc(w.question)}</textarea></label>
 <label>Ответ<textarea id="answer" placeholder="Запишите слова специалиста">${esc(w.answer)}</textarea></label>
 <small id="origin">${esc(originLabel(w))}</small><div id="proofs">${proofButtons(w.proof?.ids)}</div>
 <div class="row">${btn('suggest', 'Предложить вопрос') + btn('respond', 'Ответить через Expert')}</div>
 <div class="row">${btn('more', 'Добавить реплику') + btn('compose', 'Собрать карту', '', 'primary')}</div>
 <p class="muted">После сборки выберите действие и добавьте ЗУН в инспекторе.</p></div></div>`;
  $('question').oninput = (e) => {
    w.question = e.target.value;
    w.askedBy = 'Ручной ввод';
    w.proof = null;
    $('proofs').replaceChildren();
    if (w.mode !== 'manual') {
      w.answer = '';
      $('answer').value = '';
      w.mode = 'manual';
      $('origin').textContent = 'Ручной ввод';
      w.edited = false;
    }
    updateSteps(w);
  };
  $('answer').oninput = (e) => {
    w.answer = e.target.value;
    w.proof = null;
    if (!w.answer.trim()) w.mode = 'manual';
    w.edited = w.mode !== 'manual';
    $('origin').textContent = originLabel(w);
    $('proofs').replaceChildren();
    updateSteps(w);
  };
}
function addRound(render = true) {
  const w = work;
  if (!w.question.trim() || !w.answer.trim()) throw Error('Для сборки нужны вопрос и ответ.');
  w.rows.push({
    question: w.question.trim(),
    answer: w.answer.trim(),
    mode: w.mode,
    edited: w.edited,
    askedBy: w.askedBy || 'Ручной ввод',
    proof: w.mode === 'manual' ? null : w.proof,
  });
  w.proof = null;
  w.edited = false;
  w.askedBy = null;
  w.question = '';
  w.answer = '';
  w.mode = 'manual';
  if(render)interview();
}
const transcript = (w) =>
  w.rows.flatMap((r, i) => [
    {
      speaker: 'interviewer',
      id: 'M' + (2 * i + 1),
      text: r.question,
      version: 1,
      is_mock: r.mode === 'mock',
    },
    {
      speaker: r.mode === 'manual' ? 'specialist' : 'persona',
      id: 'M' + (2 * i + 2),
      text: r.answer,
      source_ids: r.proof?.ids || [],
      version: 1,
      is_mock: r.mode === 'mock',
    },
  ]);
async function agent(answer,render=true) {
  const w = work;
  if (answer === true && !w.question.trim()) throw Error('Введите вопрос эксперту.');
  const history = transcript(w).map((m) => ({
    id: m.id,
    role: m.speaker === 'interviewer' ? 'user' : 'assistant',
    content: m.text,
  }));
  try {
    if (!w.persona || !w.facts || answer === 'persona') {
      startStage(w, 'Persona');
      const r = await api('/api/ai/persona', {
        profession: w.profession,
        ...(await reference(w)),
        scout_snapshot_id: w.corpus.snapshot_id,
      });
      if (
        !r.persona ||
        !Object.values(r.persona).some((v) => (Array.isArray(v) ? v.length : !!v)) ||
        !Array.isArray(r.facts)
      )
        throw Error('Persona вернула пустой профиль.');
      w.persona = r.persona;
      w.facts = r.facts;
      w.personaMode = r.mode;
      w.running = null;
      if (answer === 'persona') {
        if(render)interview();
        return;
      }
    }
    const common = { history, ...w.ref, scout_snapshot_id: w.corpus.snapshot_id };
    if (answer) {
      startStage(w, 'Expert');
      const r = await api('/api/ai/answer', {
        ...common,
        question: w.question,
        persona: w.persona,
        facts: w.facts,
      });
      if (typeof r.answer !== 'string' || !r.answer.trim()) throw Error('Пустой ответ Expert.');
      w.answer = r.answer;
      w.proof = { ids: r.evidence_ids || [], action: r.action };
      w.mode = [r.mode, w.personaMode].includes('mock')
        ? 'mock'
        : r.mode === 'extractive'
          ? 'extractive'
          : modeLabel === 'n8n'
            ? 'n8n'
            : 'synthetic';
    } else {
      startStage(w, 'Interviewer');
      const r = await api('/api/ai/question', {
        ...common,
        message:
          history.at(-1)?.content || 'Предложи вопрос о конкретном рабочем действии для ' + w.profession,
        functions: w.persona.functions,
      });
      if (typeof r.question !== 'string' || !r.question.trim()) throw Error('Пустой вопрос Interviewer.');
      w.proof = null;
      w.askedBy =
        r.mode === 'extractive'
          ? 'Interviewer · шаблон'
          : modeLabel === 'n8n'
            ? 'Interviewer · n8n'
            : 'Interviewer';
      w.question = r.question;
      w.answer = '';
      w.mode = 'manual';
    }
    w.running = null;
    w.edited = false;
    if(render)interview();
  } catch (e) {
    const code = e.message.match(/· (\d{3})/)?.[1];
    const reason =
      code === '422'
        ? 'Не хватает подтверждённых данных.'
        : code
          ? 'Сервис недоступен (HTTP ' + code + ').'
          : 'Проверьте соединение и формат ответа.';
    throw failedStage(
      w,
      w.running === 'Persona' ? 'persona' : answer ? 'respond' : 'suggest',
      reason + ' Можно продолжить вручную.',
    );
  }
}
async function reference(w) {
  if (w.ref) return w.ref;
  if (!w.rid)
    w.rid = (await api('/api/researches', { profession: w.profession, level: w.level })).research_id;
  if (!w.rid) throw Error('Сервер не вернул ID исследования.');
  const snap = await api('/api/researches/' + enc(w.rid) + '/snapshots', {
    sources: w.corpus,
    scout_snapshot_id: w.corpus.snapshot_id,
  });
  if (!snap.snapshot_id || snap.research_id !== w.rid)
    throw Error('Проверьте идентификаторы снимка исследования.');
  return (w.ref = { research_id: w.rid, snapshot_id: snap.snapshot_id });
}
async function compose(render = true) {
  const w = work;
  if (!w.rows.length || w.question.trim() || w.answer.trim()) addRound(render);
  startStage(w, 'Synthesizer');
  try {
    await composeMap(w);
    w.running = null;
    w.resultId = activeMapId;
  } catch (e) {
    throw failedStage(w, 'compose', e.message);
  }
}
async function composeMap(w) {
  const ref = await reference(w);
  if (w.pending) {
    if (w.pending.messages !== JSON.stringify(transcript(w)))
      throw Error(
        'Предыдущая версия уже записана. Откройте её по ID ' + w.pending.id + ' перед новой сборкой.',
      );
    return openComposed(w, ref);
  }
  const version = (w.lastVersion || 0) + 1;
  const sources = w.corpus.sources;
  const records = (kind) =>
    sources
      .filter((s) => s.source_type === kind)
      .map((s) => ({
        ...s,
        id: s.source_id,
        responsibilities:
          typeof s.responsibilities === 'string' ? [s.responsibilities] : arr(s.responsibilities),
      }));
  const scout = {
    profession: { name: w.profession },
    snapshot_id: w.corpus.snapshot_id,
    data_mode: 'real',
    vacancies: records('vacancy'),
    forum_discussions: records('discussion'),
    knowledge_base: w.corpus.knowledge_base ?? null,
  };
  const list = transcript(w);
  const mode = w.rows.some((r) => r.mode !== 'manual') ? 'synthetic' : 'manual';
  const result = await api('/api/ai/compose', {
    ...ref,
    version,
    profession: w.profession,
    level: w.level,
    scout,
    scout_snapshot_id: w.corpus.snapshot_id,
    transcript: list,
    assertions: w.rows.flatMap((r, i) =>
      r.proof?.action
        ? [
            {
              assertion: r.proof.action,
              question_id: 'M' + (2 * i + 2),
              evidence_ids: r.proof.ids,
              status: 'needs_review',
            },
          ]
        : [],
    ),
    persona: w.persona ?? undefined,
  });
  if (!result?.nodes?.length && !result?.map?.nodes?.length)
    throw Error('Сборка · пустой результат. Текущая карта сохранена.');
  const map = normalize(result).map;
  if (map.scout_snapshot_id && map.scout_snapshot_id !== w.corpus.snapshot_id)
    throw Error('Ответ относится к другому снимку Scout.');
  if (
    map.research_id !== ref.research_id ||
    map.snapshot_id !== ref.snapshot_id ||
    map.version !== version ||
    map.profession !== w.profession
  )
    throw Error('Synthesizer вернул чужую профессию, версию или снимок.');
  map.scout_snapshot_id = w.corpus.snapshot_id;
  const registry = new Map(sources.map((s) => [s.source_id, s]));
  for (const s of arr(map.sources)) {
    const id = s.source_id ?? s.id,
      original = registry.get(id);
    if (original && s.source_version && s.source_version !== original.source_version)
      throw Error('Изменилась версия источника ' + id);
    registry.set(id, original || s);
  }
  map.sources = [...registry.values()];
  map.level = w.level;
  if (data.research_id === w.rid && data.snapshot_id === ref.snapshot_id) {
    const retained = new Set();
    for (const n of map.nodes) {
      const old = nodes.get(n.id);
      if (n.kind !== 'action' || old?.title !== n.title || old?.parent_id !== n.parent_id) continue;
      retained.add(n.id);
      if (old.review_history?.length) {
        n.review_history = old.review_history;
        n.review_status = 'needs_review';
        n.evidence_recheck = true;
      }
      if (old.manual_evidence?.length) {
        n.manual_evidence = old.manual_evidence;
        n.evidence = {
          ...n.evidence,
          evidence_source_ids: [...new Set([...sourceIds(n), ...n.manual_evidence.map((x) => x.source_id)])],
        };
        n.review_status = 'needs_review';
      }
    }
    for (const l of arr(data.action_zun_links)) {
      const z = arr(data.zun_items).find((z) => z.id === l.zun_id);
      if (
        !z ||
        !retained.has(l.action_id) ||
        l.origin !== 'manual' ||
        arr(map.action_zun_links).some((x) => x.id === l.id)
      )
        continue;
      if (!arr(map.zun_items).some((x) => x.id === z.id)) (map.zun_items ??= []).push(z);
      (map.action_zun_links ??= []).push(l);
    }
  }
  const returned = arr(map.interview?.messages ?? map.transcript);
  map.interview = {
    ...map.interview,
    mode,
    messages: list.map((m) => ({ ...returned.find((r) => r.id === m.id), ...m })),
  };
  if (list.some((m) => m.is_mock)) map.data_mode = 'mock';
  map.agent_profile = w.persona;
  const saved = await api('/api/maps', { ...ref, expected_version: version - 1, version, map });
  if (!saved.map_id) throw Error('Запись версии · отсутствует ID карты.');
  w.pending = { id: saved.map_id, version, messages: JSON.stringify(list) };
  await openComposed(w, ref);
}
async function openComposed(w, ref) {
  const { id, version } = w.pending;
  const check = await api('/api/maps/' + enc(id));
  const map = normalize(check).map;
  if (map.profession !== w.profession || map.scout_snapshot_id !== w.corpus.snapshot_id)
    throw Error('При чтении версии изменились профессия или снимок Scout.');
  if (
    check.id !== id ||
    check.version !== version ||
    check.research_id !== ref.research_id ||
    check.snapshot_id !== ref.snapshot_id
  )
    throw Error('Открытие версии · неверные идентификаторы.');
  keepDraft();
  load(check, id);
  w.pending = null;
  w.lastVersion = version;
  recent(id);
  if (!guidedRun) toast(
    map.nodes.some((n) => n.kind === 'action')
      ? 'Карта собрана. Выберите действие для проверки ЗУН.'
      : 'Карта собрана без действий. Уточните интервью и повторите сборку.',
  );
}

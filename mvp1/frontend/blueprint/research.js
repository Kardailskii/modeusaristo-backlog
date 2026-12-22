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
    const text = url.endsWith('/compose')
      ? 'Ошибка сборщика · ' + res.status + ' · ' + JSON.stringify(msg).slice(0, 240)
      : `${url.split('?')[0]} · ${res.status}. ${(typeof msg === 'string' ? msg : JSON.stringify(msg || 'Сервис недоступен')).slice(0, 350)}`;
    const err = Error(text);
    err.status = res.status;
    err.detail = msg;
    throw err;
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
 <div class="row" style="flex-wrap:wrap">${fileAction()}${btn('demo', 'Учебный пример')}${offline ? '' : btn('newMap', 'Новая карта с нуля', '', 'minor')}</div>
 ${
   offline
     ? ''
     : `<h3>С сервера</h3><label>Идентификатор исследования или карты<input id="ref" placeholder="research-… или map-…" value="${esc(!isExample() ? data.research_id : '')}"></label>
 ${btn('lookup', 'Найти')}<div id="versions"></div><div id="library"></div>
 ${recent.length ? '<h3>Недавние карты</h3>' : ''}
 ${recent.map((r) => btn('remote', r.title + ' · v' + r.version + ' · ' + r.id, r.id, 'item')).join('')}`
 }`,
  );
 if(!offline)api('/api/researches').then(rows=>{
  if($('library'))$('library').innerHTML='<h3>Сохранённые исследования</h3>'+rows.map(r=>btn('remote',r.profession+' · '+r.level+' · v'+r.version+' · '+r.id,r.map_id,'item')).join('');
 }).catch(()=>{if($('library'))$('library').textContent='Сервер недоступен. Откройте JSON или вернитесь к текущей карте.'});
}
function download(format = 'json', full = false) {
  const a = document.createElement('a');
  const body = format === 'json' ? JSON.stringify(data, null, 2) : full ? markdown() : markdownSummary();
  a.href = URL.createObjectURL(
    new Blob([body], {
      type: format === 'json' ? 'application/json' : 'text/markdown;charset=utf-8',
    }),
  );
  a.download = format === 'json' ? `ModeusAristo-v${data.version}.json` : `ModeusAristo-v${data.version}${full ? '-full' : ''}.md`;
  a.click();
  if (format === 'json') dirty = false;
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
async function lookup() {
  const id = $('ref').value.trim();
  if (!id) throw Error('Введите идентификатор.');
  if (id.startsWith('map-')) return remote(id);
  const ticket=++opening;
  const items = await api(query('/api/maps', { research_id: id }));
  if(ticket!==opening||!$('versions'))return;
  $('versions').innerHTML =
    items
      .map((m) => btn('remote', `Версия ${m.version} · ${m.created_at}`, m.id ?? m.map_id, 'item'))
      .join('') || '<p>Сохранённых версий нет</p>';
}
let opening=0;
const drafts=new Map();
const draftKey=m=>JSON.stringify([m.research_id,m.snapshot_id,m.version]);
function keepDraft(){
 if(data?.research_id&&work?.rid===data.research_id&&work.ref?.snapshot_id===data.snapshot_id){
  drafts.set(draftKey(data),structuredClone(work));
 }
}
function restoreWork(map){
 const saved=drafts.get(draftKey(map));
 if(saved)return structuredClone(saved);
 if(!map.research_id||!map.snapshot_id||!map.scout_snapshot_id||!map.sources?.length)return null;
 const rows=[],msgs=arr(map.interview?.messages);
 for(let i=0;i<msgs.length-1;i++){
  const q=msgs[i],a=msgs[i+1];
  if(q.speaker!=='interviewer')continue;
  const action=map.nodes.find(n=>n.kind==='action'&&messageIds(n).includes(a.id)&&a.text.includes(n.title));
  rows.push({inMap:true,question:q.text,answer:a.text,mode:a.speaker==='persona'?'synthetic':'manual',
    proof:{action:action?.title,ids:a.source_ids||[]}});
 }
 return {profession:map.profession,level:map.level||'Junior',rid:map.research_id,
 ref:{research_id:map.research_id,snapshot_id:map.snapshot_id},corpus:{sources:map.sources,snapshot_id:map.scout_snapshot_id,profession:map.profession},
 lastVersion:map.version,rows,question:'',answer:'',mode:'manual',persona:null};
}
async function remote(id) {
  const token=++opening;
  let pack;
  try{pack=await api('/api/maps/'+enc(id))}catch(e){if(token!==opening)return;throw e}
  if(token!==opening)return;
  if(pack.id!==id)throw Error('Получена другая карта.');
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
  if(token!==opening)return;
  keepDraft();
  const next=restoreWork(m);
  load(m,id);
  work=next;selectedCorpus=null;
  $('content').replaceChildren();
  recent(id);
}
async function save() {
  if (offline || isExample()) {
    modal(
      'Сохранить на устройстве',
      `<p>Для этой карты доступно сохранение в JSON. В файл войдут узлы, обоснования, реплики и ЗУН. Раскладка хранится в браузере.</p>${btn('json', 'Скачать JSON', '', 'primary')}`,
    );
    return;
  }
  if (!data.research_id || !data.snapshot_id) {
    modal(
      'Сохранить карту',
      `<p>Карта ещё не привязана к исследованию на сервере. Сохраните её как новую карту — подключим доступные источники по точному названию профессии. Другую подборку можно выбрать в интервью. Дальше версии будут сохраняться в историю.</p><div class="row">${btn('publishMap', 'Сохранить на сервере', '', 'primary')}${btn('json', 'Скачать JSON')}${btn('close', 'Закрыть', '', 'minor')}</div>`,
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
  const items = await api(query('/api/maps', { research_id }));
  const latest = items[0] || null;
  const expected_version = activeMapId && data.version ? data.version : latest ? latest.version : 0;
  const version = expected_version + 1;
  const map = { ...data, version };
  let saved;
  try {
    saved = await api('/api/maps', { research_id, snapshot_id, version, expected_version, map });
  } catch (e) {
    if (e.status !== 409) throw e;
    const detail = e.detail && typeof e.detail === 'object' ? e.detail : {};
    const actual = Number.isFinite(detail.actual_version) ? detail.actual_version : latest?.version;
    const latestId = detail.map_id || latest?.id || null;
    try {
      localStorage.setItem(
        `modeus:conflict:${research_id}:${data.version || 0}`,
        JSON.stringify({ saved_at: new Date().toISOString(), map }),
      );
    } catch (_) {}
    dirty = true;
    modal(
      'Конфликт версий',
      `<p>Правки не записаны на сервер: карта устарела. В исследовании уже есть версия ${esc(String(actual ?? '?'))}${latestId ? ' (' + esc(latestId) + ')' : ''}, а вы редактировали версию ${esc(String(expected_version))}.</p>
 <p>Ваш черновик сохранён в этой вкладке. Скачайте его как JSON или откройте актуальную версию — затем перенесите нужные изменения.</p>
 <div class="row">${btn('json', 'Скачать мой JSON', '', 'primary')}${latestId ? btn('remote', 'Открыть актуальную версию v' + esc(String(actual ?? '')), latestId, 'minor') : ''}${btn('close', 'Закрыть', '', 'minor')}</div>`,
    );
    return;
  }
  const check = await api('/api/maps/' + enc(saved.map_id));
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
  if (sorted({...map,quality_review:check.map.quality_review}) !== sorted(check.map))
    throw Error('Записанная версия отличается от исходной. Сохраните локальную копию.');
  keepDraft();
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
async function research(reset = false) {
  if (offline) {
    modal(
      'Исследование',
      `<p>Для работы со Scout и агентами запустите <b>python run_mvp1.py</b> и откройте <a href="http://127.0.0.1:8000/blueprint" target="_blank" rel="noopener">локальный Blueprint</a>.</p><p>Здесь можно просматривать JSON, добавлять ЗУН и экспортировать карту.</p>${fileAction()}`,
    );
    return;
  }
  screenPage("research");
  $('content').innerHTML='<p>Загружаем список профессий…</p>';
  const list=await api('/api/professions');
  const scoutProfiles=await api('/scout/professions').catch(()=>({professions:[]}));
  const agentInfo=await api('/api/agents');
  if(document.body.dataset.tab!=='research')return;
  agentMode=agentInfo.mode;
  modeLabel=agentInfo.mode==='ollama'?'Ollama · '+(agentInfo.model||'модель'):agentInfo.mode==='extractive'?'Локальный режим · по источникам':agentInfo.mode==='auto'?'Авто · Ollama или источники':'n8n · Ollama';
  const professions=[...new Set([...(scoutProfiles.professions||[]).map(p=>p.name),...list,"Python Developer","Java Developer","Data Analyst"])];
  if(work?.profession && !professions.includes(work.profession))professions.unshift(work.profession);
  renderScout(professions);
  await fetchCorpus();
}
const profile = () => ({ profession: $('profession').value, level: $('level').value });
async function openAgents() {
  if (work) {
    interview();
    return;
  }
  if (offline) {
    modal(
      'Агенты',
      '<p>Для работы со Scout и агентами запустите <b>python run_mvp1.py</b> и откройте <a href="http://127.0.0.1:8000/blueprint" target="_blank" rel="noopener">локальный Blueprint</a>.</p>',
    );
    return;
  }
  const profession = $('profession')?.value || data?.profession || 'Python Developer';
  const level = $('level')?.value || 'Junior';
  await scout(false, { profession, level });
}
async function scout(refresh, preset) {
  const p = preset || profile();
  const status = refresh ? await api('/scout/search', {...p,force:true}) : null;
  if (refresh) {
    $('progress').textContent =
      'Обновление запрошено. Проверьте статус, затем загрузите снимок.' +
      (status.error ? ' ' + status.error : '');
    return;
  }
  const corpus = selectedCorpus?.profession===p.profession?selectedCorpus:await api(query('/scout/corpus', { profession: p.profession }));
  if (!corpus.snapshot_id || !corpus.sources?.length)
    throw Error('Нет сохранённых источников для этой профессии. Запросите обновление через Scout.');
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
  if(work&&work.corpus.snapshot_id===corpus.snapshot_id&&work.level===p.level){interview();return}
  if(work&&(work.rows.length||work.question||work.answer)&&!confirm('Сменить исследование? Для сохранённых версий черновик останется в этой вкладке. Несобранный диалог будет сброшен.'))return;
  keepDraft();
  work = { ...p, corpus, rows: [], question: '', answer: '', mode: 'manual', persona: null };
  interview();
}
function interview() {
  syncInterviewRows(work);
  const w = work,
    sources = w.corpus.sources;
  const count = sources.filter((s) => s.source_type === 'vacancy').length;
  screenPage('agents');
  $('content').innerHTML=agentHeader(w)+`<div class="surface"><div class="row between"><h3>${esc(w.profession)} · ${esc(w.level)}</h3>${btn('new', 'Сменить снимок', '', 'minor')}</div>
 <details><summary>Источники Scout · ${count} вакансий, ${sources.length - count} обсуждений</summary>
 ${field('Снимок', w.corpus.snapshot_id)}${field('Получен', w.corpus.captured_at)}
 ${sources.map((s) => sourceCard(s, s.source_id, true)).join('')}</details>
 <h3>Короткое интервью</h3>
 ${currentInterviewMap(w)?'<div class="box">Дополняем карту «'+esc(data.profession)+'» · v'+data.version+'. Все прежние ветви и ЗУН сохранятся. В новую версию войдут только новые ответы.</div>':''}
 <p class="muted">Запишите ответ специалиста или запросите синтетический ответ. Данные интервью попадут в карту и её экспорт.</p>
 ${w.rows.map((r, i) => `<details><summary>${i + 1}. ${esc(r.question)}</summary><p>${esc(r.answer)}</p><small>${r.mode === 'manual' ? 'Введено вручную' : 'Синтетический ответ'}</small></details>`).join('')}
 <label>Вопрос<textarea id="question" placeholder="Как вы проверяете результат работы?">${esc(w.question)}</textarea></label>
 <label>Ответ<textarea id="answer" placeholder="Запишите слова специалиста">${esc(w.answer)}</textarea></label>
 <small id="origin">${w.mode === 'manual' ? 'Ручной ввод' : w.mode === 'цитата Scout' ? 'Ответ из источников · цитата Scout' : 'Синтетический ответ · ' + esc(w.mode === 'ollama' ? 'Ollama' : w.mode)}</small>
 <div class="row">${btn('suggest', 'Предложить вопрос') + btn('respond', 'Ответить через Expert')}</div>
 <div class="row">${btn('more', 'Добавить реплику') + btn('compose', currentInterviewMap(w)?'Дополнить карту':'Собрать карту', '', 'primary')}</div>
 <p class="muted">После сборки агент сам подберёт ЗУН для действий — проверьте и утвердите черновики в инспекторе.</p></div></div>`;
  $('question').oninput = (e) => {
    w.question = e.target.value;
    if (w.mode !== 'manual') {
      w.answer = '';
      $('answer').value = '';
      w.mode = 'manual';
      $('origin').textContent = 'Ручной ввод';
    }
  };
  $('answer').oninput = (e) => {
    w.answer = e.target.value;
    w.proof = null;
    if (!w.answer.trim()) w.mode = 'manual';
    $('origin').textContent = w.mode === 'manual' ? 'Ручной ввод' : 'Синтетический ответ · отредактирован';
  };
}
function addRound() {
  const w = work;
  if (!w.question.trim() || !w.answer.trim()) throw Error('Для сборки нужны вопрос и ответ.');
  w.rows.push({ question: w.question.trim(), answer: w.answer.trim(), mode: w.mode, proof: w.mode==='manual'?null:w.proof });
  w.proof=null;
  w.question = '';
  w.answer = '';
  w.mode = 'manual';
  interview();
}
function derivedAction(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  let first = clean.split(/(?<=[.!?])\s+/)[0].trim();
  const withoutMe = first.replace(/^Я\s+/i, '').trim();
  if (withoutMe.length >= 8 && !/^[—–-]/.test(withoutMe)) first = withoutMe;
  if (first.length > 90) {
    const cut = first.slice(0, 90);
    const space = cut.lastIndexOf(' ');
    first = (space > 30 ? cut.slice(0, space) : cut).trim().replace(/[,;:—–-]+$/, '');
  }
  return first.trim();
}
function actionPrefixes(text) {
  return new Set(
    (String(text || '').toLowerCase().match(/[a-zа-яё0-9+#]+/g) || [])
      .filter((word) => word.length >= 4)
      .map((word) => word.slice(0, 4)),
  );
}
function similarActionText(first, second) {
  const left = actionPrefixes(first),
    right = actionPrefixes(second);
  if (!left.size || !right.size) return false;
  let common = 0;
  for (const part of left) if (right.has(part)) common += 1;
  return common / (left.size + right.size - common) >= 0.6;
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
      source_ids:r.proof?.ids||[],
      version: 1,
      is_mock: r.mode === 'mock',
    },
  ]);
async function agent(answer) {
  const w = work;
  if (answer===true && !w.question.trim()) throw Error('Введите вопрос эксперту.');
  const history = transcript(w).map((m) => ({
    id: m.id,
    role: m.speaker === 'interviewer' ? 'user' : 'assistant',
    content: m.text,
  }));
  try {
    if (!w.persona||answer==='persona') {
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
      if(answer==='persona'){interview();return}
    }
    const common = { history, ...w.ref, scout_snapshot_id: w.corpus.snapshot_id };
    if (answer) {
      const r = await api('/api/ai/answer', {
        ...common,
        question: w.question,
        persona: w.persona,
        facts: w.facts,
      });
      if (typeof r.answer !== 'string' || !r.answer.trim()) throw Error('Пустой ответ Expert.');
      w.answer = r.answer;
      w.proof = {ids:r.evidence_ids||[],action:r.action||derivedAction(r.answer)};
      w.mode = [r.mode, w.personaMode].includes('mock') ? 'mock' : r.mode==='extractive'?'цитата Scout':r.mode==='ollama'?'ollama':'synthetic';
    } else {
      const r = await api('/api/ai/question', {
        ...common,
        message:
          history.at(-1)?.content || 'Предложи вопрос о конкретном рабочем действии для ' + w.profession,
        functions: w.persona.functions,
      });
      if (typeof r.question !== 'string' || !r.question.trim()) throw Error('Пустой вопрос Interviewer.');
      w.proof=null;
      w.question = r.question;
      w.answer = '';
      w.mode = 'manual';
    }
    interview();
  } catch (e) {
    throw Error(e.message + ' Можно продолжить вручную.');
  }
}
const AUTO_ZUN_ACTIONS = 5;
async function autoAttachForCompose(map, ref, w, list) {
  const linked = new Set(arr(map.action_zun_links).map((l) => l.action_id));
  const targets = arr(map.nodes)
    .filter((n) => n && n.kind === 'action' && !linked.has(n.id))
    .slice(0, AUTO_ZUN_ACTIONS);
  if (!targets.length) return { added: 0, failed: 0, actions: 0, lastError: '' };
  const functionTitles = arr(map.nodes)
    .filter((n) => n && n.kind === 'function')
    .map((n) => n.title);
  const persona = w.persona || map.agent_profile || {
    functions: functionTitles,
    evidence_ids: [],
  };
  let added = 0,
    failed = 0,
    lastError = '';
  for (const action of targets) {
    const messageIds = [
      ...new Set([
        ...arr(action.evidence?.evidence_message_ids),
        ...arr(action.evidence_message_ids),
      ]),
    ];
    const quotes = messageIds
      .map((id) => list.find((m) => m.id === id)?.text || '')
      .filter(Boolean)
      .join(' ')
      .slice(0, 700);
    const context = [action.context || '', quotes].filter(Boolean).join(' ').slice(0, 1200);
    toast(`Агент подбирает ЗУН для действия «${action.title.slice(0, 60)}»…`);
    try {
      const res = await api('/api/ai/zun', {
        profession: map.profession,
        research_id: ref.research_id || null,
        snapshot_id: ref.snapshot_id || null,
        scout_snapshot_id: map.scout_snapshot_id || w.corpus.snapshot_id || null,
        action_title: action.title,
        action_context: context,
        expected_result: action.expected_result || action.result || '',
        persona,
      });
      const addedIds = attachZunItems(map, action.id, arr(res.suggestions), {
        model: res.model || null,
      });
      added += addedIds.length;
    } catch (error) {
      failed += 1;
      lastError = error.message || String(error);
    }
  }
  return { added, failed, actions: targets.length, lastError };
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
// Append a synthesized interview delta. Keep the editor's tree and all existing IDs.
function appendInterviewMap(baseMap, delta, version) {
  if (!baseMap.research_id || ['research_id','snapshot_id','scout_snapshot_id','profession','level']
      .some(k=>baseMap[k]!==delta[k])) throw Error('Карта и интервью относятся к разным исследованиям или снимкам.');
  const out=structuredClone(baseMap);
  const old=arr(out.interview?.messages ?? out.transcript);
  let next=old.reduce((max,m)=>Math.max(max,Number(/^M(\d+)$/.exec(m.id)?.[1]||0)),0);
  const ids=new Map();
  const added=delta.interview.messages.map(m=>{
    const id='M'+(++next);
    ids.set(m.id,id);
    return {...m,id};
  });
  out.interview={...out.interview,mode:out.interview?.mode==='synthetic'?'synthetic':delta.interview.mode,messages:[...old,...added]};
  if(out.transcript)out.transcript=out.interview.messages;
  out.available_message_ids=out.interview.messages.map(m=>m.id);
  out.available_source_ids=out.sources.map(s=>s.source_id||s.id);
  out.version=version;
  out.edit_kind='edited';
  out.agent_profile=delta.agent_profile||out.agent_profile;
  out.methodologist_questions=[...new Set([...arr(out.methodologist_questions),...arr(delta.methodologist_questions)])];
  const rootId=out.nodes.find(n=>n.kind==='profession').id;
  const remap=new Map([[delta.nodes.find(n=>n.kind==='profession').id,rootId]]);
  const key=s=>s.trim().replace(/\s+/g,' ').toLowerCase();
  const used=new Set(out.nodes.map(n=>n.id));
  const fresh=(id,set)=>set.has(id)?'u-'+crypto.randomUUID():id;
  for(const kind of ['function','task','action']){
    for(const src of delta.nodes.filter(n=>n.kind===kind)){
      const parent=remap.get(src.parent_id);
      if(!parent)throw Error('Не найдена родительская ветвь нового действия.');
      const n=structuredClone(src);
      n.parent_id=parent;
      const refs=messageIds(n).map(mid=>{
        if(!ids.has(mid))throw Error('У нового узла отсутствует реплика интервью.');
        return ids.get(mid);
      });
      if(n.evidence)n.evidence.evidence_message_ids=refs;
      if(n.evidence_message_ids)n.evidence_message_ids=refs;
      const match=out.nodes.find(o=>o.parent_id===parent&&o.kind===kind&&key(o.title)===key(n.title));
      if(match){
        remap.set(src.id,match.id);
        const ev=match.evidence??={};
        ev.evidence_message_ids=[...new Set([...messageIds(match),...refs])];
        ev.evidence_source_ids=[...new Set([...sourceIds(match),...sourceIds(n)])];
        ev.quotes=[...arr(ev.quotes),...arr(n.evidence?.quotes)];
        if(match.evidence_message_ids)match.evidence_message_ids=ev.evidence_message_ids;
        if(match.evidence_source_ids)match.evidence_source_ids=ev.evidence_source_ids;
      }else{
        n.id=fresh(n.id,used);
        used.add(n.id);
        remap.set(src.id,n.id);
        out.nodes.push(n);
      }
    }
  }
  const zs=out.zun_items??=[], ls=out.action_zun_links??=[];
  const zmap=new Map();
  for(const link of arr(delta.action_zun_links)){
    const a=remap.get(link.action_id),z=delta.zun_items.find(x=>x.id===link.zun_id);
    if(!a||!z)throw Error('У нового ЗУН нет действия или описания.');
    if(ls.some(l=>l.action_id===a&&zs.some(x=>x.id===l.zun_id&&x.kind===z.kind&&key(x.description)===key(z.description))))continue;
    if(!zmap.has(z.id)){
      const id=fresh(z.id,new Set(zs.map(x=>x.id)));
      zmap.set(z.id,id);zs.push({...z,id});
    }
    ls.push({...link,id:fresh(link.id,new Set(ls.map(l=>l.id))),action_id:a,zun_id:zmap.get(z.id)});
  }
  return normalize(out).map;
}
function currentInterviewMap(w){
  return !!(activeMapId && w?.rid && data.research_id===w.rid && data.snapshot_id===w.ref?.snapshot_id);
}
function syncInterviewRows(w){
  if(!currentInterviewMap(w))return;
  const prior=messages(),rows=[];
  for(let i=0;i<prior.length-1;i++){
    const q=prior[i],a=prior[i+1];
    if(q.speaker!=='interviewer'||a.speaker==='interviewer')continue;
    rows.push({question:q.text,answer:a.text,mode:a.speaker==='persona'?'synthetic':'manual',
      proof:{ids:a.source_ids||[]},inMap:true});
  }
  w.rows=[...rows,...w.rows.filter(r=>!r.inMap)];
}
async function compose() {
  const w = work;
  if (!w.rows.length || w.question.trim() || w.answer.trim()) addRound();
  const append=currentInterviewMap(w);
  if(dirty&&!append)throw Error('Сначала сохраните правки открытой карты.');
  const pending=w.rows.filter(r=>!r.inMap);
  if(!pending.length)throw Error('Все реплики уже в карте. Добавьте новый вопрос и ответ.');
  const ref = await reference(w);
  const items = await api(query('/api/maps', { research_id: w.rid }));
  const expected_version = append ? data.version : 0;
  if((items[0]?.version||0)!==expected_version || (append&&items[0]?.id!==activeMapId))
    throw Error('Есть более новая версия карты. Откройте её перед дополнением. Интервью осталось в этой вкладке.');
  const version = expected_version + 1;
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
  const list = transcript({rows:pending});
  const mode = pending.some((r) => r.mode !== 'manual') ? 'synthetic' : 'manual';
  const result = await api('/api/ai/compose', {
    ...ref,
    version,
    profession: w.profession,
    level: w.level,
    scout,
    scout_snapshot_id: w.corpus.snapshot_id,
    transcript: list,
    assertions: pending.flatMap((r, i) => {
      const assertion = String(r.proof?.action || derivedAction(r.answer) || '').trim();
      if (!assertion) return [];
      return [{
        assertion,
        question_id: 'M' + (2 * i + 2),
        evidence_ids: r.proof?.ids || [],
        status: 'needs_review',
      }];
    }),
    persona: w.persona ?? undefined,
  });
  if(!result?.nodes?.length&&!result?.map?.nodes?.length)throw Error('Сборка · пустой результат. Текущая карта сохранена.');
  let map = normalize(result).map;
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
  const returned = arr(map.interview?.messages ?? map.transcript);
  map.interview = {
    ...map.interview,
    mode,
    messages: list.map((m) => ({ ...returned.find((r) => r.id === m.id), ...m })),
  };
  if (list.some((m) => m.is_mock)) map.data_mode = 'mock';
  map.agent_profile=w.persona;
  const zunResult = await autoAttachForCompose(map, ref, w, list);
  if(append){
    if(!map.nodes.some(n=>n.kind==='action'))throw Error('Новое действие не выделено. Уточните ответ. Исходная карта сохранена.');
    map=appendInterviewMap(data,map,version);
  }
  const saved=await api('/api/maps',{...ref,version,expected_version,map});
  if(!saved.map_id)throw Error('Запись версии · отсутствует ID карты.');
  const check=await api('/api/maps/'+enc(saved.map_id));
  if(check.id!==saved.map_id||check.version!==version||check.research_id!==ref.research_id||check.snapshot_id!==ref.snapshot_id)
    throw Error('Открытие версии · неверные идентификаторы.');
  pending.forEach(r=>r.inMap=true);
  w.lastVersion=version;
  load(check,saved.map_id);
  recent(saved.map_id);
  if(append){
    const target=data.nodes.find(n=>n.kind==='action'&&messageIds(n).includes(messages().at(-1)?.id));
    if(target)select(target.id,true);
    toast('Карта дополнена · версия '+version+'. Новых ответов: '+pending.length+'. Новых ЗУН: '+zunResult.added);
    return;
  }
  const actionCount = map.nodes.filter((n) => n.kind === 'action').length;
  if (!actionCount) {
    toast('Карта собрана без действий. Уточните интервью и повторите сборку.');
  } else if (zunResult.added) {
    const tail = zunResult.failed || actionCount > zunResult.actions
      ? ' Для остальных действий нажмите «Предложить ЗУН» в инспекторе.'
      : '';
    toast(`Карта собрана. Агент подобрал ЗУН: ${zunResult.added} — проверьте и утвердите.${tail}`);
  } else if (zunResult.failed) {
    toast(
      `Карта собрана, но ЗУН автоматически не подобраны: ${zunResult.lastError.slice(0, 140)}. Нажмите «Предложить ЗУН» в инспекторе.`,
    );
  } else {
    toast('Карта собрана. Выберите действие и нажмите «Предложить ЗУН» в инспекторе.');
  }
}

let versionsCache = [];
let versionsResearch = '';
function saveTextFile(filename, text, mime) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain;charset=utf-8' }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function mapMarkdownFor(map, full = false) {
  const saved = { data, nodes, root, chosen, view, visible };
  try {
    const n = normalize(map);
    data = n.map;
    nodes = n.index;
    root = n.top;
    chosen = root;
    view = { z: 1, x: 0, y: 0, folded: [], offsets: [], expanded: [], positions: {} };
    return full ? markdown() : markdownSummary();
  } finally {
    data = saved.data;
    nodes = saved.nodes;
    root = saved.root;
    chosen = saved.chosen;
    view = saved.view;
    visible = saved.visible;
  }
}
async function exportVersion(arg) {
  const [id, fmt = 'json'] = String(arg || '').split('|');
  if (!id) throw Error('Не указана версия для экспорта.');
  const pack = await api('/api/maps/' + enc(id));
  const map = pack.map ?? pack;
  const version = pack.version ?? map.version ?? 1;
  if (fmt === 'json') {
    const filename = `ModeusAristo-v${version}.json`;
    saveTextFile(filename, JSON.stringify(map, null, 2), 'application/json;charset=utf-8');
    toast(`Экспорт ${filename}`);
    return;
  }
  const full = fmt === 'mdFull';
  const filename = `ModeusAristo-v${version}${full ? '-full' : ''}.md`;
  saveTextFile(filename, mapMarkdownFor(map, full), 'text/markdown;charset=utf-8');
  toast(`Экспорт ${filename}`);
}
function diffMaps(basePack, targetPack) {
  const base = basePack.map ?? basePack;
  const target = targetPack.map ?? targetPack;
  const bn = new Map(arr(base.nodes).map((n) => [n.id, n]));
  const tn = new Map(arr(target.nodes).map((n) => [n.id, n]));
  const sections = [];
  const added = [...tn.keys()].filter((id) => !bn.has(id));
  const removed = [...bn.keys()].filter((id) => !tn.has(id));
  if (added.length) sections.push({ title: 'Добавлены узлы', rows: added.map((id) => `${id} · ${tn.get(id).title}`) });
  if (removed.length) sections.push({ title: 'Удалены узлы', rows: removed.map((id) => `${id} · ${bn.get(id).title}`) });
  const moved = [];
  const text = [];
  const evidence = [];
  const review = [];
  for (const [id, b] of bn) {
    const t = tn.get(id);
    if (!t) continue;
    if ((b.parent_id || null) !== (t.parent_id || null)) {
      const from = b.parent_id ? bn.get(b.parent_id)?.title || b.parent_id : '—';
      const to = t.parent_id ? tn.get(t.parent_id)?.title || t.parent_id : '—';
      moved.push(`${id} · ${t.title}: «${from}» → «${to}»`);
    }
    if ((b.title || '') !== (t.title || '') || (b.context || '') !== (t.context || '') || (b.expected_result || b.result || '') !== (t.expected_result || t.result || '')) {
      const what = [];
      if ((b.title || '') !== (t.title || '')) what.push(`название: «${(b.title || '').slice(0, 80)}» → «${(t.title || '').slice(0, 80)}»`);
      if ((b.context || '') !== (t.context || '')) what.push('контекст');
      if ((b.expected_result || b.result || '') !== (t.expected_result || t.result || '')) what.push('ожидаемый результат');
      text.push(`${id}: ${what.join(', ')}`);
    }
    const be = JSON.stringify([b.evidence || {}, b.manual_evidence || []]);
    const te = JSON.stringify([t.evidence || {}, t.manual_evidence || []]);
    if (be !== te) evidence.push(`${id}: изменены доказательства`);
    if ((b.review_status || '') !== (t.review_status || ''))
      review.push(`${id}: ${statusNames[b.review_status] || b.review_status || 'нет'} → ${statusNames[t.review_status] || t.review_status || 'нет'}`);
  }
  if (moved.length) sections.push({ title: 'Изменён родитель (перенос)', rows: moved });
  if (text.length) sections.push({ title: 'Изменён текст', rows: text });
  if (evidence.length) sections.push({ title: 'Изменены доказательства', rows: evidence });
  if (review.length) sections.push({ title: 'Изменены решения по узлам', rows: review });
  const bz = new Map(arr(base.zun_items).map((z) => [z.id, z]));
  const tz = new Map(arr(target.zun_items).map((z) => [z.id, z]));
  const zAdd = [...tz.keys()].filter((id) => !bz.has(id)).map((id) => `${id} · ${tz.get(id).description}`);
  const zDel = [...bz.keys()].filter((id) => !tz.has(id)).map((id) => `${id} · ${bz.get(id).description}`);
  const zCh = [];
  for (const [id, b] of bz) {
    const t = tz.get(id);
    if (!t) continue;
    if ((b.description || '') !== (t.description || '') || (b.kind || '') !== (t.kind || '') || (b.assessment || '') !== (t.assessment || ''))
      zCh.push(`${id} · ${t.description || b.description}`);
  }
  if (zAdd.length) sections.push({ title: 'Добавлены ЗУН', rows: zAdd });
  if (zDel.length) sections.push({ title: 'Удалены ЗУН', rows: zDel });
  if (zCh.length) sections.push({ title: 'Изменены ЗУН', rows: zCh });
  const bl = new Map(arr(base.action_zun_links).map((l) => [l.id, l]));
  const tl = new Map(arr(target.action_zun_links).map((l) => [l.id, l]));
  const lAdd = [...tl.keys()].filter((id) => !bl.has(id)).map((id) => {
    const l = tl.get(id);
    return `${l.id} · ${l.action_id} → ${l.zun_id} (${statusNames[l.review_status] || l.review_status || 'на проверке'})`;
  });
  const lDel = [...bl.keys()].filter((id) => !tl.has(id)).map((id) => {
    const l = bl.get(id);
    return `${l.id} · ${l.action_id} → ${l.zun_id}`;
  });
  const lCh = [];
  for (const [id, b] of bl) {
    const t = tl.get(id);
    if (!t) continue;
    if ((b.review_status || '') !== (t.review_status || '') || (b.rationale || '') !== (t.rationale || '') || (b.assessment || '') !== (t.assessment || ''))
      lCh.push(`${id} · ${t.action_id} → ${t.zun_id}: ${statusNames[b.review_status] || b.review_status || '—'} → ${statusNames[t.review_status] || t.review_status || '—'}${(b.rationale || '') !== (t.rationale || '') ? '; изменено обоснование' : ''}`);
  }
  if (lAdd.length) sections.push({ title: 'Добавлены связи ЗУН', rows: lAdd });
  if (lDel.length) sections.push({ title: 'Удалены связи ЗУН', rows: lDel });
  if (lCh.length) sections.push({ title: 'Изменены решения по связям ЗУН', rows: lCh });
  const bc = arr(base.connections);
  const tc = arr(target.connections);
  const cAdd = tc.filter((c) => !bc.some((x) => x.from === c.from && x.to === c.to)).map((c) => `+ ${c.from} → ${c.to}`);
  const cDel = bc.filter((c) => !tc.some((x) => x.from === c.from && x.to === c.to)).map((c) => `− ${c.from} → ${c.to}`);
  if (cAdd.length || cDel.length) sections.push({ title: 'Изменены произвольные связи', rows: [...cAdd, ...cDel] });
  return sections;
}
async function openVersions() {
  if (offline) {
    modal('Версии', '<p>Список версий доступен в запущенной сборке: откройте <b>/blueprint</b>. В автономном файле доступен только экспорт текущей карты.</p>' + btn('export', 'Экспорт текущей карты', '', 'primary'));
    return;
  }
  if (isExample() || !data.research_id) {
    modal('Версии', '<p>У этой карты нет сохранённых версий: она открыта из файла или является учебным примером. Сохраните карту в исследовании, чтобы появилась история.</p>' + btn('export', 'Экспорт текущей карты', '', 'primary'));
    return;
  }
  modal('Версии исследования', '<p>Загружаем версии…</p>');
  const items = await api(query('/api/maps', { research_id: data.research_id }));
  versionsCache = items.map((m) => ({ ...m, id: m.id || m.map_id }));
  versionsResearch = data.research_id;
  const sorted = [...versionsCache].sort((a, b) => (b.version || 0) - (a.version || 0));
  const rows = sorted.map((m, i) => {
    const prev = sorted[i + 1];
    return `<div class="row between" style="align-items:flex-start"><div><b>Версия ${m.version}</b> · ${esc(String(m.created_at || '').replace('T', ' ').slice(0, 19))}<br><small>${esc(m.id)}${m.version === data.version ? ' · открыта сейчас' : ''}</small></div><div class="row">${btn('remote', 'Открыть', m.id, 'minor')}${prev ? btn('versionsDiff', 'Сравнить с v' + prev.version, m.id, 'minor') : ''}${btn('exportVersion', 'JSON', m.id + '|json', 'minor')}${btn('exportVersion', 'Кратко MD', m.id + '|md', 'minor')}${btn('exportVersion', 'Полный MD', m.id + '|mdFull', 'minor')}</div></div>`;
  }).join('');
  modal('Версии исследования', `<p><b>${esc(data.profession)}</b> · исследование ${esc(data.research_id)}<br>Сравнение идёт по стабильным ID узлов, доказательств, ЗУН и связей; для сравнения с предыдущей версией нажмите «Сравнить с vN».</p>${items.length ? rows : '<div class="box">Сохранённых версий пока нет.</div>'}`);
}
async function versionsDiff(targetId) {
  if (!targetId) throw Error('Не указана версия.');
  modal('Сравнение версий', '<p>Загружаем версии…</p>');
  if (!versionsCache.length || versionsResearch !== data.research_id) {
    const items = await api(query('/api/maps', { research_id: data.research_id }));
    versionsCache = items.map((m) => ({ ...m, id: m.id || m.map_id }));
    versionsResearch = data.research_id;
  }
  const sorted = [...versionsCache].sort((a, b) => (b.version || 0) - (a.version || 0));
  const idx = sorted.findIndex((m) => m.id === targetId);
  if (idx < 0) throw Error('Версия не найдена в списке исследования.');
  const target = sorted[idx];
  const prev = sorted[idx + 1];
  if (!prev) throw Error('У этой версии нет предыдущей для сравнения.');
  const [basePack, targetPack] = await Promise.all([api('/api/maps/' + enc(prev.id)), api('/api/maps/' + enc(target.id))]);
  const baseMap = basePack.map ?? basePack;
  const targetMap = targetPack.map ?? targetPack;
  const sections = diffMaps(baseMap, targetMap);
  const kind = (m) => (m.edit_kind === 'edited' ? 'отредактирована методологом' : 'автоматическая сборка / черновик');
  const html = `<div class="box"><b>База:</b> версия ${baseMap.version} · ${kind(baseMap)}<br><b>Цель:</b> версия ${targetMap.version} · ${kind(targetMap)}<br>Исследование: ${esc(targetMap.research_id || '')}</div>
  ${sections.length ? sections.map((s) => `<section><h3>${esc(s.title)} · ${s.rows.length}</h3>${s.rows.map((r) => `<p>${esc(r)}</p>`).join('')}</section>`).join('') : '<div class="box">Различий по стабильным ID не найдено.</div>'}
  <div class="row">${btn('remote', `Открыть версию ${targetMap.version}`, target.id, 'primary')}${btn('exportVersion', 'Экспорт JSON', target.id + '|json', 'minor')}${btn('exportVersion', 'Кратко MD', target.id + '|md', 'minor')}${btn('exportVersion', 'Полный MD', target.id + '|mdFull', 'minor')}</div>`;
  modal(`Версии ${baseMap.version} → ${targetMap.version}`, html);
}
function blankMap(profession = 'Моя профессия', level = 'Junior') {
  const name = (profession || '').trim() || 'Моя профессия';
  return {
    profession: name,
    level: level || 'Junior',
    version: 1,
    data_mode: 'manual',
    nodes: [
      {
        id: 'u-' + crypto.randomUUID().slice(0, 8),
        parent_id: null,
        kind: 'profession',
        title: name,
        context: '',
        expected_result: '',
        operationality: 'uncertain',
        review_status: 'needs_review',
        origin: 'manual',
        is_mock: false,
        evidence: { evidence_message_ids: [], evidence_source_ids: [], quotes: [] },
      },
    ],
    sources: [],
    interview: { mode: 'manual', messages: [] },
    zun_items: [],
    action_zun_links: [],
    connections: [],
    positions: {},
    methodologist_questions: [],
    edit_kind: 'edited',
  };
}
function newMapDialog() {
  modal(
    'Новая карта с нуля',
    `<p class="muted">Введите название профессии. Карту можно заполнять вручную блоками, через интервью на экране карты или позже через агентов и парсер.</p>
     <label>Профессия или роль<input id="newProfession" value="${esc(data && !isExample() && !data.research_id ? data.profession : '')}" placeholder="Например, Аналитик данных"></label>
     <label>Уровень<select id="newLevel"><option>Junior</option><option>Middle</option><option>Senior</option></select></label>
     <div class="row">${btn('createBlankMap', 'Создать карту', '', 'primary')}${btn('close', 'Отмена', '', 'minor')}</div>`,
  );
  setTimeout(() => $('newProfession')?.focus(), 30);
}
function createBlankMap() {
  const profession = ($('newProfession')?.value || '').trim() || 'Моя профессия';
  const level = $('newLevel')?.value || 'Junior';
  $('dialog').close();
  work = null;
  selectedCorpus = null;
  load(blankMap(profession, level));
  persistBlank();
  toast(`Создана пустая карта «${profession}». Добавляйте блоки или откройте «Интервью».`);
}
function persistBlank() {
  try {
    if (data && !data.research_id && !isExample()) {
      localStorage.setItem('modeus:blank:v1', JSON.stringify({ saved_at: new Date().toISOString(), map: data }));
    }
  } catch {}
}
function loadBlankDraft() {
  const saved = readLocal('modeus:blank:v1');
  if (!saved || !saved.map || !Array.isArray(saved.map.nodes) || !saved.map.nodes.length) return null;
  return saved.map;
}
async function openMapLanding() {
  try {
    const rows = await api('/api/researches');
    const withMap = arr(rows).find((r) => r && r.map_id);
    if (withMap) {
      await remote(withMap.map_id);
      return;
    }
  } catch {}
  const draft = loadBlankDraft();
  if (draft) {
    load(draft);
    toast('Открыт несохранённый черновик карты.');
    return;
  }
  load(blankMap('Моя профессия', 'Junior'));
  toast('Вы на карте. Создайте новую через «Новая карта» или заполните её через «Интервью».');
}
async function publishMap() {
  if (offline || isExample()) return;
  modal('Сохранение', '<p>Создаём исследование и снимок…</p>');
  if (!arr(data.sources).length && (await api('/api/professions')).includes(data.profession)) {
    const corpus=await api(query('/scout/corpus',{profession:data.profession}));
    if (validCorpus(corpus,data.profession)) {
      await saveWithCorpus(corpus);
      toast('Карта сохранена. Источников — '+corpus.sources.length);
      return;
    }
  }
  const created = await api('/api/researches', { profession: data.profession, level: data.level || 'Junior' });
  if (!created || !created.research_id) throw Error('Сервер не вернул ID исследования.');
  const snap = await api('/api/researches/' + enc(created.research_id) + '/snapshots', { empty: true });
  if (!snap || !snap.snapshot_id) throw Error('Сервер не вернул ID снимка.');
  data.research_id = created.research_id;
  data.snapshot_id = snap.snapshot_id;
  data.level = created.level || data.level || 'Junior';
  data.scout_snapshot_id = null;
  try { localStorage.removeItem('modeus:blank:v1'); } catch {}
  await save();
}
let interviewDraft = { question: '', answer: '', mode: 'manual', proof: null, status: '' };
function interviewHistory() {
  return messages().map((m) => ({ id: m.id, role: m.speaker === 'interviewer' ? 'user' : 'assistant', content: m.text }));
}
function currentFunctionTitles() {
  return [...nodes.values()].filter((n) => n.kind === 'function').map((f) => f.title);
}
function currentFunctionId() {
  const fns = [...nodes.values()].filter((n) => n.kind === 'function');
  let cur = chosen;
  while (cur && cur.depth > 1) cur = nodes.get(cur.parent_id);
  if (cur && cur.depth === 1) return cur.id;
  return fns[0]?.id || null;
}
async function sourcePicker(host) {
  try {
    const roles = await api('/api/professions');
    if (!host.isConnected) return;
    host.innerHTML = '<label>Источники для карты «'+esc(data.profession)+'»<select id="ivRole"><option value="">Выберите профессию из парсера</option>'+
      roles.map(p=>'<option>'+esc(p)+'</option>').join('')+'</select></label><div id="ivChoice" role="status"></div>';
    const select=$('ivRole'), choice=$('ivChoice');
    select.value=roles.find(p=>p.toLowerCase()===data.profession.toLowerCase())||'';
    select.onchange=async()=>{
      const role=select.value;
      choice.textContent=role?'Проверяем материалы…':'Подключите подборку для Expert или введите ответ вручную.';
      if(!role)return;
      try{
        const c=await api(query('/scout/corpus',{profession:role}));
        if(!choice.isConnected||select.value!==role)return;
        if(!validCorpus(c,role)){
          choice.textContent='Для этой профессии нет материалов. Запустите сбор в разделе «Парсер».';
          return;
        }
        const copy=role!==data.profession;
        choice.innerHTML='<p>Источников — '+c.sources.length+'. '+(copy?'Сохраним копию под названием «'+esc(role)+'». Исходная карта останется без изменений.':'Сохраним карту с этой подборкой.')+'</p>'+
          btn('attachInterviewSources',copy?'Создать копию с источниками':'Сохранить с источниками',c.snapshot_id,'primary');
      }catch{if(select.value===role)choice.textContent='Не удалось проверить подборку. Выберите профессию ещё раз.'}
    };
    select.onchange();
  } catch {host.textContent='Не удалось загрузить список профессий. Переоткройте интервью.'}
}
function validCorpus(c,role){
  return c.profession===role && c.snapshot_id && arr(c.sources).length && c.sources.every(s=>
    s.snapshot_id===c.snapshot_id && s.profession===role && s.source_id && s.source_version &&
    s.is_mock===false && s.provenance==='real') && c.sources.some(s=>s.text?.trim());
}
async function attachInterviewSources(sid){
  const role=$('ivRole').value;
  const c=await api(query('/scout/corpus',{profession:role,snapshot_id:sid}));
  if(!validCorpus(c,role)||c.snapshot_id!==sid)throw Error('Проверьте выбранную подборку.');
  await saveWithCorpus(c);
  interviewDraft.status='Источники подключены. Теперь можно запросить ответ Expert.';
  renderInterview();
}
async function saveWithCorpus(c){
  if(isExample()||arr(data.sources).length)throw Error('Нельзя заменить существующие основания карты.');
  const level=data.level||'Junior',profession=c.profession;
  const same=profession===data.profession&&data.research_id&&activeMapId;
  const rid=same?data.research_id:(await api('/api/researches',{profession,level})).research_id;
  if(!rid)throw Error('Не удалось создать исследование.');
  const snap=await api('/api/researches/'+enc(rid)+'/snapshots',{scout_snapshot_id:c.snapshot_id});
  if(snap.research_id!==rid||snap.snapshot_id!==c.snapshot_id)throw Error('Снимок источников не совпадает.');
  const expected=same?data.version:0;
  const map=structuredClone(data);
  Object.assign(map,{profession,level,research_id:rid,snapshot_id:c.snapshot_id,
    scout_snapshot_id:c.snapshot_id,sources:c.sources,version:expected+1});
  map.nodes.find(n=>n.kind==='profession').title=profession;
  if(!same)delete map.agent_profile;
  const saved=await api('/api/maps',{research_id:rid,snapshot_id:c.snapshot_id,expected_version:expected,version:map.version,map});
  const read=await api('/api/maps/'+enc(saved.map_id));
  if(read.id!==saved.map_id||read.snapshot_id!==c.snapshot_id||read.research_id!==rid||read.map.sources?.length!==c.sources.length)
    throw Error('Не удалось подтвердить сохранение источников.');
  const draft=interviewDraft, layoutBefore=view;
  load(read,saved.map_id);
  view=layoutBefore;reveal();layout();transform();inspect();remember();
  interviewDraft=draft;
  selectedCorpus=c;
  work=restoreWork(data);
  recent(saved.map_id);
}
function renderInterview() {
  const historyRows = messages()
    .slice(-6)
    .map((m) => `<small>${m.speaker === 'interviewer' ? 'Вопрос' : 'Ответ'} · ${esc(m.text.slice(0, 140))}${m.text.length > 140 ? '…' : ''}</small>`)
    .join('<br>');
  const hasServer = Boolean(data.research_id && data.snapshot_id && !offline);
  const hasSources = arr(data.sources).length > 0;
  modal(
    'Интервью с экспертом',
    `<p class="muted-note">Задайте вопрос, получите ответ и добавьте действие в карту.</p>
     ${hasSources ? '<details><summary>Источники · '+data.sources.length+' · '+esc(data.profession)+'</summary>'+data.sources.map(s=>sourceCard(s,s.source_id,true)).join('')+'</details>' : '<div class="box" id="ivPicker">Проверяем доступные источники…</div>'}
     ${historyRows ? `<div class="box">${historyRows}</div>` : ''}
     <label>Вопрос<textarea id="ivQuestion" placeholder="Например: какими инструментами вы пользуетесь?">${esc(interviewDraft.question)}</textarea></label>
     <div class="row">${btn('interviewSuggest', 'Предложить вопрос', '', 'minor')}${btn('interviewExpert', 'Ответить через Expert', '', 'minor')}</div>
     <label>Ответ<textarea id="ivAnswer" placeholder="Запишите слова специалиста">${esc(interviewDraft.answer)}</textarea></label>
     <small id="ivStatus">${esc(interviewDraft.status || '')}</small>
     <div class="row">${btn('addInterviewRound', 'Добавить в карту', '', 'primary')}${btn('close', 'Закрыть', '', 'minor')}</div>
     <p class="muted-note">Реплик в интервью — ${messages().length}</p>`,
  );
  if (!hasServer || !hasSources || isExample()) {
    $('body').querySelector('[data-do=interviewExpert]').disabled=true;
    if (isExample() || hasSources) $('ivStatus').textContent='Для ответа Expert откройте серверную карту с проверенными источниками.';
    else sourcePicker($('ivPicker'));
  }
  $('ivQuestion').oninput=e=>{
    interviewDraft.question=e.target.value;
    clearAnswerProof();
  };
  $('ivAnswer').oninput=e=>{
    interviewDraft.answer=e.target.value;
    clearAnswerProof();
  };
}
function clearAnswerProof(){
  if(!interviewDraft.proof)return;
  interviewDraft.proof=null;
  interviewDraft.mode='manual';
  interviewDraft.status='Текст изменён. Ответ будет сохранён без прежних ссылок.';
  $('ivStatus').textContent=interviewDraft.status;
}
function openInterview() {
  if (offline) {
    modal('Интервью', '<p>Интервью доступно в запущенной сборке (/blueprint). В автономном файле можно добавлять блоки вручную.</p>' + btn('close', 'Закрыть', '', 'minor'));
    return;
  }
  renderInterview();
}
async function interviewSuggest() {
  if (offline) throw Error('Предложение вопроса доступно в запущенной сборке.');
  interviewDraft.status = 'Запрашиваем вопрос у Interviewer…';
  renderInterview();
  try {
    const r = await api('/api/ai/question', {
      message: interviewDraft.question || 'Предложи следующий вопрос о конкретном рабочем действии.',
      history: interviewHistory(),
      functions: currentFunctionTitles().length ? currentFunctionTitles() : [data.profession],
    });
    clearAnswerProof();
    interviewDraft.question = r.question || '';
    interviewDraft.status = `Вопрос предложен Interviewer (${r.mode || 'агент'}).`;
    renderInterview();
  } catch (error) {
    interviewDraft.status = 'Не удалось получить вопрос: ' + error.message;
    renderInterview();
  }
}
async function interviewExpert() {
  if (!data.research_id || !data.snapshot_id) throw Error('Сначала сохраните карту на сервере (кнопка «Сохранить»), чтобы Expert мог работать со снимком.');
  if (!arr(data.sources).length) throw Error('Expert работает по источникам снимка — у этой карты источников нет. Введите ответ вручную.');
  interviewDraft.question = ($('ivQuestion')?.value || interviewDraft.question || '').trim();
  if (!interviewDraft.question) throw Error('Сначала введите или предложите вопрос.');
  interviewDraft.status = 'Спрашиваем Expert…';
  renderInterview();
  try {
    const r = await api('/api/ai/answer', {
      profession: data.profession,
      research_id: data.research_id,
      snapshot_id: data.snapshot_id,
      scout_snapshot_id: data.scout_snapshot_id || null,
      question: interviewDraft.question,
      persona: data.agent_profile || { functions: currentFunctionTitles(), evidence_ids: [] },
      facts: [],
      history: interviewHistory(),
    });
    if(!r.answer?.trim() || (r.evidence_ids||[]).some(id=>!data.sources.some(s=>s.source_id===id)))throw Error('Проверьте ответ и источники Expert.');
    interviewDraft.answer = r.answer;
    interviewDraft.mode = r.mode === 'extractive' ? 'цитата Scout' : r.mode === 'ollama' ? 'ollama' : 'synthetic';
    interviewDraft.proof = { ids: r.evidence_ids || [], action: r.action || derivedAction(r.answer) };
    interviewDraft.status = 'Ответ получен от Expert (' + (r.mode || 'агент') + ').';
    renderInterview();
  } catch (error) {
    interviewDraft.status = 'Expert недоступен: ' + error.message + ' Введите ответ вручную.';
    renderInterview();
  }
}
function addInterviewRound() {
  const question = ($('ivQuestion')?.value || interviewDraft.question || '').trim();
  const answer = ($('ivAnswer')?.value || interviewDraft.answer || '').trim();
  if (!question || !answer) throw Error('Введите вопрос и ответ.');
  if (!data.interview) data.interview = { mode: 'manual', messages: [] };
  if (!Array.isArray(data.interview.messages)) data.interview.messages = [];
  const msgs = data.interview.messages;
  let maxN = 0;
  for (const m of msgs) {
    const match = /^M(\d+)$/.exec(String(m.id || ''));
    if (match) maxN = Math.max(maxN, Number(match[1]));
  }
  const qId = 'M' + (maxN + 1), aId = 'M' + (maxN + 2);
  const speaker = interviewDraft.mode === 'manual' ? 'specialist' : 'persona';
  const proofIds = interviewDraft.proof?.ids || [];
  msgs.push({ id: qId, speaker: 'interviewer', text: question, version: 1, is_mock: false });
  msgs.push({ id: aId, speaker, text: answer, source_ids: proofIds, version: 1, is_mock: false });
  const rootId = root.id;
  let fnRaw = data.nodes.find((n) => n.kind === 'function' && currentFunctionId() === n.id) || data.nodes.find((n) => n.kind === 'function');
  if (!fnRaw) {
    fnRaw = {
      id: 'u-' + crypto.randomUUID().slice(0, 8), parent_id: rootId, kind: 'function', title: 'Основная деятельность', context: '', expected_result: '',
      operationality: 'uncertain', review_status: 'needs_review', origin: 'manual', is_mock: false,
      evidence: { evidence_message_ids: [], evidence_source_ids: [], quotes: [] },
    };
    data.nodes.push(fnRaw);
  }
  let taskRaw = data.nodes.find((n) => n.kind === 'task' && n.parent_id === fnRaw.id && ((chosen.depth === 2 && chosen.id === n.id) || (chosen.depth === 3 && chosen.parent_id === n.id))) || data.nodes.find((n) => n.kind === 'task' && n.parent_id === fnRaw.id);
  if (!taskRaw) {
    taskRaw = {
      id: 'u-' + crypto.randomUUID().slice(0, 8), parent_id: fnRaw.id, kind: 'task', title: 'Задачи из интервью', context: '', expected_result: '',
      operationality: 'uncertain', review_status: 'needs_review', origin: 'manual', is_mock: false,
      evidence: { evidence_message_ids: [], evidence_source_ids: [], quotes: [] },
    };
    data.nodes.push(taskRaw);
  }
  const actionTitle = String(interviewDraft.proof?.action || derivedAction(answer) || answer).trim().slice(0, 220) || 'Действие из интервью';
  const dup = data.nodes.find((n) => n.kind === 'action' && similarActionText(n.title || '', actionTitle));
  let actionId;
  if (dup) {
    actionId = dup.id;
    dup.evidence = dup.evidence || { evidence_message_ids: [], evidence_source_ids: [], quotes: [] };
    dup.evidence.evidence_message_ids = [...new Set([...(dup.evidence.evidence_message_ids || []), aId])];
    const evidenceSourceIds = proofIds.filter((id) => arr(data.sources).some((s) => (s.source_id ?? s.id) === id));
    dup.evidence.evidence_source_ids = [...new Set([...(dup.evidence.evidence_source_ids || []), ...evidenceSourceIds])];
    dup.evidence.quotes = (dup.evidence.evidence_message_ids || []).map((id) => msgs.find((m) => m.id === id)?.text || answer);
  } else {
    actionId = 'u-' + crypto.randomUUID().slice(0, 8);
    const evidenceSourceIds = proofIds.filter((id) => arr(data.sources).some((s) => (s.source_id ?? s.id) === id));
    data.nodes.push({
      id: actionId, parent_id: taskRaw.id, kind: 'action', title: actionTitle, context: '', expected_result: '',
      operationality: 'uncertain', review_status: 'needs_review', origin: 'manual', is_mock: false,
      evidence: { evidence_message_ids: [aId], evidence_source_ids: evidenceSourceIds, quotes: [answer] },
    });
  }
  data.interview.mode = msgs.some((m) => m.speaker === 'persona') ? 'synthetic' : 'manual';
  data.edit_kind = 'edited';
  dirty = true;
  const rebuilt = normalize({ ...data, nodes: data.nodes });
  data = rebuilt.map;
  nodes = rebuilt.index;
  root = rebuilt.top;
  chosen = nodes.get(actionId) || root;
  interviewDraft = { question: '', answer: '', mode: 'manual', proof: null, status: dup ? `Реплика добавлена к существующему действию «${actionTitle}».` : `Действие «${actionTitle}» добавлено в карту.` };
  persistBlank();
  reveal();
  layout();
  inspect();
  remember();
  renderInterview();
  toast(interviewDraft.status);
  autoAttachZun(actionId, answer).catch((error) => {
    toast(
      `Действие добавлено, но ЗУН не подобраны автоматически: ${error.message}. Нажмите «Предложить ЗУН» в инспекторе.`,
    );
  });
}
let npSuggestSeq = 0;
let npSuggestTimer = null;
let npTouched = { queries: false, tags: false };
function openAddProfession() {
  npSuggestSeq++;
  clearTimeout(npSuggestTimer);
  npTouched = { queries: false, tags: false };
  modal(
    'Новая профессия',
    `<p class="muted-note">Введите название — поисковые запросы для «Работы России» и теги Habr Q&A подберутся автоматически по названию. При желании их можно поправить.</p>
     <label>Название профессии<input id="npName" placeholder="Например, DevOps Engineer" autocomplete="off"></label>
     <small id="npHint" class="muted-note"></small>
     <details open><summary>Запросы и теги (подбираются автоматически)</summary>
     <label>Поисковые запросы для Работы России<input id="npQueries" placeholder="Подождите, подберём…"></label>
     <label>Теги Habr Q&A<input id="npTags" placeholder="Подождите, подберём…"></label>
     </details>
     <div class="row" style="flex-wrap:wrap">${btn('suggestProfession', 'Подобрать заново', '', 'minor')}${btn('saveProfession', 'Добавить профессию', '', 'primary')}${btn('close', 'Отмена', '', 'minor')}</div>`,
  );
  const name = $('npName');
  const queries = $('npQueries');
  const tags = $('npTags');
  if (name) {
    name.oninput = () => {
      clearTimeout(npSuggestTimer);
      const value = name.value.trim();
      const hint = $('npHint');
      if (value.length < 2) {
        if (hint) hint.textContent = '';
        return;
      }
      if (hint) hint.textContent = 'Подбираем запросы и теги…';
      npSuggestTimer = setTimeout(() => {
        if (!document.body.contains(name)) return;
        suggestProfession().catch((error) => {
          const note = $('npHint');
          if (note) note.textContent = 'Не удалось подобрать автоматически: ' + error.message + '. Можно заполнить поля вручную.';
        });
      }, 600);
    };
  }
  if (queries) queries.oninput = () => { npTouched.queries = true; };
  if (tags) tags.oninput = () => { npTouched.tags = true; };
  setTimeout(() => name?.focus(), 30);
}
async function suggestProfession() {
  if (offline) return;
  const name = ($('npName')?.value || '').trim();
  const hint = $('npHint');
  if (!name || name.length < 2) {
    if (hint) hint.textContent = 'Введите название профессии (минимум 2 символа).';
    return;
  }
  const seq = ++npSuggestSeq;
  if (hint) hint.textContent = 'Подбираем запросы и теги…';
  const r = await api('/scout/professions/suggest', { name });
  if (seq !== npSuggestSeq || !$('npName') || ($('npName').value || '').trim() !== name) return;
  if (!npTouched.queries && $('npQueries')) $('npQueries').value = arr(r.queries).join(', ');
  if (!npTouched.tags && $('npTags')) $('npTags').value = arr(r.tags).join(', ');
  if (hint) {
    hint.textContent = r.mode === 'ollama'
      ? 'Запросы и теги подобраны автоматически (Ollama) — проверьте и при необходимости поправьте.'
      : 'Запросы и теги подобраны автоматически по названию — проверьте и при необходимости поправьте.';
  }
}
async function saveProfession() {
  const name = ($('npName')?.value || '').trim();
  const split = (value) => String(value || '').split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
  if (!name) throw Error('Укажите название профессии.');
  if (!split($('npQueries')?.value).length || !split($('npTags')?.value).length) {
    await suggestProfession().catch(() => {});
  }
  const queries = split($('npQueries')?.value);
  const tags = split($('npTags')?.value);
  const saved = await api('/scout/professions', { name, queries, tags });
  $('dialog').close();
  toast(`Профессия «${saved.name || name}» добавлена. Выберите её в списке и запустите сбор.`);
  window._newProfession = saved.name || name;
  selectedCorpus = null;
  work = null;
  await research(true);
  window._newProfession = null;
}

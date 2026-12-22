function help() {
  modal(
    'Навигация по карте',
    `<p>Потяните свободное поле, чтобы переместить карту. Колесо меняет масштаб. Перетащите карточку на свободное место для изменения раскладки. Чтобы перенести задачу, бросьте её на другую функцию и подтвердите новый путь.</p>
 <p>Стрелка сворачивает и раскрывает ветвь. Кнопка «+» на карточке или клавиша Insert добавляет дочерний узел либо ЗУН. Поиск по названию или ID открывает даже скрытый узел. Путь под картой ведёт к родителям.</p>
 <p>Нажмите / для поиска, Enter для перехода, + или − для масштаба, 0 для обзора. Стрелки перемещают холст.</p>
 <p>В инспекторе действия можно раскрыть обоснования и добавить знания, умения и навыки. Сохраните изменения перед сменой карты. Раскладка хранится в браузере отдельно для каждой версии.</p>
 ${btn('arrange', 'Восстановить раскладку')}`,
  );
}
async function fromFile(file) {
  if (!file || busy) return;
  if (file.size > 30000000) throw Error('Файл больше 30 МБ.');
  let input;
  try {
    input = JSON.parse(await file.text());
  } catch {
    throw Error('Не удалось прочитать JSON. Проверьте формат файла.');
  }
  normalize(input);
  if (!(await canReplace())) return;
  ++opening;
  keepDraft();
  load(input);
  work = null;
  selectedCorpus = null;
  toast('Карта открыта из файла');
}
$('file').onchange = (e) => {
  fromFile(e.target.files[0]).catch(fail);
  e.target.value = '';
};
window.ondragover = (e) => {
  e.preventDefault();
  if (!$('dialog').open) document.body.classList.add('drop');
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drop');
};
window.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove('drop');
  if (!$('dialog').open) fromFile(e.dataTransfer.files[0]).catch(fail);
};
async function canReplace() {
  if (!dirty) return true;
  const dialog = document.createElement('dialog');
  dialog.className = 'leave';
  dialog.innerHTML = `<form method="dialog"><h2>Сохранить изменения карты?</h2>
  <p>Если перейти без сохранения, правки текущей карты будут потеряны. Черновики интервью доступны только в этой вкладке.</p>
  <div class="row"><button class="primary" value="save">Сохранить</button>
  <button class="secondary" value="cancel" autofocus>Отменить переход</button>
  <button value="discard">Перейти без сохранения</button></div></form>`;
  document.body.append(dialog);
  const choice = await new Promise((resolve) => {
    dialog.onclose = () => resolve(dialog.returnValue);
    dialog.showModal();
  });
  dialog.remove();
  if (choice !== 'save') return choice === 'discard';
  busy = true;
  try {
    if (offline || isExample() || !data.research_id || !data.snapshot_id) {
      download();
      markDirty(false);
    } else await save();
    return !dirty;
  } catch (err) {
    fail(err);
    return false;
  } finally {
    busy = false;
  }
}
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
const actions = {
  home,
  launch:launchStudy,
  collect:async()=>{await research(true,true)},
  retrySources:()=>{homeSources()},
  retryHistory:()=>{historyList()},
  summary:async id=>{await remote(id);if(activeMapId===id)resultView()},
  readAction,showAction,
  newOutcome:id=>{showAction(id);addZ()},
  map: () => {
    screenPage('map');
    keepInFrame();
  },
  agents: () => { openAgents().catch(fail); },
  resumeInterview: () => interview(),
  persona: () => agent('persona'),
  addNode,
  child: addNode,
  createNode,
  corpusPage,
  record: showRecord,
  reloadSource: () => {
    fetchCorpus().catch(fail);
  },
  preview: () => showRecord(0),
  decision,
  applyDecision,
  edit,
  applyEdit,
  removeNode,
  confirmRemove,
  moveTask,
  confirmMove,
  undoMove,
  evidence,
  linkSource,
  verify,
  panel: () => {
    document.body.classList.toggle('hide');
    keepInFrame();
  },
  select: (id) => select(id),
  jump: (id) => select(id, true),
  fold,
  overview,
  center: () => {
    if (small.matches) document.body.classList.add('hide');
    center();
  },
  minus: () => zoom(view.z - 0.125),
  plus: () => zoom(view.z + 0.125),
  reset: () => zoom(1),
  arrange: () => {
    view.offsets = [];
    overview();
    $('dialog').close();
  },
  open: openMenu,
  file: () => $('file').click(),
  demo: () => {
    keepDraft();
    load(demo());
    work = null;
    selectedCorpus = null;
  },
  close: () => $('dialog').close(),
  export: () =>
    modal(
      'Экспорт карты',
      '<p>Скачайте текущую карту с обоснованиями и связанными ЗУН.</p><div class="row">' +
        btn('json', 'JSON для редактора', '', 'primary') +
        btn('md', 'Отчёт Markdown') +
        '</div>',
    ),
  json: () => download(),
  md: () => download('md'),
  meta: metadata,
  save,
  lookup,
  remote,
  help,
  addZ,
  attach,
  research: () => research(true),
  new: () => research(true),
  snapshot: () => { openAgents(true).catch(fail); },
  refresh: () => {
    fetchCorpus(true).catch(fail);
  },
  suggest: () => agent(false),
  respond: () => agent(true),
  more: ()=>addRound(),
  compose: ()=>compose(),
};
$('dialog').oncancel = (e) => {
  ++opening;
  if (busy) e.preventDefault();
};
document.addEventListener('click', async (e) => {
  if (!e.target.closest('.find')) $('matches').hidden = true;
  const target = e.target.closest('button[data-do]');
  if (!target) return;
  if (busy) {
    return;
  }
  const lookupId = target.dataset.do === 'lookup' ? $('ref').value.trim() : '';
  if (dirty && (['remote', 'demo', 'compose','launch','summary'].includes(target.dataset.do) || lookupId.startsWith('map-'))) {
    if (!(await canReplace())) return;
    if (target.dataset.do === 'compose') interview();
  }
  $('problem').hidden = true;
  if (target.dataset.do === 'remote') {
    const token = opening + 1;
    target.setAttribute('aria-busy', 'true');
    try {
      await remote(target.dataset.id);
    } catch (err) {
      if (token === opening) fail(err);
    } finally {
      target.removeAttribute('aria-busy');
    }
    return;
  }
  ++opening;
  const html = target.innerHTML;
  try {
    const result = actions[target.dataset.do](lookupId || target.dataset.id);
    if (result?.then) {
      busy = true;
      if (target.isConnected) {
        target.disabled = true;
        target.textContent = 'Подождите…';
      }
      $('body').inert = true;
      $('content').inert = true;
      await result;
    }
  } catch (err) {
    fail(err);
  } finally {
    if (busy) {
      busy = false;
      $('body').inert = false;
      $('content').inert = false;
      if (target.isConnected) {
        target.innerHTML = html;
        target.disabled = false;
      }
    }
  }
});
load(demo());
if (!offline) {
  const id = new URLSearchParams(location.search).get('map');
  if (id) remote(id).catch(fail);
  else home();
}

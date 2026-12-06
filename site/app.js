/* MODEUS Blueprint — визуальный прототип конструктора */
(function () {
  "use strict";

  var NODE_W = 154;
  var NODE_H = 60;
  var BOARD_W = 1240;
  var BOARD_H = 820;
  var STORAGE_KEY = "modeus.blueprint.v3";

  var BLOCKS = {
    market: {
      code: "SRC-MKT", title: "Рынок", sub: "hh.ru · Habr · SuperJob",
      group: "sources", in: false, out: true,
      desc: "Вакансии, требования и частота навыков в описаниях работодателей.",
      why: "Показывает, что реально спрашивают на рынке сейчас, а не что казалось важным пять лет назад."
    },
    science: {
      code: "SRC-SCI", title: "Наука", sub: "arXiv · OpenAlex · Crossref",
      group: "sources", in: false, out: true,
      desc: "Статьи, препринты, исследовательские темы и цитирования.",
      why: "Даёт ранний сигнал: тема появилась в исследованиях раньше, чем в вакансиях и программах."
    },
    patents: {
      code: "SRC-PAT", title: "Патенты", sub: "ФИПС · Google Patents",
      group: "sources", in: false, out: true,
      desc: "Патенты, заявки и технологические классы.",
      why: "Показывает, какие технологии дошли до стадии защищённого решения и кто их развивает."
    },
    fips: {
      code: "SRC-SW", title: "Программы и БД", sub: "реестр ФИПС",
      group: "sources", in: false, out: true,
      desc: "Зарегистрированные программы для ЭВМ и базы данных.",
      why: "Помогает увидеть инструменты, которые уже стали продуктом, а не остались статьёй."
    },
    procurement: {
      code: "SRC-GOV", title: "Госзакупки", sub: "ЕИС · zakupki.gov.ru",
      group: "sources", in: false, out: true,
      desc: "Закупки, технические задания и требования к исполнителям.",
      why: "Показывает спрос государства и регионов: что заказывают, какие навыки указывают в ТЗ."
    },
    news: {
      code: "SRC-NEWS", title: "Новости", sub: "RSS · Telegram",
      group: "sources", in: false, out: true,
      desc: "Отраслевые новости, анонсы, релизы и обсуждения.",
      why: "Ловит резкие изменения и новые темы, которые ещё не попали в вакансии и статьи."
    },
    standards: {
      code: "SRC-STD", title: "Стандарты", sub: "ФГОС · профстандарты",
      group: "sources", in: false, out: true,
      desc: "Требования к образованию, компетенции и трудовые функции.",
      why: "Задаёт рамку, которую нельзя нарушить при обновлении программы."
    },
    rpd: {
      code: "SRC-RPD", title: "РПД", sub: "PDF · DOCX",
      group: "sources", in: false, out: true,
      desc: "Текущая рабочая программа дисциплины: цели, ЗУН, литература, часы.",
      why: "Показывает, что уже заявлено в программе и с чем нужно сравнивать сигналы."
    },

    extract: {
      code: "EXT", title: "Извлечение", sub: "текст → сущности",
      group: "processing", in: true, out: true,
      desc: "Достаёт навыки, темы, требования и цитаты из неструктурированного текста.",
      why: "Превращает PDF, вакансии и статьи в данные, с которыми можно работать."
    },
    parse: {
      code: "PRS", title: "Парсинг PDF", sub: "разделы · таблицы",
      group: "processing", in: true, out: true,
      desc: "Разбирает РПД на разделы, таблицы, компетенции и оценочные средства.",
      why: "Без структуры модель теряет контекст: что именно относится к знаниям, а что — к литературе."
    },
    qwen: {
      code: "LLM", title: "Qwen", sub: "локальная модель",
      group: "processing", in: true, out: true,
      desc: "Извлекает ЗУН и черновики формулировок по разделам РПД.",
      why: "Локальный запуск снижает зависимость от внешних API и позволяет работать с чувствительными документами."
    },
    normalize: {
      code: "NRM", title: "Нормализация", sub: "единый словарь",
      group: "processing", in: true, out: true,
      desc: "Сводит синонимы и разные формулировки к каноническим навыкам.",
      why: "Без нормализации «Postgres», «PostgreSQL» и «работа с реляционными СУБД» выглядят как три разных сигнала."
    },
    match: {
      code: "MTC", title: "Матчинг", sub: "навык ↔ ЗУН",
      group: "processing", in: true, out: true,
      desc: "Сопоставляет требования рынка с ЗУН и содержанием дисциплины.",
      why: "Показывает, что уже покрыто программой, а что отсутствует."
    },
    coverage: {
      code: "COV", title: "Coverage", sub: "покрытие",
      group: "processing", in: true, out: true,
      desc: "Считает покрытие по спросу, сходству и весам навыков.",
      why: "Даёт измеримую картину вместо субъективного «кажется, этого не хватает»."
    },
    gap: {
      code: "GAP", title: "Разрывы", sub: "missing skills",
      group: "processing", in: true, out: true,
      desc: "Формирует список недостающих навыков и тем.",
      why: "Превращает анализ в конкретные действия: что добавить, усилить или убрать."
    },
    evidence: {
      code: "EVD", title: "Evidence", sub: "цитаты и источники",
      group: "processing", in: true, out: true,
      desc: "Связывает вывод с вакансией, статьёй, патентом или фрагментом РПД.",
      why: "Позволяет проверить рекомендацию, а не верить модели на слово."
    },
    zun: {
      code: "ZUN", title: "ЗУН", sub: "знания · умения · навыки",
      group: "processing", in: true, out: true,
      desc: "Структурирует результаты обучения в проверяемые единицы.",
      why: "ЗУН — единица, из которой собираются РПД, ФОС и матрица компетенций."
    },
    review: {
      code: "REV", title: "Проверка", sub: "методист",
      group: "processing", in: true, out: true,
      desc: "Подтверждает, исправляет или отклоняет предложенные ЗУН.",
      why: "Человек отвечает за качество программы; модель только готовит черновик."
    },
    ltr: {
      code: "LTR", title: "LTR", sub: "ранжирование",
      group: "processing", in: true, out: true,
      desc: "Упорядочивает разрывы по важности и вероятности изменения.",
      why: "Показывает, что чинить первым, если ресурсов на всё не хватает."
    },
    check: {
      code: "CHK", title: "Проверка", sub: "часы · компетенции",
      group: "processing", in: true, out: true,
      desc: "Сверяет часы, компетенции, оценочные средства и литературу.",
      why: "Ловит формальные ошибки до того, как документ уйдёт на согласование."
    },
    gate: {
      code: "GATE", title: "Порог", sub: "2 сигнала · confidence",
      group: "processing", in: true, out: true,
      desc: "Проверяет, что у рекомендации есть минимум два независимых типа источников и достаточная уверенность.",
      why: "Не даёт добавить навык в РПД только потому, что он часто встречается в одном источнике или в ответе модели."
    },
    impact: {
      code: "IMP", title: "Влияние", sub: "программа · часы",
      group: "processing", in: true, out: true,
      desc: "Считает последствия изменения для всей программы: дубли, prerequisites, часы, нагрузку и оборудование.",
      why: "Показывает, где навык уже преподаётся и что придётся снять или перенести, чтобы не раздувать программу."
    },

    rpdProject: {
      code: "DOC-RPD", title: "Проект РПД", sub: "DOCX",
      group: "documents", in: true, out: false,
      desc: "Собранный проект изменений: разделы, ЗУН, литература, часы.",
      why: "Отдаёт готовый документ, а не список советов."
    },
    fos: {
      code: "DOC-FOS", title: "ФОС", sub: "DOCX",
      group: "documents", in: true, out: false,
      desc: "Фонд оценочных средств: задания, критерии, уровни.",
      why: "Закрывает контур контроля результатов обучения."
    },
    matrix: {
      code: "DOC-MTX", title: "Матрица", sub: "компетенции",
      group: "documents", in: true, out: false,
      desc: "Матрица соответствия компетенций и дисциплин.",
      why: "Показывает вклад дисциплины в программу и помогает пройти проверку."
    },
    annotation: {
      code: "DOC-ANN", title: "Аннотация", sub: "DOCX",
      group: "documents", in: true, out: false,
      desc: "Краткое описание дисциплины для учебного плана и сайта.",
      why: "Нужна для сборки образовательной программы и информирования студентов."
    },
    report: {
      code: "DOC-ACC", title: "Отчёт", sub: "аккредитация",
      group: "documents", in: true, out: false,
      desc: "Пакет доказательств и расчётов для аккредитации.",
      why: "Собирает разрозненные подтверждения в один проверяемый документ."
    },
    dossier: {
      code: "DOC-CASE", title: "Дело", sub: "пакет на утверждение",
      group: "documents", in: true, out: false,
      desc: "Текущая версия, redline «было / стало», evidence, влияние на программу, лист согласования и версия.",
      why: "Это не отчёт, а документ, с которым методист идёт на кафедру и в учебно-методическое управление."
    },

    accreditation: {
      code: "PLN-ACC", title: "Аккредитация", sub: "пакет доказательств",
      group: "plans", in: true, out: true,
      desc: "Собирает доказательства под аккредитацию: компетенции, часы, литературу.",
      why: "Следующий сценарий после обновления РПД.", planned: true
    },
    employer: {
      code: "PLN-EMP", title: "Работодатель", sub: "валидация",
      group: "plans", in: true, out: true,
      desc: "Подтверждение навыков работодателем или отраслевым экспертом.",
      why: "Внешняя проверка, а не только анализ вакансий.", planned: true
    },
    passport: {
      code: "PLN-STU", title: "Паспорт ЗУН", sub: "студент",
      group: "plans", in: true, out: true,
      desc: "Карта освоенных результатов и траектория студента.",
      why: "Связывает программу с индивидуальным прогрессом.", planned: true
    },
    marketplace: {
      code: "PLN-MKT", title: "Маркетплейс", sub: "шаблоны",
      group: "plans", in: true, out: true,
      desc: "Готовые сценарии для кафедр: аккредитация, быстрый скан, минимальные изменения.",
      why: "Масштабирование без ручной настройки для каждой программы.", planned: true
    }
  };

  var GROUPS = [
    { id: "sources", title: "Источники" },
    { id: "processing", title: "Обработка" },
    { id: "documents", title: "Документы" },
    { id: "plans", title: "Планы" }
  ];
  var GROUP_LABEL = { sources: "Источник", processing: "Обработка", documents: "Документ", plans: "План" };

  var TEMPLATES = {
    change: {
      name: "Изменение РПД",
      note: "Источники → разрыв → порог → влияние на программу → дело об изменении.",
      nodes: [
        { block: "market", x: 20, y: 40 },
        { block: "science", x: 20, y: 170 },
        { block: "rpd", x: 20, y: 300 },
        { block: "extract", x: 188, y: 170 },
        { block: "normalize", x: 356, y: 170 },
        { block: "match", x: 524, y: 170 },
        { block: "gap", x: 692, y: 170 },
        { block: "evidence", x: 188, y: 430 },
        { block: "gate", x: 356, y: 430 },
        { block: "impact", x: 524, y: 430 },
        { block: "dossier", x: 692, y: 430 }
      ],
      edges: [[0, 3], [1, 3], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10]]
    },
    rpd: {
      name: "Обновление РПД",
      note: "Рынок + стандарты + текущая РПД → разрывы и доказательства.",
      nodes: [
        { block: "standards", x: 20, y: 80 },
        { block: "market", x: 20, y: 230 },
        { block: "rpd", x: 20, y: 380 },
        { block: "extract", x: 196, y: 230 },
        { block: "normalize", x: 372, y: 230 },
        { block: "match", x: 548, y: 230 },
        { block: "coverage", x: 724, y: 80 },
        { block: "gap", x: 724, y: 250 },
        { block: "evidence", x: 724, y: 420 }
      ],
      edges: [[0, 3], [1, 3], [2, 3], [3, 4], [4, 5], [5, 6], [5, 7], [7, 8]]
    },
    quick: {
      name: "Быстрый скан",
      note: "Минимум: рынок и наука → покрытие и разрывы.",
      nodes: [
        { block: "market", x: 30, y: 120 },
        { block: "science", x: 30, y: 300 },
        { block: "extract", x: 250, y: 210 },
        { block: "match", x: 470, y: 210 },
        { block: "coverage", x: 690, y: 90 },
        { block: "gap", x: 690, y: 300 }
      ],
      edges: [[0, 2], [1, 2], [2, 3], [3, 4], [3, 5]]
    },
    zun: {
      name: "ЗУН из РПД",
      note: "PDF → Qwen → нормализация → проверка → проект документа.",
      nodes: [
        { block: "rpd", x: 20, y: 100 },
        { block: "parse", x: 196, y: 100 },
        { block: "qwen", x: 372, y: 100 },
        { block: "normalize", x: 548, y: 100 },
        { block: "match", x: 548, y: 320 },
        { block: "review", x: 372, y: 320 },
        { block: "zun", x: 196, y: 320 },
        { block: "rpdProject", x: 20, y: 320 }
      ],
      edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7]]
    },
    accreditation: {
      name: "Аккредитация",
      note: "Стандарты и доказательства → проверка → матрица и отчёт.",
      nodes: [
        { block: "standards", x: 20, y: 80 },
        { block: "evidence", x: 20, y: 240 },
        { block: "rpd", x: 20, y: 400 },
        { block: "check", x: 250, y: 240 },
        { block: "coverage", x: 480, y: 100 },
        { block: "matrix", x: 480, y: 350 },
        { block: "report", x: 710, y: 240 }
      ],
      edges: [[0, 3], [1, 3], [2, 3], [3, 4], [3, 5], [4, 6], [5, 6]]
    },
    minimal: {
      name: "Минимум",
      note: "Три блока, чтобы показать базовый путь сигнала.",
      nodes: [
        { block: "market", x: 60, y: 240 },
        { block: "coverage", x: 330, y: 240 },
        { block: "gap", x: 600, y: 240 }
      ],
      edges: [[0, 1], [1, 2]]
    }
  };

  var state = {
    template: "change",
    name: "Изменение РПД",
    nodes: [],
    edges: [],
    selected: null,
    selectedEdge: null,
    connecting: null,
    running: false,
    scenarioStep: 0,
    seq: 1
  };

  var saveTimer = null;
  var edgeRaf = 0;
  var toastTimer = null;
  var tipTimer = null;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  var els = {};
  var boardRectCache = null;

  document.addEventListener("DOMContentLoaded", function () {
    els = {
      templates: $("#templateList"),
      palette: $("#palette"),
      nodes: $("#bpNodes"),
      edges: $("#bpEdges"),
      edgeLayer: $("#edgeLayer"),
      pulseLayer: $("#pulseLayer"),
      board: $("#bpBoard"),
      scroll: $("#bpScroll"),
      empty: $("#bpEmpty"),
      name: $("#blueprintName"),
      titleName: $("#titleBlockName"),
      state: $("#bpState"),
      runBtn: $("#runBtn"),
      runLabel: $("#runLabel"),
      resetBtn: $("#resetBtn"),
      jsonBtn: $("#jsonBtn"),
      inspector: $("#inspector"),
      result: $("#resultPanel"),
      scenario: $("#scenarioList"),
      log: $("#bpLog"),
      statusRight: $("#statusRight"),
      saveState: $("#saveState"),
      tip: $("#tip"),
      toast: $("#toast"),
      helpBtn: $("#helpBtn"),
      helpDialog: $("#helpDialog"),
      jsonDialog: $("#jsonDialog"),
      jsonOut: $("#jsonOut"),
      copyJsonBtn: $("#copyJsonBtn")
    };

    renderTemplates();
    renderPalette();
    bindShell();
    loadSavedOrTemplate();
    window.MODEUS_BP = {
      state: state,
      blocks: BLOCKS,
      templates: TEMPLATES,
      loadTemplate: loadTemplate,
      addNode: addNode,
      run: runBlueprint,
      getJSON: buildJSON
    };
    document.documentElement.setAttribute("data-bp-ready", "1");
  });

  /* ---------- Templates ---------- */
  function renderTemplates() {
    els.templates.innerHTML = "";
    Object.keys(TEMPLATES).forEach(function (key) {
      var t = TEMPLATES[key];
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "template-btn" + (state.template === key ? " is-active" : "");
      btn.innerHTML = '<span class="template-btn__name">' + esc(t.name) + '</span><span class="template-btn__count">' + t.nodes.length + '</span>';
      btn.title = t.note;
      btn.addEventListener("click", function () { loadTemplate(key); });
      els.templates.appendChild(btn);
    });
  }

  function loadTemplate(key, opts) {
    if (state.running) {
      toast("Дождитесь окончания запуска");
      return;
    }
    var t = TEMPLATES[key];
    if (!t) return;
    state.template = key;
    state.name = t.name;
    state.nodes = t.nodes.map(function (n) {
      return { id: "n" + (state.seq++), block: n.block, x: n.x, y: n.y };
    });
    state.edges = t.edges.map(function (pair) {
      return { id: "e" + (state.seq++), from: state.nodes[pair[0]].id, to: state.nodes[pair[1]].id };
    });
    state.selected = null;
    state.selectedEdge = null;
    state.scenarioStep = 0;
    state.running = false;
    renderTemplates();
    renderAll();
    resetLog("Шаблон «" + t.name + "» загружен. Запустите схему.");
    saveNow();
    if (!opts || !opts.silent) toast("Шаблон: " + t.name);
  }

  /* ---------- Palette ---------- */
  function renderPalette() {
    els.palette.innerHTML = "";
    GROUPS.forEach(function (group) {
      var blocks = Object.keys(BLOCKS).filter(function (id) { return BLOCKS[id].group === group.id; });
      if (!blocks.length) return;
      var wrap = document.createElement("div");
      wrap.className = "palette-group";
      wrap.innerHTML = '<div class="palette-group__title">' + esc(group.title) + '</div>';
      var grid = document.createElement("div");
      grid.className = "palette-grid";
      blocks.forEach(function (id) {
        var block = BLOCKS[id];
        var chip = document.createElement("button");
        chip.type = "button";
        chip.className = "palette-chip";
        chip.dataset.block = id;
        chip.dataset.planned = block.planned ? "1" : "0";
        chip.draggable = !state.running;
        chip.innerHTML = '<span class="palette-chip__code">' + esc(block.code) + '</span><span class="palette-chip__name">' + esc(block.title) + '</span>';
        chip.setAttribute("aria-label", block.title + ". " + block.desc);
        chip.addEventListener("dragstart", function (e) {
          if (state.running) { e.preventDefault(); return; }
          e.dataTransfer.setData("text/plain", id);
          e.dataTransfer.effectAllowed = "copy";
          chip.classList.add("is-dragging");
        });
        chip.addEventListener("dragend", function () { chip.classList.remove("is-dragging"); });
        chip.addEventListener("click", function () {
          if (state.running) { toast("Дождитесь окончания запуска"); return; }
          var spot = findFreeSpot(els.scroll.scrollLeft + 70, els.scroll.scrollTop + 70);
          addNode(id, spot.x, spot.y);
        });
        chip.addEventListener("mouseenter", function (e) { showTip(block, e.clientX, e.clientY); });
        chip.addEventListener("mousemove", function (e) { positionTip(e.clientX, e.clientY); });
        chip.addEventListener("mouseleave", hideTip);
        chip.addEventListener("focus", function () {
          var r = chip.getBoundingClientRect();
          showTip(block, r.right + 8, r.top);
        });
        chip.addEventListener("blur", hideTip);
        grid.appendChild(chip);
      });
      wrap.appendChild(grid);
      els.palette.appendChild(wrap);
    });
  }

  /* ---------- Nodes ---------- */
  function renderNodes() {
    els.nodes.innerHTML = "";
    state.nodes.forEach(function (node) {
      var block = BLOCKS[node.block];
      var el = document.createElement("div");
      el.className = "bp-node" +
        (state.selected === node.id ? " is-selected" : "") +
        (block.planned ? " is-planned" : "") +
        (node.fresh ? " is-new" : "");
      el.dataset.id = node.id;
      el.dataset.block = node.block;
      el.style.left = node.x + "px";
      el.style.top = node.y + "px";
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", block.title + ". " + block.desc + " " + block.why);
      el.innerHTML =
        '<span class="bp-node__code">' + esc(block.code) + '</span>' +
        '<span class="bp-node__title">' + esc(block.title) + '</span>' +
        '<span class="bp-node__sub">' + esc(block.sub) + '</span>' +
        '<button class="bp-node__del" type="button" title="Удалить блок" aria-label="Удалить блок">×</button>' +
        (block.in ? '<span class="bp-port bp-port--in" data-port="in" data-id="' + node.id + '" title="Вход"></span>' : "") +
        (block.out ? '<span class="bp-port bp-port--out" data-port="out" data-id="' + node.id + '" title="Выход: потяните к входу другого блока"></span>' : "");

      node.fresh = false;

      el.addEventListener("pointerdown", function (e) { startNodeDrag(e, el, node); });
      el.addEventListener("click", function (e) {
        if (e.target.closest(".bp-port") || e.target.closest(".bp-node__del")) return;
        selectNode(node.id);
      });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectNode(node.id);
        }
      });
      el.addEventListener("mouseenter", function (e) {
        if (!state.connecting) showTip(block, e.clientX, e.clientY);
      });
      el.addEventListener("mousemove", function (e) {
        if (!state.connecting) positionTip(e.clientX, e.clientY);
      });
      el.addEventListener("mouseleave", hideTip);

      var del = $(".bp-node__del", el);
      if (del) del.addEventListener("click", function (e) {
        e.stopPropagation();
        deleteNode(node.id);
      });

      $$(".bp-port--in", el).forEach(function (port) {
        port.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      });
      $$(".bp-port--out", el).forEach(function (port) {
        port.addEventListener("pointerdown", function (e) { startConnection(e, node); });
      });

      els.nodes.appendChild(el);
    });
    renderEmpty();
    updateStats();
  }

  function selectNode(id) {
    if (state.running) return;
    state.selected = id;
    state.selectedEdge = null;
    $$(".bp-node", els.nodes).forEach(function (el) {
      el.classList.toggle("is-selected", el.dataset.id === id);
    });
    $$(".bp-edge", els.edgeLayer).forEach(function (el) { el.classList.remove("is-selected"); });
    renderInspector();
    hideTip();
  }

  function startNodeDrag(e, el, node) {
    if (state.running) return;
    if (e.button !== 0) return;
    if (e.target.closest(".bp-port") || e.target.closest(".bp-node__del")) return;
    e.preventDefault();
    hideTip();
    selectNode(node.id);

    var startX = e.clientX;
    var startY = e.clientY;
    var origX = node.x;
    var origY = node.y;
    var moved = false;

    function move(ev) {
      var dx = ev.clientX - startX;
      var dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      if (!moved) return;
      node.x = clamp(origX + dx, 8, BOARD_W - NODE_W - 8);
      node.y = clamp(origY + dy, 8, BOARD_H - NODE_H - 8);
      el.style.left = node.x + "px";
      el.style.top = node.y + "px";
      scheduleEdges();
    }

    function up() {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (moved) {
        saveSoon();
        log("Блок «" + BLOCKS[node.block].title + "» перемещён", "muted");
      }
    }

    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  }

  function addNode(blockId, x, y) {
    if (state.running) {
      toast("Дождитесь окончания запуска");
      return;
    }
    var block = BLOCKS[blockId];
    if (!block) return;
    var node = {
      id: "n" + (state.seq++),
      block: blockId,
      x: clamp(Math.round(x), 8, BOARD_W - NODE_W - 8),
      y: clamp(Math.round(y), 8, BOARD_H - NODE_H - 8),
      fresh: true
    };
    state.nodes.push(node);
    state.selected = node.id;
    state.selectedEdge = null;
    state.template = "custom";
    state.name = "Своя схема";
    renderTemplates();
    renderNodes();
    renderEdges();
    renderInspector();
    renderResult();
    renderScenario();
    saveSoon();
    log("Добавлен блок «" + block.title + "»", "accent");
    toast("Добавлен: " + block.title);
  }

  function deleteNode(id) {
    if (state.running) {
      toast("Дождитесь окончания запуска");
      return;
    }
    var node = state.nodes.filter(function (n) { return n.id === id; })[0];
    if (!node) return;
    state.nodes = state.nodes.filter(function (n) { return n.id !== id; });
    state.edges = state.edges.filter(function (e) { return e.from !== id && e.to !== id; });
    state.selected = null;
    state.selectedEdge = null;
    state.template = "custom";
    state.name = "Своя схема";
    renderTemplates();
    renderNodes();
    renderEdges();
    renderInspector();
    renderResult();
    renderScenario();
    saveSoon();
    log("Удалён блок «" + BLOCKS[node.block].title + "»", "warn");
  }

  function findFreeSpot(baseX, baseY) {
    var x = baseX || 60;
    var y = baseY || 80;
    var stepX = 180;
    var stepY = 100;
    for (var i = 0; i < 80; i++) {
      var free = !state.nodes.some(function (n) {
        return Math.abs(n.x - x) < NODE_W + 12 && Math.abs(n.y - y) < NODE_H + 18;
      });
      if (free) return { x: clamp(x, 8, BOARD_W - NODE_W - 8), y: clamp(y, 8, BOARD_H - NODE_H - 8) };
      x += stepX;
      if (x > BOARD_W - NODE_W - 36) {
        x = 60;
        y += stepY;
      }
      if (y > BOARD_H - NODE_H - 36) {
        y = 80;
      }
    }
    return { x: 60, y: 80 };
  }

  /* ---------- Edges / connections ---------- */
  function renderEdges() {
    els.edgeLayer.innerHTML = "";
    var frag = document.createDocumentFragment();
    state.edges.forEach(function (edge) {
      var from = getNode(edge.from);
      var to = getNode(edge.to);
      if (!from || !to) return;
      var d = edgePath(from, to);
      var hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hit.setAttribute("d", d);
      hit.setAttribute("class", "bp-edge-hit");
      hit.dataset.edge = edge.id;
      hit.addEventListener("click", function (e) {
        e.stopPropagation();
        selectEdge(edge.id);
      });
      var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("class", "bp-edge" + (state.selectedEdge === edge.id ? " is-selected" : ""));
      path.dataset.edge = edge.id;
      path.setAttribute("marker-end", "url(#arrow)");
      frag.appendChild(hit);
      frag.appendChild(path);
    });
    els.edgeLayer.appendChild(frag);
  }

  function scheduleEdges() {
    if (edgeRaf) return;
    edgeRaf = requestAnimationFrame(function () {
      edgeRaf = 0;
      renderEdges();
    });
  }

  function edgePath(from, to) {
    var x1 = from.x + NODE_W;
    var y1 = from.y + NODE_H / 2;
    var x2 = to.x;
    var y2 = to.y + NODE_H / 2;
    if (x2 <= x1) {
      var dy = Math.max(54, Math.abs(y2 - y1) * 0.45);
      return "M " + x1 + " " + y1 + " C " + x1 + " " + (y1 + dy) + ", " + x2 + " " + (y2 - dy) + ", " + x2 + " " + y2;
    }
    var dx = Math.max(36, Math.abs(x2 - x1) * 0.45);
    return "M " + x1 + " " + y1 + " C " + (x1 + dx) + " " + y1 + ", " + (x2 - dx) + " " + y2 + ", " + x2 + " " + y2;
  }

  function startConnection(e, node) {
    if (state.running) return;
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    hideTip();
    selectNode(node.id);

    var temp = document.createElementNS("http://www.w3.org/2000/svg", "path");
    temp.setAttribute("class", "bp-edge bp-edge--temp");
    els.edgeLayer.appendChild(temp);
    els.board.classList.add("is-connecting");
    state.connecting = { from: node.id };

    var startX = node.x + NODE_W;
    var startY = node.y + NODE_H / 2;

    function move(ev) {
      var r = els.board.getBoundingClientRect();
      var mx = ev.clientX - r.left;
      var my = ev.clientY - r.top;
      var dx = Math.max(30, Math.abs(mx - startX) * 0.45);
      temp.setAttribute("d", "M " + startX + " " + startY + " C " + (startX + dx) + " " + startY + ", " + (mx - dx) + " " + my + ", " + mx + " " + my);
      var el = document.elementFromPoint(ev.clientX, ev.clientY);
      var target = el && el.closest ? el.closest(".bp-port--in") : null;
      $$(".bp-port--in.is-target").forEach(function (p) { p.classList.remove("is-target"); });
      if (target) target.classList.add("is-target");
    }

    function up(ev) {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      temp.remove();
      els.board.classList.remove("is-connecting");
      state.connecting = null;
      $$(".bp-port--in.is-target").forEach(function (p) { p.classList.remove("is-target"); });
      var el = document.elementFromPoint(ev.clientX, ev.clientY);
      var target = el && el.closest ? el.closest(".bp-port--in") : null;
      if (target) {
        var toId = target.dataset.id;
        if (toId && toId !== node.id) addEdge(node.id, toId);
      }
    }

    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    move(e);
  }

  function addEdge(from, to) {
    if (state.running) return;
    var a = getNode(from);
    var b = getNode(to);
    if (!a || !b) return;
    if (!BLOCKS[a.block].out || !BLOCKS[b.block].in) {
      toast("У одного из блоков нет нужного порта");
      return;
    }
    var exists = state.edges.some(function (e) { return e.from === from && e.to === to; });
    if (exists) {
      toast("Такая связь уже есть");
      return;
    }
    var edge = { id: "e" + (state.seq++), from: from, to: to };
    state.edges.push(edge);
    state.selected = null;
    state.selectedEdge = edge.id;
    state.template = "custom";
    state.name = "Своя схема";
    renderTemplates();
    renderEdges();
    renderInspector();
    renderResult();
    renderScenario();
    updateStats();
    saveSoon();
    log("Связь: «" + BLOCKS[a.block].title + "» → «" + BLOCKS[b.block].title + "»", "accent");
    toast("Связь добавлена");
  }

  function selectEdge(id) {
    if (state.running) return;
    state.selectedEdge = id;
    state.selected = null;
    $$(".bp-node", els.nodes).forEach(function (el) { el.classList.remove("is-selected"); });
    $$(".bp-edge", els.edgeLayer).forEach(function (el) {
      el.classList.toggle("is-selected", el.dataset.edge === id);
    });
    renderInspector();
    hideTip();
  }

  function deleteEdge(id) {
    if (state.running) {
      toast("Дождитесь окончания запуска");
      return;
    }
    state.edges = state.edges.filter(function (e) { return e.id !== id; });
    state.selectedEdge = null;
    state.template = "custom";
    state.name = "Своя схема";
    renderTemplates();
    renderEdges();
    renderInspector();
    renderResult();
    renderScenario();
    updateStats();
    saveSoon();
    log("Связь удалена", "warn");
  }

  function getNode(id) {
    return state.nodes.filter(function (n) { return n.id === id; })[0] || null;
  }

  /* ---------- Inspector ---------- */
  function renderInspector() {
    if (state.selected) {
      var node = getNode(state.selected);
      if (!node) { renderInspectorEmpty(); return; }
      var block = BLOCKS[node.block];
      els.inspector.innerHTML =
        '<div class="inspector__head">' +
          '<div><div class="inspector__code">' + esc(block.code) + '</div>' +
          '<div class="inspector__title">' + esc(block.title) + '</div>' +
          '<p class="inspector__sub">' + esc(block.sub) + '</p></div>' +
        '</div>' +
        '<p class="inspector__desc">' + esc(block.desc) + '</p>' +
        '<div class="inspector__why"><b>Зачем</b>' + esc(block.why) + '</div>' +
        '<div class="inspector__meta">' +
          '<div><dt>Группа</dt><dd>' + esc(GROUP_LABEL[block.group]) + '</dd></div>' +
          '<div><dt>Статус</dt><dd>' + (block.planned ? "план" : "в прототипе") + '</dd></div>' +
          '<div><dt>Вход</dt><dd>' + (block.in ? "есть" : "нет") + '</dd></div>' +
          '<div><dt>Выход</dt><dd>' + (block.out ? "есть" : "нет") + '</dd></div>' +
        '</div>' +
        '<div class="inspector__actions"><button class="btn btn--small btn--danger" type="button" data-action="delete-node">Удалить блок</button></div>';
      var btn = $('[data-action="delete-node"]', els.inspector);
      if (btn) btn.addEventListener("click", function () { deleteNode(node.id); });
      return;
    }

    if (state.selectedEdge) {
      var edge = state.edges.filter(function (e) { return e.id === state.selectedEdge; })[0];
      if (!edge) { renderInspectorEmpty(); return; }
      var from = getNode(edge.from);
      var to = getNode(edge.to);
      if (!from || !to) { renderInspectorEmpty(); return; }
      var a = BLOCKS[from.block];
      var b = BLOCKS[to.block];
      els.inspector.innerHTML =
        '<div class="inspector__head"><div>' +
          '<div class="inspector__code">Связь / поток</div>' +
          '<div class="inspector__title">' + esc(a.title) + ' → ' + esc(b.title) + '</div>' +
          '<p class="inspector__sub">Направление сигнала</p>' +
        '</div></div>' +
        '<p class="inspector__desc">Связь задаёт порядок запуска: результат блока «' + esc(a.title) + '» передаётся в «' + esc(b.title) + '».</p>' +
        '<div class="inspector__why"><b>Зачем</b>Без связи блок останется изолированным и не попадёт в волну запуска.</div>' +
        '<div class="inspector__actions"><button class="btn btn--small btn--danger" type="button" data-action="delete-edge">Удалить связь</button></div>';
      var del = $('[data-action="delete-edge"]', els.inspector);
      if (del) del.addEventListener("click", function () { deleteEdge(edge.id); });
      return;
    }

    renderInspectorEmpty();
  }

  function renderInspectorEmpty() {
    els.inspector.innerHTML = '<div class="inspector__empty">Выберите блок на поле. Здесь будет его описание, зачем он нужен и с чем связан.</div>';
  }

  /* ---------- Result ---------- */
  function metrics() {
    var sourceTypes = {};
    state.nodes.forEach(function (n) {
      if (BLOCKS[n.block].group === "sources") sourceTypes[n.block] = true;
    });
    var sources = state.nodes.filter(function (n) { return BLOCKS[n.block].group === "sources"; }).length;
    var sourceKinds = Object.keys(sourceTypes).length;
    var analysis = state.nodes.filter(function (n) {
      return ["extract", "parse", "qwen", "normalize", "match", "coverage", "gap", "evidence", "zun", "review", "ltr", "check", "gate", "impact"].indexOf(n.block) >= 0;
    }).length;
    var docs = state.nodes.filter(function (n) { return BLOCKS[n.block].group === "documents"; }).length;
    var plans = state.nodes.filter(function (n) { return BLOCKS[n.block].planned; }).length;
    var hasMatch = state.nodes.some(function (n) { return n.block === "match"; });
    var hasCoverage = state.nodes.some(function (n) { return n.block === "coverage"; });
    var hasEvidence = state.nodes.some(function (n) { return n.block === "evidence"; });
    var hasGate = state.nodes.some(function (n) { return n.block === "gate"; });
    var hasImpact = state.nodes.some(function (n) { return n.block === "impact"; });
    var hasDossier = state.nodes.some(function (n) { return n.block === "dossier"; });
    var coverage = 38 + sources * 3 + analysis * 4 + docs * 3;
    if (!hasMatch) coverage = Math.min(coverage, 58);
    if (!hasCoverage) coverage = Math.min(coverage, 64);
    coverage = Math.max(0, Math.min(94, coverage));
    var gaps = state.nodes.length ? Math.max(2, 18 - analysis * 2 - sources) : 0;
    var evidence = sources * 3 + (hasEvidence ? 8 : 0) + (hasMatch ? 4 : 0) + (state.nodes.some(function (n) { return n.block === "rpd"; }) ? 3 : 0);
    var time = state.nodes.length ? (0.8 + state.nodes.length * 0.25 + state.edges.length * 0.1) : 0;
    var confidence = 0.5 + (hasMatch ? 0.12 : 0) + (hasEvidence ? 0.12 : 0) + (state.nodes.some(function (n) { return n.block === "normalize"; }) ? 0.06 : 0) + (state.nodes.some(function (n) { return n.block === "review"; }) ? 0.06 : 0) + (hasGate ? 0.04 : 0) + (hasImpact ? 0.03 : 0);
    confidence = Math.min(0.94, confidence);
    var gatePass = sourceKinds >= 2 && confidence >= 0.62 && hasEvidence;
    var dossierReady = hasDossier && hasGate && hasImpact && gatePass;
    return {
      sources: sources, sourceKinds: sourceKinds, analysis: analysis, docs: docs, plans: plans,
      coverage: coverage, gaps: gaps, evidence: evidence, time: time,
      confidence: confidence, hasMatch: hasMatch, hasCoverage: hasCoverage, hasEvidence: hasEvidence,
      hasGate: hasGate, hasImpact: hasImpact, hasDossier: hasDossier,
      gatePass: gatePass, dossierReady: dossierReady
    };
  }

  function renderResult() {
    var m = metrics();
    if (!state.nodes.length) {
      els.result.innerHTML =
        '<div class="result-grid">' +
          '<div class="result-metric result-metric--wide"><div class="result-metric__label">Покрытие</div><div class="result-metric__value">—</div><div class="result-metric__bar"><span></span></div></div>' +
          '<div class="result-metric"><div class="result-metric__label">Разрывы</div><div class="result-metric__value">—</div></div>' +
          '<div class="result-metric"><div class="result-metric__label">Evidence</div><div class="result-metric__value">—</div></div>' +
        '</div>' +
        '<div class="result-note">Соберите схему или выберите шаблон — появится демонстрационная оценка.</div>';
      return;
    }

    var note = "";
    var noteClass = "";
    var caseHtml = "";

    if (m.hasDossier) {
      if (!m.hasGate) {
        note = '<b>Дело не собрано:</b> добавьте «Порог», иначе изменение нельзя обосновать двумя независимыми сигналами.';
        noteClass = " is-warn";
      } else if (!m.gatePass) {
        note = '<b>Порог не пройден:</b> нужно минимум два независимых типа источников, Evidence и confidence ≥ 0.62.';
        noteClass = " is-warn";
      } else if (!m.hasImpact) {
        note = '<b>Дело не собрано:</b> добавьте «Влияние», чтобы показать дубли, prerequisites и бюджет часов.';
        noteClass = " is-warn";
      } else {
        note = '<b>Дело об изменении собрано.</b> Осталось приложить лист согласования и утвердить версию.';
      }
    } else if (!m.docs) {
      note = '<b>Следующий шаг:</b> добавьте «Проект РПД» или «ФОС», чтобы увидеть контур документа.';
    } else if (!m.hasEvidence) {
      note = '<b>Следующий шаг:</b> добавьте «Evidence», чтобы у рекомендаций появились цитаты и источники.';
      noteClass = " is-warn";
    } else if (m.plans) {
      note = '<b>В схеме ' + m.plans + ' плановых блок(а/ов).</b> Они показывают следующий шаг, но не входят в базовый результат.';
      noteClass = " is-warn";
    } else {
      note = '<b>Схема собрана.</b> Это демонстрационная оценка; реальные цифры появятся после подключения источников.';
    }

    if (m.hasGate) {
      caseHtml += '<div class="result-gate ' + (m.gatePass ? "is-ok" : "is-fail") + '">' +
        '<span>Порог доказательности</span>' +
        '<b>' + m.sourceKinds + ' типа сигналов · ' + (m.gatePass ? "пройден" : "не пройден") + '</b>' +
      '</div>';
    }

    if (m.hasDossier) {
      var checks = [
        ["Источники", m.sourceKinds + " / ≥2", m.sourceKinds >= 2],
        ["Порог", m.gatePass ? "пройден" : "не пройден", m.gatePass],
        ["Влияние", m.hasImpact ? "учтено" : "нет", m.hasImpact],
        ["Evidence", m.evidence + " цитат", m.hasEvidence]
      ];
      caseHtml += '<div class="result-case">' +
        '<div class="result-case__head"><span>Дело об изменении</span><i class="' + (m.dossierReady ? "is-ok" : "is-warn") + '">' + (m.dossierReady ? "собрано" : "черновик") + '</i></div>' +
        '<div class="result-case__rows">' +
          checks.map(function (row) {
            return '<div class="result-case__row ' + (row[2] ? "is-ok" : "is-fail") + '"><span>' + row[0] + '</span><b>' + row[1] + '</b></div>';
          }).join("") +
        '</div>' +
        '<div class="result-case__foot">' + (m.dossierReady ? "Версия 2026.1 · демо-пакет" : "Нужна проверка перед сборкой") + '</div>' +
      '</div>';
    }

    els.result.innerHTML =
      '<div class="result-grid">' +
        '<div class="result-metric result-metric--wide">' +
          '<div class="result-metric__label">Покрытие · оценка</div>' +
          '<div class="result-metric__value">' + m.coverage + '<small>%</small></div>' +
          '<div class="result-metric__bar"><span style="width:' + m.coverage + '%"></span></div>' +
        '</div>' +
        '<div class="result-metric"><div class="result-metric__label">Разрывы</div><div class="result-metric__value">' + m.gaps + '<small>тем</small></div></div>' +
        '<div class="result-metric"><div class="result-metric__label">Evidence</div><div class="result-metric__value">' + m.evidence + '<small>цитат</small></div></div>' +
        '<div class="result-metric result-metric--wide"><div class="result-metric__label">Время прохода</div><div class="result-metric__value" style="font-size:16px">' + m.time.toFixed(1) + '<small>сек · демо</small></div></div>' +
      '</div>' +
      caseHtml +
      '<div class="result-note' + noteClass + '">' + note + '</div>';
    updateStats();
  }

  /* ---------- Scenario ---------- */
  var SCENARIO_STEPS = [
    ["Собрать схему", "Выбрать шаблон, блоки и связи"],
    ["Подключить источники", "Рынок, наука, патенты, РПД"],
    ["Нормализовать", "Свести сигналы к единым сущностям"],
    ["Сопоставить", "Сравнить с ЗУН и содержанием"],
    ["Проверить", "Coverage, разрывы, evidence"],
    ["Пройти порог", "Два независимых сигнала и confidence"],
    ["Оценить влияние", "Дубли, prerequisites, часы"],
    ["Собрать дело", "Redline, evidence, согласование"]
  ];

  function renderScenario() {
    els.scenario.innerHTML = "";
    SCENARIO_STEPS.forEach(function (step, i) {
      var li = document.createElement("li");
      li.className = "scenario-step";
      if (i < state.scenarioStep) li.className += " is-done";
      if (i === state.scenarioStep) li.className += " is-active";
      li.innerHTML = "<strong>" + esc(step[0]) + "</strong>" + esc(step[1]);
      els.scenario.appendChild(li);
    });
  }

  function setScenarioStep(i) {
    state.scenarioStep = i;
    renderScenario();
  }

  /* ---------- Run ---------- */
  function runBlueprint() {
    if (state.running) return;
    if (state.nodes.length < 2) {
      toast("Добавьте хотя бы два блока");
      return;
    }
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    state.running = true;
    state.scenarioStep = 0;
    els.runBtn.disabled = true;
    els.runLabel.textContent = "Выполняется…";
    els.state.classList.add("is-running");
    els.state.innerHTML = "<i></i> выполняется";
    $$(".bp-node", els.nodes).forEach(function (el) { el.classList.remove("is-lit"); });
    $$(".bp-edge", els.edgeLayer).forEach(function (el) { el.classList.remove("is-active"); });
    els.log.innerHTML = "";
    renderScenario();
    log("Старт: " + state.nodes.length + " блоков, " + state.edges.length + " связей", "accent");

    var levels = buildLevels();
    var delay = reduced ? 0 : 420;
    var chain = Promise.resolve();

    levels.forEach(function (level, index) {
      chain = chain.then(function () {
        level.nodes.forEach(function (id) {
          var el = $('.bp-node[data-id="' + id + '"]', els.nodes);
          if (el) el.classList.add("is-lit");
          var node = getNode(id);
          if (node) log("Блок: " + BLOCKS[node.block].title, "accent");
        });
        setScenarioStep(Math.min(6, index));
        var edgePromises = [];
        level.edges.forEach(function (edge) {
          edgePromises.push(animateEdge(edge, delay));
        });
        return Promise.all(edgePromises);
      }).then(function () {
        return new Promise(function (resolve) { setTimeout(resolve, reduced ? 0 : 90); });
      });
    });

    chain.then(function () {
      setScenarioStep(7);
      renderResult();
      state.running = false;
      els.runBtn.disabled = false;
      els.runLabel.textContent = "Запустить";
      els.state.classList.remove("is-running");
      els.state.innerHTML = "<i></i> готово";
      var m = metrics();
      log("Готово: покрытие " + m.coverage + "%, разрывов " + m.gaps + ", evidence " + m.evidence, "accent");
      if (m.hasGate) {
        log("Порог доказательности: " + m.sourceKinds + " типа сигналов — " + (m.gatePass ? "пройден" : "не пройден"), m.gatePass ? "accent" : "warn");
      }
      if (m.hasDossier) {
        log("Дело об изменении: " + (m.dossierReady ? "собрано, версия 2026.1" : "черновик, нужна проверка"), m.dossierReady ? "accent" : "warn");
      }
      toast(m.hasDossier && m.dossierReady ? "Готово: порог пройден, дело собрано" : "Готово: " + m.coverage + "% покрытия, " + m.gaps + " разрывов");
    }).catch(function () {
      state.running = false;
      els.runBtn.disabled = false;
      els.runLabel.textContent = "Запустить";
      els.state.classList.remove("is-running");
      els.state.innerHTML = "<i></i> ошибка";
      log("Запуск прерван", "warn");
    });
  }

  function buildLevels() {
    var incoming = {};
    state.nodes.forEach(function (n) { incoming[n.id] = 0; });
    state.edges.forEach(function (e) {
      if (incoming[e.to] !== undefined) incoming[e.to] += 1;
    });
    var current = state.nodes.filter(function (n) { return incoming[n.id] === 0; }).map(function (n) { return n.id; });
    var levels = [];
    var seen = {};
    var guard = 0;
    while (current.length && guard++ < 50) {
      var levelSet = {};
      current.forEach(function (id) { levelSet[id] = true; });
      var edges = state.edges.filter(function (e) { return levelSet[e.from]; });
      levels.push({ nodes: current.slice(), edges: edges });
      current.forEach(function (id) { seen[id] = true; });
      var next = [];
      edges.forEach(function (e) {
        if (seen[e.to]) return;
        if (incoming[e.to] !== undefined) incoming[e.to] -= 1;
        if (incoming[e.to] === 0 && next.indexOf(e.to) < 0) next.push(e.to);
      });
      current = next;
    }
    var rest = state.nodes.filter(function (n) { return !seen[n.id]; }).map(function (n) { return n.id; });
    if (rest.length) {
      levels.push({ nodes: rest, edges: [] });
    }
    return levels;
  }

  function animateEdge(edge, duration) {
    var path = $('.bp-edge[data-edge="' + edge.id + '"]', els.edgeLayer);
    if (!path) return Promise.resolve();
    path.classList.add("is-active");
    if (!duration) {
      setTimeout(function () { path.classList.remove("is-active"); }, 80);
      return Promise.resolve();
    }
    var len = 0;
    try { len = path.getTotalLength(); } catch (err) { len = 0; }
    if (!len) {
      setTimeout(function () { path.classList.remove("is-active"); }, duration);
      return Promise.resolve();
    }
    var circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("r", "3.2");
    circle.setAttribute("class", "bp-pulse");
    els.pulseLayer.appendChild(circle);
    var start = performance.now();
    return new Promise(function (resolve) {
      function frame(now) {
        var t = Math.min(1, (now - start) / duration);
        var p = path.getPointAtLength(len * t);
        circle.setAttribute("cx", p.x);
        circle.setAttribute("cy", p.y);
        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          setTimeout(function () {
            circle.remove();
            path.classList.remove("is-active");
            resolve();
          }, 90);
        }
      }
      requestAnimationFrame(frame);
    });
  }

  /* ---------- Log / stats / toast ---------- */
  function resetLog(text) {
    els.log.innerHTML = "";
    if (text) log(text, "muted");
  }

  function log(text, kind) {
    var line = document.createElement("div");
    line.className = "log-line" + (kind === "accent" ? " is-accent" : kind === "warn" ? " is-warn" : "");
    var time = new Date().toLocaleTimeString("ru-RU", { hour12: false });
    line.innerHTML = '<span class="log-line__time">' + esc(time) + '</span><span class="log-line__text">' + esc(text) + '</span>';
    els.log.appendChild(line);
    els.log.scrollTop = els.log.scrollHeight;
  }

  function renderEmpty() {
    if (!els.empty) return;
    els.empty.classList.toggle("is-visible", state.nodes.length === 0);
  }

  function updateStats() {
    if (!els.statusRight) return;
    var plans = state.nodes.filter(function (n) { return BLOCKS[n.block].planned; }).length;
    els.statusRight.textContent = state.nodes.length + " блоков · " + state.edges.length + " связей" + (plans ? " · " + plans + " план" : "") + " · " + (state.template === "custom" ? "своя схема" : "шаблон");
    renderEmpty();
  }

  function toast(text) {
    els.toast.textContent = text;
    els.toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove("is-visible"); }, 2200);
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------- Tooltip ---------- */
  function showTip(block, x, y) {
    if (!block) return;
    els.tip.innerHTML =
      '<div class="tip__code">' + esc(block.code) + (block.planned ? " · план" : "") + '</div>' +
      '<div class="tip__title">' + esc(block.title) + '</div>' +
      '<div class="tip__desc">' + esc(block.desc) + '</div>' +
      '<div class="tip__why"><span>зачем</span>' + esc(block.why) + '</div>';
    els.tip.classList.add("is-visible");
    positionTip(x, y);
  }

  function positionTip(x, y) {
    if (!els.tip.classList.contains("is-visible")) return;
    var pad = 12;
    var w = els.tip.offsetWidth;
    var h = els.tip.offsetHeight;
    var left = x + 14;
    var top = y + 14;
    if (left + w > window.innerWidth - pad) left = x - w - 14;
    if (top + h > window.innerHeight - pad) top = y - h - 14;
    if (left < pad) left = pad;
    if (top < pad) top = pad;
    els.tip.style.left = left + "px";
    els.tip.style.top = top + "px";
  }

  function hideTip() {
    clearTimeout(tipTimer);
    els.tip.classList.remove("is-visible");
  }

  /* ---------- Save / load ---------- */
  function saveSoon() {
    els.saveState.classList.add("is-dirty");
    els.saveState.textContent = "есть изменения";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 320);
  }

  function saveNow() {
    els.saveState.classList.remove("is-dirty");
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize()));
      els.saveState.textContent = "сохранено локально";
    } catch (err) {
      els.saveState.textContent = "localStorage недоступен";
    }
  }

  function serialize() {
    return {
      version: 3,
      template: state.template,
      name: state.name,
      board: { width: BOARD_W, height: BOARD_H },
      nodes: state.nodes.map(function (n) { return { id: n.id, block: n.block, x: n.x, y: n.y }; }),
      edges: state.edges.map(function (e) { return { id: e.id, from: e.from, to: e.to }; })
    };
  }

  function buildJSON() {
    return JSON.stringify(serialize(), null, 2);
  }

  function loadSavedOrTemplate() {
    var loaded = false;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var data = JSON.parse(raw);
        if (data && Array.isArray(data.nodes) && Array.isArray(data.edges)) {
          var valid = data.nodes.every(function (n) { return BLOCKS[n.block] && typeof n.x === "number" && typeof n.y === "number"; });
          if (valid && data.nodes.length) {
            state.template = data.template || "custom";
            state.name = data.name || "Своя схема";
            state.nodes = data.nodes.map(function (n) {
              return { id: n.id || ("n" + (state.seq++)), block: n.block, x: n.x, y: n.y };
            });
            var ids = {};
            state.nodes.forEach(function (n) { ids[n.id] = true; });
            state.edges = data.edges.filter(function (e) { return ids[e.from] && ids[e.to]; }).map(function (e) {
              return { id: e.id || ("e" + (state.seq++)), from: e.from, to: e.to };
            });
            state.seq = Math.max(state.seq, 1000);
            loaded = true;
          }
        }
      }
    } catch (err) {
      loaded = false;
    }
    if (!loaded) {
      loadTemplate("change", { silent: true });
      return;
    }
    renderTemplates();
    renderAll();
    resetLog("Сохранённая схема загружена. Запустите или соберите заново.");
    saveNow();
  }

  /* ---------- Shell ---------- */
  function bindShell() {
    els.runBtn.addEventListener("click", runBlueprint);
    els.resetBtn.addEventListener("click", function () {
      if (state.running) { toast("Дождитесь окончания запуска"); return; }
      loadTemplate(state.template === "custom" ? "change" : state.template);
    });
    els.jsonBtn.addEventListener("click", function () {
      els.jsonOut.textContent = buildJSON();
      els.jsonDialog.showModal();
    });
    els.copyJsonBtn.addEventListener("click", function () {
      var text = els.jsonOut.textContent;
      function ok() { toast("JSON скопирован"); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(ok).catch(fallback);
      } else {
        fallback();
      }
      function fallback() {
        var range = document.createRange();
        range.selectNodeContents(els.jsonOut);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        toast("Выделите и скопируйте JSON");
      }
    });
    els.helpBtn.addEventListener("click", function () { els.helpDialog.showModal(); });
    $$('[data-close]').forEach(function (btn) {
      btn.addEventListener("click", function () {
        var dlg = document.getElementById(btn.getAttribute("data-close"));
        if (dlg) dlg.close();
      });
    });
    [els.helpDialog, els.jsonDialog].forEach(function (dlg) {
      dlg.addEventListener("click", function (e) {
        if (e.target === dlg) dlg.close();
      });
    });
    els.board.addEventListener("dragover", function (e) {
      if (state.running) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    });
    els.board.addEventListener("drop", function (e) {
      e.preventDefault();
      if (state.running) { toast("Дождитесь окончания запуска"); return; }
      var blockId = e.dataTransfer.getData("text/plain");
      if (!blockId || !BLOCKS[blockId]) return;
      var r = els.board.getBoundingClientRect();
      var x = e.clientX - r.left - NODE_W / 2;
      var y = e.clientY - r.top - NODE_H / 2;
      addNode(blockId, x, y);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      var tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (els.helpDialog.open || els.jsonDialog.open) return;
      if (state.selected) {
        e.preventDefault();
        deleteNode(state.selected);
      } else if (state.selectedEdge) {
        e.preventDefault();
        deleteEdge(state.selectedEdge);
      }
    });
    window.addEventListener("resize", function () { hideTip(); });
    els.scroll.addEventListener("scroll", hideTip, { passive: true });
  }

  function renderAll() {
    els.name.textContent = state.name;
    els.titleName.textContent = state.name.toLowerCase();
    renderNodes();
    renderEdges();
    renderInspector();
    renderResult();
    renderScenario();
    renderTemplates();
    updateStats();
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }
})();

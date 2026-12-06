/* MODEUS diagrams — hover-подсказки и закрепление описания */
(function () {
  "use strict";

  var tip = null;
  var detail = null;
  var active = null;
  var pinned = null;

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function data(el, key) {
    return el.getAttribute("data-" + key) || "";
  }

  function label(el) {
    return {
      code: data(el, "code"),
      title: data(el, "title"),
      sub: data(el, "sub"),
      desc: data(el, "desc"),
      why: data(el, "why"),
      role: data(el, "role"),
      group: data(el, "group"),
      status: data(el, "status")
    };
  }

  function showTip(el, x, y) {
    if (!tip) return;
    var d = label(el);
    if (!d.title && !d.desc) return;
    tip.innerHTML =
      '<div class="tip__code">' + esc(d.code || d.group || "MODEUS") + (d.status ? " · " + esc(d.status) : "") + '</div>' +
      '<div class="tip__title">' + esc(d.title) + '</div>' +
      (d.sub ? '<div class="tip__desc">' + esc(d.sub) + '</div>' : '') +
      (d.desc ? '<div class="tip__desc">' + esc(d.desc) + '</div>' : '') +
      (d.why ? '<div class="tip__why"><span>зачем</span>' + esc(d.why) + '</div>' : '');
    tip.classList.add("is-visible");
    positionTip(x, y);
  }

  function positionTip(x, y) {
    if (!tip || !tip.classList.contains("is-visible")) return;
    var pad = 12;
    var w = tip.offsetWidth;
    var h = tip.offsetHeight;
    var left = x + 14;
    var top = y + 14;
    if (left + w > window.innerWidth - pad) left = x - w - 14;
    if (top + h > window.innerHeight - pad) top = y - h - 14;
    if (left < pad) left = pad;
    if (top < pad) top = pad;
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function hideTip() {
    if (tip) tip.classList.remove("is-visible");
  }

  function renderDetail(el) {
    if (!detail) return;
    var d = label(el);
    if (!d.title) return;
    detail.innerHTML =
      '<div class="diagram-detail__code">' + esc(d.code || d.group || "MODEUS") + (d.status ? " · " + esc(d.status) : "") + '</div>' +
      '<h3>' + esc(d.title) + '</h3>' +
      (d.sub ? '<p><b>Коротко</b>' + esc(d.sub) + '</p>' : '') +
      (d.desc ? '<p><b>Что это</b>' + esc(d.desc) + '</p>' : '') +
      (d.why ? '<p><b>Зачем</b>' + esc(d.why) + '</p>' : '') +
      (d.role ? '<p><b>Где в сценарии</b>' + esc(d.role) + '</p>' : '') +
      '<div class="note">Нажмите на другой элемент, чтобы закрепить его описание. Наведение показывает подсказку.</div>';
  }

  function setActive(el) {
    if (active === el) return;
    if (active) active.classList.remove("is-selected");
    active = el;
    if (active) active.classList.add("is-selected");
    renderDetail(active);
  }

  function bind() {
    tip = document.getElementById("tip");
    detail = document.getElementById("detail");
    var nodes = Array.prototype.slice.call(document.querySelectorAll("[data-desc]"));
    if (!nodes.length) return;

    nodes.forEach(function (el) {
      el.tabIndex = 0;
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", (data(el, "title") || "Элемент схемы") + ". " + (data(el, "desc") || ""));

      el.addEventListener("mouseenter", function (e) {
        if (pinned && pinned !== el) return;
        if (!pinned) setActive(el);
        showTip(el, e.clientX, e.clientY);
      });
      el.addEventListener("mousemove", function (e) {
        positionTip(e.clientX, e.clientY);
      });
      el.addEventListener("mouseleave", hideTip);
      el.addEventListener("focus", function () {
        if (!pinned) setActive(el);
        var r = el.getBoundingClientRect();
        showTip(el, r.right + 8, r.top);
      });
      el.addEventListener("blur", hideTip);
      el.addEventListener("click", function () {
        pinned = pinned === el ? null : el;
        setActive(el);
        hideTip();
      });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pinned = pinned === el ? null : el;
          setActive(el);
        }
      });
    });

    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      pinned = null;
      hideTip();
    });

    window.addEventListener("resize", hideTip);
    document.addEventListener("scroll", hideTip, { passive: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bind);
  } else {
    bind();
  }
})();

/* eslint-disable */
/* HR 공통 디자인의 '드롭다운 목록' 사본 — 원본: D:\클로드 HR\디자인 통일 시안\적용\공통.js (2026-12-16).
   index.js 에서 한 번 불러오면 화면의 모든 <select> 에 적용된다. index.js 의 두 줄을 지우면 원래 목록으로 돌아간다. */
/* ── 드롭다운 목록 (2026-12-16 요청) ──
   <select> 를 누르면 윈도우 기본 회색 목록 대신 HR 공통 디자인의 목록을 띄운다 (모양은 공통.css 의 .nxs-).
   닫혀 있는 칸은 원래 <select> 그대로 둔다 — 값·onchange·화면 코드가 하던 일은 바뀌지 않는다.
   고르면 select 의 값을 바꾸고 input·change 이벤트를 보낸다 (직접 고른 것과 같다).
   여러 개 고르기(multiple)·목록형(size>1)·손가락 화면(휴대폰)은 원래 목록을 그대로 쓴다.
   이 덩어리만 지우면 원래 목록으로 돌아간다. */
(function(){
  if (window.NXU_SELECT) return;
  window.NXU_SELECT = true;
  var D = document, W = window;
  if (W.matchMedia && W.matchMedia("(pointer:coarse)").matches && !W.matchMedia("(any-pointer:fine)").matches) return;

  var pop = null, cur = null, items = [], act = -1, eat = 0;

  function ok(s){
    return s && s.tagName === "SELECT" && !s.multiple && !(s.size > 1) && !s.disabled && !s.closest(".nxs-native");
  }
  function esc(t){ return String(t).replace(/[&<>"]/g, function(m){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]; }); }

  function close(focus){
    if (!pop) return;
    pop.remove(); pop = null;
    if (cur) { cur.classList.remove("nxs-open"); cur.removeAttribute("aria-expanded"); if (focus) cur.focus({ preventScroll: true }); }
    cur = null; items = []; act = -1;
  }

  function mark(i, scroll){
    if (act >= 0 && items[act]) items[act].el.classList.remove("act");
    act = i;
    if (i >= 0 && items[i]) {
      items[i].el.classList.add("act");
      if (scroll) reveal(items[i].el, false);
    }
  }

  /* 목록 안에서만 굴린다 — scrollIntoView 는 뒤 화면까지 움직일 수 있어 쓰지 않는다 */
  function reveal(el, center){
    if (!pop) return;
    var top = el.offsetTop, h = el.offsetHeight, ph = pop.clientHeight;
    if (center) pop.scrollTop = top - (ph - h) / 2;
    else if (top < pop.scrollTop) pop.scrollTop = top - 6;
    else if (top + h > pop.scrollTop + ph) pop.scrollTop = top + h - ph + 6;
  }

  function pick(i){
    var it = items[i], s = cur;
    if (!it || it.off || !s) return;
    if (!s.isConnected) { close(false); return; }            /* 그 사이 화면이 다시 그려져 칸이 없어졌으면 고르지 않는다 */
    close(true);
    if (s.selectedIndex !== it.idx) {
      s.selectedIndex = it.idx;
      s.dispatchEvent(new Event("input", { bubbles: true }));
      s.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function place(){
    if (!pop || !cur) return;
    var r = cur.getBoundingClientRect(), vh = W.innerHeight, vw = W.innerWidth, gap = 4, keep = pop.scrollTop;
    pop.style.minWidth = Math.max(120, Math.round(r.width)) + "px";
    pop.style.maxHeight = "";
    var below = vh - r.bottom - gap - 8, above = r.top - gap - 8;
    var want = Math.min(pop.scrollHeight + (pop.offsetHeight - pop.clientHeight), 340);   /* 테두리까지 */
    var up = want > below && above > below;
    var h = Math.max(80, Math.min(want, up ? above : below));
    pop.style.maxHeight = h + "px";
    pop.classList.toggle("up", up);
    pop.style.top = (up ? r.top - gap - Math.min(pop.offsetHeight, h) : r.bottom + gap) + "px";
    var left = Math.min(r.left, vw - pop.offsetWidth - 8);
    pop.style.left = Math.max(8, left) + "px";
    pop.scrollTop = keep;
  }

  function open(s){
    close(false);
    cur = s;
    pop = D.createElement("div");
    pop.className = "nxs-pop";
    pop.setAttribute("role", "listbox");
    var html = "", n = 0, list = [], lastGrp = null;
    for (var i = 0; i < s.options.length; i++) {
      var o = s.options[i];
      if (o.hidden || o.style.display === "none") continue;
      var g = o.parentNode && o.parentNode.tagName === "OPTGROUP" ? o.parentNode : null;
      if (g !== lastGrp) {
        if (g) html += '<div class="nxs-grp">' + esc(g.label || "") + "</div>";
        lastGrp = g;
      }
      var off = o.disabled || (g && g.disabled);
      var label = o.label || o.textContent || " ";
      html += '<div class="nxs-opt' + (g ? " ingrp" : "") + (i === s.selectedIndex ? " sel" : "") + (off ? " off" : "")
           + '" role="option" data-n="' + n + '" title="' + esc(label) + '"' + (i === s.selectedIndex ? ' aria-selected="true"' : "")
           + "><span>" + esc(label) + "</span></div>";
      list.push({ idx: i, off: !!off });
      n++;
    }
    pop.innerHTML = html || '<div class="nxs-empty">고를 항목이 없습니다</div>';
    var els = pop.querySelectorAll(".nxs-opt");
    items = list.map(function(it, k){ it.el = els[k]; return it; });
    pop.style.left = "0px"; pop.style.top = "0px";
    var cs = W.getComputedStyle(s), fs = cs.fontSize;           /* 글꼴·크기는 그 칸(select)을 따른다 — 사이트마다 제 모양대로 */
    if (fs && parseFloat(fs) >= 12 && parseFloat(fs) <= 16) pop.style.fontSize = fs;
    if (cs.fontFamily) pop.style.fontFamily = cs.fontFamily;
    D.body.appendChild(pop);
    s.classList.add("nxs-open");
    s.setAttribute("aria-expanded", "true");
    place();
    var si = -1;
    items.forEach(function(it, k){ if (it.idx === s.selectedIndex) si = k; });
    mark(si, false);
    if (si >= 0) reveal(items[si].el, true);
    pop.addEventListener("mousemove", function(e){
      var o = e.target.closest(".nxs-opt");
      if (o) { var k = +o.dataset.n; if (k !== act) mark(k, false); }
    });
    /* 목록 안의 누름은 select 를 누른 것과 같다 — 뒤 화면의 '바깥을 누르면 닫기' 코드에 닿지 않게 여기서 멈춘다
       (채용 대시보드: 목록에서 고르는 순간 상세 창이 닫히던 것) */
    ["pointerdown", "pointerup", "mouseup", "touchstart", "touchend", "dblclick"].forEach(function(t){
      pop.addEventListener(t, function(e){ e.stopPropagation(); });
    });
    pop.addEventListener("mousedown", function(e){ e.preventDefault(); e.stopPropagation(); });
    pop.addEventListener("click", function(e){
      e.stopPropagation();
      var o = e.target.closest(".nxs-opt");
      if (o) pick(+o.dataset.n);
    });
  }

  function step(d){
    if (!items.length) return;
    var k = act;
    for (var t = 0; t < items.length; t++) {
      k = k < 0 ? (d > 0 ? 0 : items.length - 1) : Math.max(0, Math.min(items.length - 1, k + d));
      if (!items[k].off) break;
      if ((d > 0 && k === items.length - 1) || (d < 0 && k === 0)) break;
    }
    mark(k, true);
  }

  /* 누르면 열기 — 기본 목록이 뜨지 않게 막고 이 목록을 띄운다 */
  D.addEventListener("mousedown", function(e){
    if (e.button !== 0) return;
    var s = e.target.closest ? e.target.closest("select") : null;
    if (pop && pop.contains(e.target)) return;
    if (pop && s === cur) { e.preventDefault(); close(true); return; }
    if (pop) {                                   /* 바깥을 누르면 목록만 닫는다 (그 누름이 뒤 화면에 닿지 않게) */
      close(false);
      if (!s) {
        e.preventDefault(); e.stopPropagation();
        eat = Date.now();
        return;
      }
    }
    if (!ok(s)) return;
    e.preventDefault();
    s.focus({ preventScroll: true });
    open(s);
  }, true);
  W.addEventListener("click", function(e){
    if (eat && Date.now() - eat < 600) { e.preventDefault(); e.stopPropagation(); }
    eat = 0;
  }, true);

  /* 글쇠 — 닫혀 있을 때 Enter·Space·Alt+↓ 로 열고, 열려 있을 때 ↑↓ 이동 · Enter 고르기 · Esc 닫기 */
  W.addEventListener("keydown", function(e){
    if (pop) {
      var k = e.key;
      if (k === "ArrowDown" || k === "ArrowUp") { step(k === "ArrowDown" ? 1 : -1); }
      else if (k === "Home") { mark(-1); step(1); }
      else if (k === "End") { mark(-1); step(-1); }
      else if (k === "PageDown" || k === "PageUp") { for (var i = 0; i < 6; i++) step(k === "PageDown" ? 1 : -1); }
      else if (k === "Enter" || k === " ") { if (act >= 0) pick(act); else close(true); }
      else if (k === "Escape") { close(true); }
      else if (k === "Tab") { close(false); return; }
      else return;
      e.preventDefault(); e.stopPropagation();
      return;
    }
    var s = e.target;
    if (!ok(s)) return;
    if (e.key === "Enter" || e.key === " " || e.key === "F4" || (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp"))) {
      e.preventDefault(); e.stopPropagation();
      open(s);
    }
  }, true);

  /* 화면이 굴러가면 목록이 칸을 따라간다. 칸이 화면 밖으로 나가면 닫는다 (목록 안에서 굴리는 것은 빼고) */
  W.addEventListener("scroll", function(e){
    if (!pop || e.target === pop || (pop.contains && pop.contains(e.target))) return;
    var r = cur.getBoundingClientRect();
    if (!cur.isConnected || r.bottom < 0 || r.top > W.innerHeight || (!r.width && !r.height)) close(false);
    else place();
  }, true);
  W.addEventListener("resize", function(){ close(false); });
  W.addEventListener("blur", function(){ close(false); });
})();

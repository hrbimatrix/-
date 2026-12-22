// ─────────────────────────────────────────────────────────
// Quiz 탭 (2026-12-18): 응시 결과 · 문항별 통계 · 문제 관리 — 인사팀 관리자 전용
// 자료는 quizApi.js (Supabase 관리자 함수), 화면 틀·카드·달력은 App.js 의 것을 그대로 받아 쓴다(디자인 통일).
// · 응시 결과: 대상자 = 'OJT 퀴즈 완료' 항목이 있는 입사자 (+ 명단과 이름이 맞는 응시자). 미응시는 0점이 아니라 '미응시'.
// · 결과마다 푼 문제 버전이 기록되어 있어, 문제를 바꿔도 지난 결과는 응시 당시 문제로 보인다.
// · 문제 관리: '적용하기'는 서버 함수가 GitHub 의 public/quiz/questions.json 을 바꾼다 (토큰은 서버에만).
// ─────────────────────────────────────────────────────────
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import * as api from "./quizApi";
import { downloadXlsx } from "./xlsx";

const LOW = 5;            // 이 점수 이하는 빨간색 (총점 10점 기준)
const FULL = 10;          // 총점은 늘 10점
const norm = s => String(s || "").replace(/\s/g, "");
const round1 = n => Math.round(Number(n || 0) * 10) / 10;
const fmtPt = n => { const v = round1(n); return Number.isInteger(v) ? String(v) : v.toFixed(1); };
const pad = n => String(n).padStart(2, "0");
const asDate = v => { const d = new Date(v); return isNaN(d) ? null : d; };
const fmtDay = v => { const d = v && asDate(v); return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : (v ? String(v).slice(0, 10) : ""); };
const fmtDT = v => { const d = v && asDate(v); return d ? `${fmtDay(v)} ${pad(d.getHours())}:${pad(d.getMinutes())}` : ""; };
const fmtMD = v => { const d = v && asDate(v); return d ? `${pad(d.getMonth() + 1)}.${pad(d.getDate())}` : ""; };
const pct = r => `${Math.round(r * 100)}%`;
const L = i => String.fromCharCode(65 + i);
const isLow = a => !!a && a.score <= LOW;
const clone = x => JSON.parse(JSON.stringify(x));
const newId = () => "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const who = e => String(e || "").split("@")[0] || "-";
const latestOf = versions => (versions || []).filter(v => v.status !== "pending").reduce((m, v) => (!m || v.version > m.version ? v : m), null);

// ── 결과 한 건 풀이: 문제별 고른 보기 · 정답 여부 (응시 당시 버전 문제로) ──
function enrich(r, vmap) {
  const qs = vmap[r.quiz_version]?.questions || [];
  const picks = Array.isArray(r.picks) ? r.picks : [];
  const per = qs.map((q, i) => {
    const p = picks[i];
    const ok = Number.isInteger(p) && p === q.answer;
    return { pick: Number.isInteger(p) ? p : null, ok, text: Number.isInteger(p) ? q.options[p] : (Array.isArray(r.answers) ? r.answers[i] : null) };
  });
  const correct = per.filter(x => x.ok).length;
  return { ...r, at: r.created_at, v: r.quiz_version, qs, per, correct, wrong: qs.length - correct,
    score: Number(r.score) || 0, total: Number(r.total) || FULL, key: norm(r.name) };
}

// ── 두 버전의 문제 비교 (문제마다 붙은 id 로 짝을 맞춘다) ──
const FIELD_NAMES = { text: "문제", options: "선택지", answer: "정답", points: "배점", explain: "해설" };
function changedFields(a, b) {
  const f = [];
  if (String(a.text || "").trim() !== String(b.text || "").trim()) f.push("text");
  if (JSON.stringify((a.options || []).map(s => String(s).trim())) !== JSON.stringify((b.options || []).map(s => String(s).trim()))) f.push("options");
  if (a.answer !== b.answer) f.push("answer");
  if (round1(a.points) !== round1(b.points)) f.push("points");
  if (String(a.explain || "").trim() !== String(b.explain || "").trim()) f.push("explain");
  return f;
}
function diffQs(before, after) {
  const A = new Map(before.map((q, i) => [q.id, { q, i }])), B = new Map(after.map((q, i) => [q.id, { q, i }]));
  const added = after.map((q, i) => ({ q, i })).filter(x => !A.has(x.q.id));
  const removed = before.map((q, i) => ({ q, i })).filter(x => !B.has(x.q.id));
  const changed = []; let same = 0;
  after.forEach((q, i) => {
    const o = A.get(q.id); if (!o) return;
    const fields = changedFields(o.q, q);
    if (fields.length) changed.push({ before: o.q, after: q, i, oi: o.i, fields }); else same++;
  });
  const ca = before.filter(q => B.has(q.id)).map(q => q.id).join(), cb = after.filter(q => A.has(q.id)).map(q => q.id).join();
  const moved = ca !== cb;
  return { added, removed, changed, same, moved, count: added.length + removed.length + changed.length + (moved ? 1 : 0),
    addedIds: new Set(added.map(x => x.q.id)), changedIds: new Set(changed.map(x => x.after.id)) };
}

// ── 적용 전 검사 (서버 함수도 같은 검사를 한 번 더 한다) ──
function validate(qs) {
  const errors = [], warns = [];
  if (!qs.length) errors.push({ i: -1, msg: "문제가 하나도 없습니다." });
  if (qs.length > 50) errors.push({ i: -1, msg: "문제는 50개까지 넣을 수 있습니다." });
  qs.forEach((q, i) => {
    const n = `${i + 1}번`;
    const text = String(q.text || "").trim();
    const opts = (q.options || []).map(o => String(o || "").trim());
    if (!text) errors.push({ i, msg: `${n} 문제: 내용이 비어 있습니다.` });
    else if (text.length > 300) errors.push({ i, msg: `${n} 문제: 300자까지 쓸 수 있습니다.` });
    if (opts.length < 2) errors.push({ i, msg: `${n} 문제: 선택지는 2개 이상이어야 합니다.` });
    if (opts.length > 8) errors.push({ i, msg: `${n} 문제: 선택지는 8개까지입니다.` });
    if (opts.some(o => !o)) errors.push({ i, msg: `${n} 문제: 비어 있는 선택지가 있습니다.` });
    if (opts.some(o => o.length > 200)) errors.push({ i, msg: `${n} 문제: 선택지는 200자까지입니다.` });
    const low = opts.filter(Boolean).map(o => o.toLowerCase());
    if (new Set(low).size !== low.length) errors.push({ i, msg: `${n} 문제: 같은 선택지가 두 번 있습니다.` });
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= opts.length) errors.push({ i, msg: `${n} 문제: 정답을 고르지 않았습니다.` });
    const p = Number(q.points);
    if (!(p > 0 && p <= 10) || Math.abs(Math.round(p * 10) - p * 10) > 1e-9) errors.push({ i, msg: `${n} 문제: 배점은 0.1~10점(소수 첫째 자리까지)으로 넣어 주세요.` });
    if (String(q.explain || "").length > 500) errors.push({ i, msg: `${n} 문제: 해설은 500자까지입니다.` });
  });
  const seen = {};
  qs.forEach((q, i) => { const t = String(q.text || "").trim().toLowerCase(); if (!t) return; if (seen[t] != null) warns.push({ i, msg: `${seen[t] + 1}번과 ${i + 1}번 문제 내용이 같습니다.` }); else seen[t] = i; });
  const total = round1(qs.reduce((s, q) => s + (Number(q.points) || 0), 0));
  return { errors, warns, total, totalOk: Math.abs(total - FULL) < 1e-9 };
}
// 배점 자동 맞추기: 총점 10점을 문제 수로 나눠 소수 첫째 자리까지 고르게
function autoPoints(qs) {
  const n = qs.length; if (!n) return qs;
  const base = Math.floor(100 / n) / 10;
  const rem = Math.round((FULL - base * n) * 10);
  return qs.map((q, i) => ({ ...q, points: round1(base + (i < rem ? 0.1 : 0)) }));
}

// ── 작은 아이콘 (App 의 카드 아이콘과 같은 굵기·크기) ──
const IC = {
  users: (<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.2" strokeLinecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5M16 5a3.5 3.5 0 010 6.5M18 13.8c2.2.8 3.5 3 3.5 6.2"/></svg>),
  check: (<svg viewBox="0 0 24 24" fill="none" stroke="#22b07d" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>),
  wait: (<svg viewBox="0 0 24 24" fill="none" stroke="#7b8494" strokeWidth="2.3" strokeLinecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>),
  score: (<svg viewBox="0 0 24 24" fill="none" stroke="#7a5cf0" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>),
  low: (<svg viewBox="0 0 24 24" fill="none" stroke="#ef5350" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.3v.2"/></svg>),
  list: (<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.3" strokeLinecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/></svg>),
  pct: (<svg viewBox="0 0 24 24" fill="none" stroke="#22b07d" strokeWidth="2.3" strokeLinecap="round"><path d="M18.5 5.5l-13 13"/><circle cx="7.5" cy="7.5" r="2.8"/><circle cx="16.5" cy="16.5" r="2.8"/></svg>),
  live: (<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/></svg>),
  edit: (<svg viewBox="0 0 24 24" fill="none" stroke="#f5a623" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>),
  search: (<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>),
};

const QZ_CSS = `
.qz-root{--blue:#2b8cff;--blue-d:#1f6fe0;--ink:#2a2d33;--ink2:#4a4f58;--sub:#646d7c;--ok:#22b07d;--bad:#ef5350;
  font-family:"Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:var(--ink);letter-spacing:-.01em;-webkit-font-smoothing:antialiased}
.qz-root *{box-sizing:border-box}
.qz-root button,.qz-root input,.qz-root select,.qz-root textarea{font-family:inherit}
/* 표 기본: 가로·세로 가운데 (CLAUDE.md 공통 규칙) — 긴 문제·답 칸만 .l 로 왼쪽 */
.qz-root table th,.qz-root table td{text-align:center;vertical-align:middle}
.qz-root table th>*,.qz-root table td>*{vertical-align:middle}
.qz-root table th :is(input,button,img,svg,select),.qz-root table td :is(input,button,img,svg,select){margin-left:auto;margin-right:auto}
.qz-root table td>:is(.flex,[style*="display:flex"],[style*="display: flex"]){justify-content:center;align-items:center}
.qz-root table th.l,.qz-root table td.l{text-align:left}
/* 펼친 칸 안의 줄 배치(명단 버튼 등)는 가운데 자동 여백을 쓰지 않는다 — 버튼이 흩어지지 않게 */
.qz-root table .qz-two :is(button,input,img,svg,select){margin-left:0;margin-right:0}

.qz .nx-head{flex-wrap:wrap}
.qz .nx-cards{min-width:min(100%,520px)}
.qz .nx-cards.c5{grid-template-columns:repeat(5,minmax(0,1fr));max-width:900px}
.qz .nx-l{color:#5b6472}
.qz .nx-h{color:var(--sub)}
.qz-cardw{min-width:0}
.qz-cardw .nx-card{height:100%}
.qz-cardw.sel .nx-card{box-shadow:0 0 0 3px var(--blue),0 14px 30px rgba(43,140,255,.22),inset 0 -10px 18px rgba(205,212,224,.22)}
.qz-cardw.sel .nx-go{background:var(--blue)}
.qz-cardw.sel .nx-h{color:var(--blue-d);font-weight:700}
.qz-tabs{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:-4px 0 18px}
.qz-tabs .sp{flex:1}
.qz-tabs .nx-pillbtn{padding:9px 18px;font-size:13px}
.qz-livepill{font-size:12.5px;font-weight:600;color:var(--sub);white-space:nowrap}
.qz-livepill b{color:var(--blue-d);font-weight:800}
.qz-filters{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:-2px 0 16px}
.qz-filters .nx-search{width:200px}
.qz-check{display:inline-flex;align-items:center;gap:8px;height:42px;padding:0 16px;border-radius:99px;border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);
  box-shadow:0 4px 10px rgba(40,60,100,.08);font-size:13px;font-weight:700;color:var(--ink2);cursor:pointer;user-select:none;white-space:nowrap}
.qz-check input{width:16px;height:16px;accent-color:#e5484d;margin:0;cursor:pointer}
.qz-check.on{color:#d93a3a;box-shadow:0 0 0 2px #f6c9c6,0 4px 10px rgba(40,60,100,.08)}
.qz-reset{border:0;background:transparent;color:var(--sub);font-size:13px;font-weight:700;cursor:pointer;padding:8px 6px;white-space:nowrap}
.qz-reset:hover{color:var(--ink)}
.qz-reset:disabled{opacity:.45;cursor:default}
.qz-btn2{height:38px;padding:0 15px;border-radius:99px;border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);box-shadow:0 4px 10px rgba(40,60,100,.08);
  font-size:12.5px;font-weight:700;color:var(--ink2);cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}
.qz-btn2:hover{box-shadow:0 6px 14px rgba(40,60,100,.13)}
.qz-btn2:disabled{opacity:.5;cursor:default;box-shadow:0 4px 10px rgba(40,60,100,.08)}
.qz-btn2.on{background:#303236;border-color:#303236;color:#fff}
.qz-btn2.warn{color:#b4560a}
.qz-btn2 b{color:var(--blue-d)}
.qz-primary{height:42px;padding:0 20px;border-radius:99px;border:0;background:#303236;color:#fff;font-size:13.5px;font-weight:700;cursor:pointer;white-space:nowrap;
  box-shadow:0 8px 18px rgba(0,0,0,.2);transition:transform .15s}
.qz-primary:hover{transform:scale(1.03)}
.qz-primary:disabled{background:#c3c8d1;box-shadow:none;cursor:default;transform:none}
.qz-primary.blue{background:var(--blue);box-shadow:0 8px 18px rgba(43,140,255,.28)}
.qz-seg{display:inline-flex;padding:3px;border-radius:99px;background:#e9ecf1;gap:2px}
.qz-seg button{border:0;background:transparent;border-radius:99px;padding:7px 14px;font-size:12.5px;font-weight:700;color:var(--sub);cursor:pointer;white-space:nowrap}
.qz-seg button.on{background:#fff;color:var(--ink);box-shadow:0 2px 6px rgba(40,60,100,.12)}

/* 표 */
.qz-tblw{border-radius:22px;overflow-x:auto;overflow-y:hidden;background:#fff;border:2px solid #fff;box-shadow:0 10px 24px rgba(50,80,130,.08)}
.qz-tbl{width:100%;border-collapse:collapse;font-size:13.5px;color:var(--ink2)}
.qz-tbl th,.qz-tbl td{padding:11px 8px;border-bottom:1px solid #edf0f4;white-space:nowrap}
.qz-tbl td.l,.qz-tbl .qz-exp-row td{white-space:normal}
.qz-tbl td.l{min-width:220px}
.qz-tbl th{background:#f5f7fa;color:#535c6b;font-size:12.5px;font-weight:700;white-space:nowrap}
.qz-tbl th.srt{cursor:pointer;user-select:none}
.qz-tbl th.srt:hover{color:var(--ink)}
.qz-tbl th.act{color:var(--blue-d)}
.qz-tbl th .ar{display:inline-block;width:10px;font-size:9px;margin-left:3px;color:#b5bcc7}
.qz-tbl th.act .ar{color:var(--blue-d)}
.qz-tbl tbody tr:last-child td{border-bottom:0}
.qz-tbl tbody tr.click{cursor:pointer}
.qz-tbl tbody tr.click:hover td{background:#f5f9ff}
.qz-tbl tbody tr.low td{background:#fff2f1}
.qz-tbl tbody tr.low:hover td{background:#ffeae8}
.qz-tbl tbody tr.on td{background:#f0f6ff}
.qz-tbl .nm{font-weight:800;color:var(--ink)}
.qz-tbl .sc{font-weight:800;color:var(--ink)}
.qz-tbl .sc.bad{color:#d93a3a}
.qz-tbl .tries{font-size:11.5px;color:var(--sub);font-weight:600;margin-left:4px}
.qz-tbl .muted{color:#a2a9b5}
.qz-tbl td.l{line-height:1.5}
.qz-wl{border:0;background:transparent;font:inherit;font-weight:800;color:var(--ink2);cursor:pointer;padding:3px 10px;border-radius:99px;text-decoration:underline;text-underline-offset:3px}
.qz-wl:hover{background:#eef3fb}
.qz-wl.bad{color:#d93a3a}
.qz-wl.bad:hover{background:#ffe3e0}
.nx-badge.none{color:#5f6878;background:#eceff3}
.nx-badge.blue{color:var(--blue-d);background:#e6f0ff}
.qz-empty{text-align:center;color:var(--sub);font-size:14px;padding:36px 0 26px;line-height:1.7}
.qz-msg{border-radius:16px;padding:11px 16px;font-size:13px;line-height:1.6;margin-bottom:14px}
.qz-msg.bad{background:#fff1f0;color:#b42318;border:1px solid #f8cfcb}
.qz-msg.warn{background:#fff8eb;color:#8a5300;border:1px solid #f6dfb0}
.qz-msg.info{background:#eef5ff;color:#1f4f99;border:1px solid #d3e3fb}
.qz-msg.ok{background:#eafaf2;color:#0f6b4a;border:1px solid #c7ecd9}
.qz-msg ul{margin:6px 0 0;padding-left:18px}
.qz-msg li{margin:2px 0}
.qz-msg li button{border:0;background:transparent;color:inherit;font:inherit;text-decoration:underline;cursor:pointer;padding:0;text-align:left}
.qz-msg .row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}

/* 로그인 */
.qz-login{max-width:460px}
.qz-login form{display:grid;gap:14px}
.qz-login .t{font-size:18px;font-weight:800}
.qz-login label{display:grid;gap:6px;font-size:12.5px;font-weight:700;color:var(--ink2)}
.qz-in{height:44px;border-radius:14px;border:1.5px solid #dfe3ea;background:#fff;padding:0 14px;font-size:14px;color:var(--ink);outline:0;width:100%}
.qz-in:focus{border-color:var(--blue);box-shadow:0 0 0 3px rgba(43,140,255,.16)}
.qz-note{font-size:12.5px;color:var(--sub);line-height:1.6;margin:0}

/* 팝업 */
.qz-dim{position:fixed;inset:0;z-index:300;background:rgba(28,34,48,.44);display:flex;align-items:center;justify-content:center;padding:24px;animation:qzfade .18s ease}
@keyframes qzfade{from{opacity:0}to{opacity:1}}
.qz-modal{width:min(880px,100%);max-height:calc(100vh - 48px);display:flex;flex-direction:column;background:#fff;border-radius:28px;box-shadow:0 30px 80px rgba(20,30,60,.3);overflow:hidden}
.qz-modal.sm{width:min(480px,100%)}
.qz-modal.md{width:min(660px,100%)}
.qz-modal.lg{width:min(1100px,100%)}
.qz-mh{padding:22px 28px 14px;border-bottom:1px solid #edf0f4;flex:none;background:#fff}
.qz-mb{padding:14px 28px 22px;overflow:auto;flex:1;min-height:0}
.qz-mf{padding:12px 22px;border-top:1px solid #edf0f4;display:flex;align-items:center;justify-content:space-between;gap:10px;flex:none;background:#fafbfc;flex-wrap:wrap}
.qz-mf .r{display:flex;gap:8px;margin-left:auto;flex-wrap:wrap}
.qz-mt{font-size:19px;font-weight:800;color:var(--ink);margin:0}
.qz-x{border:0;background:#eef0f3;color:#5f6878;width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:14px;flex:none}
.qz-x:hover{background:#e3e7ee}
.qz-dtop{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.qz-dname{font-size:24px;font-weight:800;color:var(--ink);line-height:1.2}
.qz-dmeta{font-size:13px;color:var(--sub);margin-top:5px;line-height:1.6}
.qz-dscore{text-align:right;flex:none}
.qz-dscore .s{font-size:34px;font-weight:800;line-height:1;color:var(--ink)}
.qz-dscore .s.bad{color:#d93a3a}
.qz-dscore .s small{font-size:16px;color:var(--sub);font-weight:700;margin-left:2px}
.qz-dscore .t{font-size:12.5px;color:var(--sub);margin-top:6px;font-weight:600}
.qz-dbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px}
.qz-dbar .info{font-size:12.5px;color:var(--sub);margin-right:auto}
.qz-tries{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:12px;font-size:12px;color:var(--sub);font-weight:700}
.qz-try{border:1.5px solid #e1e5ec;background:#fff;border-radius:99px;padding:5px 12px;font-size:12.5px;font-weight:700;color:var(--ink2);cursor:pointer;white-space:nowrap}
.qz-try.on{background:#303236;border-color:#303236;color:#fff}
.qz-try .d{margin-left:5px;font-weight:800}
.qz-try .d.up{color:#13865c}.qz-try .d.dn{color:#d93a3a}
.qz-try.on .d.up{color:#7ee2b4}.qz-try.on .d.dn{color:#ffa39e}
.qz-q{border:1.5px solid #e8ebf1;border-radius:18px;padding:14px 16px;margin-top:12px}
.qz-q.ng{border-color:#f3cdca}
.qz-qh{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;font-size:14.5px;font-weight:700;line-height:1.55;color:var(--ink);text-align:left}
.qz-mark{flex:none;border-radius:99px;padding:3px 10px;font-size:11.5px;font-weight:800;white-space:nowrap}
.qz-mark.ok{background:#dff6ec;color:#11825a}.qz-mark.ng{background:#ffe8e6;color:#d93a3a}.qz-mark.na{background:#eef0f3;color:#5f6878}
.qz-cmp{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;margin:8px 0 2px;color:var(--ink2);text-align:left;line-height:1.5}
.qz-cmp b{font-weight:800}.qz-cmp b.r{color:#c62828}.qz-cmp b.g{color:#11704b}
.qz-opt{display:flex;align-items:center;gap:10px;border:1.5px solid #e8ebf1;border-radius:12px;padding:8px 12px;margin-top:7px;font-size:13.5px;text-align:left;color:var(--ink2);line-height:1.45}
.qz-opt .lt{width:22px;height:22px;border-radius:7px;background:#f0f2f6;display:grid;place-items:center;font-size:11px;font-weight:800;color:#5f6878;flex:none}
.qz-opt .tg{margin-left:auto;font-size:11.5px;font-weight:800;white-space:nowrap;padding-left:8px}
.qz-opt.g{border-color:#3bb37f;background:#effaf4;color:#0f6845}.qz-opt.g .lt{background:#3bb37f;color:#fff}
.qz-opt.r{border-color:#e57373;background:#fdf0f0;color:#b3261e}.qz-opt.r .lt{background:#e57373;color:#fff}
.qz-exp{font-size:12.5px;color:var(--sub);margin-top:9px;line-height:1.6;text-align:left}
.qz-pos{font-size:13px;font-weight:700;color:var(--ink2)}
.qz-pos b{color:var(--ink)}

/* 문항별 통계 */
.qz-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start}
.qz-bars{display:grid;gap:4px}
.qz-brow{display:grid;grid-template-columns:44px minmax(0,1fr) minmax(120px,1.4fr) 96px;align-items:center;gap:12px;font-size:13px;padding:7px 10px;border-radius:14px;cursor:pointer;border:0;background:transparent;width:100%;text-align:left;color:inherit}
.qz-brow:hover,.qz-brow.on{background:rgba(255,255,255,.75)}
.qz-brow .no{font-weight:800;color:var(--ink);text-align:center}
.qz-brow .tx{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink2)}
.qz-track{position:relative;height:12px;border-radius:0 4px 4px 0;background:#e8ecf2}
.qz-track i{position:absolute;left:0;top:0;bottom:0;border-radius:0 4px 4px 0;background:var(--blue)}
.qz-brow .v{text-align:right;font-weight:800;color:var(--ink);white-space:nowrap}
.qz-brow .v small{font-weight:600;color:var(--sub);margin-left:4px}
.qz-tip{position:fixed;z-index:400;pointer-events:none;background:#303236;color:#fff;border-radius:12px;padding:8px 12px;font-size:12.5px;line-height:1.5;box-shadow:0 10px 24px rgba(0,0,0,.25);max-width:320px}
.qz-tip b{color:#9cc8ff}
.qz-axis{display:grid;grid-template-columns:44px minmax(0,1fr) minmax(120px,1.4fr) 96px;gap:12px;padding:0 10px 4px;font-size:11px;color:var(--sub);font-weight:700}
.qz-axis .sc{display:flex;justify-content:space-between}
.qz-exp-row td{background:#fafbfd!important;padding:16px 18px!important}
.qz-dist{display:grid;gap:6px}
.qz-drow{display:grid;grid-template-columns:24px minmax(0,1fr) minmax(90px,.9fr) 82px;gap:10px;align-items:center;font-size:13px;text-align:left}
.qz-drow .lt{width:22px;height:22px;border-radius:7px;background:#eef0f4;display:grid;place-items:center;font-size:11px;font-weight:800;color:#5f6878}
.qz-drow.g .lt{background:#3bb37f;color:#fff}
.qz-drow .tx{line-height:1.45;color:var(--ink2)}
.qz-drow.g .tx{color:#0f6845;font-weight:700}
.qz-drow .bar{height:10px;border-radius:0 4px 4px 0;background:#e8ecf2;position:relative}
.qz-drow .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:0 4px 4px 0;background:#8fa3bf}
.qz-drow.g .bar i{background:#3bb37f}
.qz-drow .n{text-align:right;font-weight:700;color:var(--ink);white-space:nowrap}
.qz-drow .n small{color:var(--sub);font-weight:600;margin-left:3px}
.qz-sub-t{font-size:13px;font-weight:800;color:var(--ink);margin:0 0 10px;text-align:left}
.qz-people{display:flex;flex-wrap:wrap;gap:6px}
.qz-person{border:1.5px solid #e6e9ef;background:#fff;border-radius:99px;padding:5px 11px;font-size:12.5px;font-weight:700;color:var(--ink2);cursor:pointer}
.qz-person:hover{border-color:#f0b4ae;background:#fff6f5}
.qz-person small{color:#c62828;font-weight:800;margin-left:4px}

/* 문제 관리 */
.qz-man{display:grid;grid-template-columns:260px minmax(0,1fr) 340px;gap:18px;align-items:start}
.qz-man.list{grid-template-columns:minmax(0,1fr) 340px}
.qz-pane{border-radius:26px;padding:16px;background:linear-gradient(180deg,rgba(255,255,255,.92),rgba(246,247,250,.8));border:2px solid #fff;box-shadow:0 12px 28px rgba(50,80,130,.10)}
.qz-ql{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;max-height:calc(100vh - 220px);overflow:auto;padding:2px}
.qz-qi{display:flex;align-items:center;gap:8px;padding:9px 10px;border-radius:14px;font-size:13px;cursor:pointer;border:2px solid transparent;background:transparent;text-align:left;width:100%;color:var(--ink2)}
.qz-qi:hover{background:#fff}
.qz-qi.on{background:#fff;border-color:var(--blue);box-shadow:0 4px 12px rgba(43,140,255,.14)}
.qz-qi.drop-b{box-shadow:inset 0 3px 0 var(--blue)}
.qz-qi.drop-a{box-shadow:inset 0 -3px 0 var(--blue)}
.qz-qi.err{color:#b42318}
.qz-qi .hd{color:#b8bfca;cursor:grab;font-size:15px;line-height:1;user-select:none}
.qz-qi .no{font-weight:800;color:var(--ink);min-width:18px;text-align:center}
.qz-qi .tx{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qz-qi .pt{font-size:11.5px;color:var(--sub);font-weight:700;white-space:nowrap}
.qz-dot{width:8px;height:8px;border-radius:50%;flex:none;background:transparent}
.qz-dot.mod{background:#f5a623}.qz-dot.add{background:#22b07d}.qz-dot.err{background:#ef5350}
.qz-add{margin-top:10px;width:100%;border:2px dashed #cfd6e2;background:transparent;border-radius:14px;padding:10px;font-size:13px;font-weight:700;color:var(--sub);cursor:pointer}
.qz-add:hover{border-color:var(--blue);color:var(--blue-d);background:#f5f9ff}
.qz-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:11.5px;color:var(--sub);font-weight:600;margin-top:10px;padding:0 4px}
.qz-legend span{display:inline-flex;align-items:center;gap:5px}
.qz-ed-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.qz-ed-h .t{font-size:17px;font-weight:800;color:var(--ink);margin-right:auto}
.qz-lab{font-size:12.5px;font-weight:700;color:var(--ink2);margin:14px 0 6px;display:flex;align-items:center;gap:8px}
.qz-lab:first-of-type{margin-top:0}
.qz-lab small{font-weight:600;color:var(--sub)}
.qz-ta{width:100%;border:1.5px solid #dfe3ea;border-radius:14px;padding:10px 13px;font-size:14px;line-height:1.55;background:#fff;color:var(--ink);outline:0;resize:vertical}
.qz-ta:focus,.qz-oin:focus{border-color:var(--blue);box-shadow:0 0 0 3px rgba(43,140,255,.14)}
.qz-ta.bad,.qz-oin.bad{border-color:#ef8b85;background:#fffafa}
.qz-orow{display:flex;align-items:center;gap:8px;margin-top:7px}
.qz-rad{width:22px;height:22px;border-radius:50%;border:2px solid #c3cad6;background:#fff;flex:none;cursor:pointer;padding:0;display:grid;place-items:center}
.qz-rad:hover{border-color:#22b07d}
.qz-rad.on{border-color:#22b07d;background:#22b07d}
.qz-rad.on::after{content:"";width:8px;height:5px;border-left:2.2px solid #fff;border-bottom:2.2px solid #fff;transform:rotate(-45deg) translateY(-1px)}
.qz-olt{width:20px;font-size:12px;font-weight:800;color:var(--sub);text-align:center;flex:none}
.qz-oin{flex:1;min-width:0;height:40px;border:1.5px solid #dfe3ea;border-radius:12px;padding:0 12px;font-size:13.5px;background:#fff;color:var(--ink);outline:0}
.qz-orow.ans .qz-oin{border-color:#8fd3b5;background:#f6fcf9}
.qz-ans{font-size:11.5px;font-weight:800;color:#11825a;white-space:nowrap;width:30px}
.qz-ox{border:0;background:transparent;color:#a9b0bc;font-size:15px;cursor:pointer;width:30px;height:30px;border-radius:50%;flex:none}
.qz-ox:hover:not(:disabled){background:#ffeceb;color:#d93a3a}
.qz-ox:disabled{opacity:.3;cursor:default}
.qz-pts{display:flex;align-items:center;gap:8px}
.qz-pts input{width:90px;text-align:center}
.qz-ierr{margin-top:12px}
.qz-icon{border:1.5px solid #e1e5ec;background:#fff;border-radius:99px;height:32px;padding:0 11px;font-size:12px;font-weight:700;color:var(--ink2);cursor:pointer;white-space:nowrap}
.qz-icon:hover:not(:disabled){border-color:#c5ccd8}
.qz-icon:disabled{opacity:.4;cursor:default}
.qz-icon.del{color:#c62828}
.qz-icon.del:hover{background:#fff4f3;border-color:#f3c3bf}
.qz-cards{display:grid;gap:12px}
.qz-card{border-radius:20px;background:#fff;border:1.5px solid #e9ecf1;padding:14px 16px;text-align:left}
.qz-card.mod{border-color:#f6d49a}.qz-card.add{border-color:#9edcc0}.qz-card.err{border-color:#f3b7b2}
.qz-card-h{display:flex;align-items:flex-start;gap:10px}
.qz-card-h .n{flex:none;font-weight:800;color:var(--blue-d);font-size:13px;margin-top:1px}
.qz-card-h .t{flex:1;font-size:14.5px;font-weight:700;color:var(--ink);line-height:1.55}
.qz-card-h .m{flex:none;display:flex;gap:6px;align-items:center}
.qz-copts{display:grid;gap:4px;margin:8px 0 0 30px}
.qz-copt{font-size:13px;color:var(--ink2);line-height:1.5}
.qz-copt b{display:inline-block;width:18px;color:var(--sub)}
.qz-copt.g{color:#0f6845;font-weight:700}.qz-copt.g b{color:#11825a}
.qz-cexp{margin:8px 0 0 30px;font-size:12.5px;color:var(--sub);line-height:1.55}
.qz-prev{position:sticky;top:14px}
.qz-prev-h{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap}
.qz-prev-h b{font-size:13px;color:var(--ink)}
.qz-phone{border-radius:34px;border:9px solid #2b2e35;background:#f8fafc;overflow:hidden;box-shadow:0 18px 40px rgba(20,30,60,.22);margin:0 auto}
.qz-phone iframe{border:0;display:block;background:#f8fafc}
.qz-prev-n{font-size:12px;color:var(--sub);text-align:center;margin-top:10px;line-height:1.5}
.qz-status{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;color:var(--sub);margin:-2px 0 14px}
.qz-status b{color:var(--ink)}
.qz-chg{display:inline-flex;align-items:center;gap:6px;background:#fff6e3;color:#8a5300;border-radius:99px;padding:5px 12px;font-size:12px;font-weight:700}
.qz-spin{display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:qzspin .8s linear infinite;vertical-align:-2px}
@keyframes qzspin{to{transform:rotate(360deg)}}

/* 적용 · 이력 */
.qz-diff{display:grid;gap:8px}
.qz-dli{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.55;padding:10px 12px;border-radius:14px;background:#f8f9fb;text-align:left}
.qz-k{flex:none;min-width:44px;text-align:center;font-size:11.5px;font-weight:800;border-radius:8px;padding:2px 6px}
.qz-k.mod{background:#fff1d6;color:#8a5300}.qz-k.add{background:#dff6ec;color:#11825a}.qz-k.del{background:#ffe8e6;color:#c62828}.qz-k.mv{background:#e6f0ff;color:#1f4f99}
.qz-dli .body{flex:1;min-width:0}
.qz-dli .ttl{font-weight:700;color:var(--ink)}
.qz-ch{margin-top:4px;color:var(--ink2)}
.qz-ch .f{display:inline-block;min-width:40px;color:var(--sub);font-weight:700;font-size:12px}
.qz-ch del{color:#c62828;text-decoration:line-through;text-decoration-color:rgba(198,40,40,.5)}
.qz-ch ins{color:#11704b;text-decoration:none;font-weight:700}
.qz-steps{display:grid;gap:10px;margin-top:4px}
.qz-step{display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--ink2)}
.qz-step.wait{color:#9aa1ad}
.qz-si{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:800;color:#fff;flex:none;background:#d5dae3}
.qz-si.ok{background:#22b07d}.qz-si.run{background:var(--blue)}.qz-si.ng{background:#ef5350}
.qz-field{display:grid;gap:6px;margin-top:14px;font-size:12.5px;font-weight:700;color:var(--ink2)}
.qz-sum{display:flex;gap:8px;flex-wrap:wrap;margin:2px 0 12px}

@media (max-width:1400px){
  .qz-man{grid-template-columns:230px minmax(0,1fr) 300px}
  .qz-man.list{grid-template-columns:minmax(0,1fr) 300px}
}
@media (max-width:1180px){
  .qz-man,.qz-man.list{grid-template-columns:220px minmax(0,1fr)}
  .qz-man.list{grid-template-columns:minmax(0,1fr)}
  .qz-man .qz-prev-col{grid-column:1/-1}
  .qz-prev{position:static;max-width:380px;margin:0 auto}
  .qz-two{grid-template-columns:minmax(0,1fr)}
  .qz .nx-h1{font-size:42px}
}
@media (max-width:900px){
  .qz-man,.qz-man.list{grid-template-columns:minmax(0,1fr)}
  .qz-ql{max-height:300px}
  .qz-tbl{font-size:12.5px}
  .qz-tbl th,.qz-tbl td{padding:9px 5px}
  .qz-brow,.qz-axis{grid-template-columns:36px minmax(0,1fr) 76px;}
  .qz-brow .tx,.qz-axis .tx{display:none}
  .qz-dim{padding:10px}
  .qz-mh,.qz-mb{padding-left:18px;padding-right:18px}
}
`;

// ── 팝업 틀 (body 에 붙인다 — 화면 효과에 가려지지 않게) ──
let lockCount = 0;
function Modal({ size = "", onClose, children, label }) {
  useEffect(() => {
    lockCount++; const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { lockCount--; if (lockCount <= 0) document.body.style.overflow = prev; };
  }, []);
  return createPortal(
    <div className="qz-root qz-dim" role="dialog" aria-modal="true" aria-label={label}
      onMouseDown={e => { if (e.target === e.currentTarget && onClose) onClose(); }}>
      <div className={"qz-modal " + size}>{children}</div>
    </div>, document.body);
}
function Confirm({ title, children, buttons, onClose }) {
  useEffect(() => { const h = e => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  return (<Modal size="sm" onClose={onClose} label={title}>
    <div className="qz-mh"><p className="qz-mt">{title}</p></div>
    <div className="qz-mb" style={{ fontSize: 13.5, lineHeight: 1.65, color: "var(--ink2)" }}>{children}</div>
    <div className="qz-mf"><div className="r">{buttons.map(b => (
      <button key={b.label} className={b.kind === "primary" ? "qz-primary" : b.kind === "danger" ? "qz-primary" : "qz-btn2"}
        style={b.kind === "danger" ? { background: "#e5484d", boxShadow: "0 8px 18px rgba(229,72,77,.25)" } : undefined}
        onClick={b.onClick} disabled={b.disabled}>{b.label}</button>))}</div></div>
  </Modal>);
}
const SelCard = ({ Card, sel, ...p }) => (<div className={"qz-cardw" + (sel ? " sel" : "")}><Card {...p} /></div>);

// ═════════════════════════════════════════════════════════
// 진입점
// ═════════════════════════════════════════════════════════
export default function QuizAdmin(props) {
  const session = api.useQuizSession();
  return (<div className="nx-page qz-root qz" key="quiz">
    <style>{QZ_CSS}</style>
    {session ? <QuizMain {...props} /> : <QzLogin Head={props.Head} />}
  </div>);
}

// 로그인 창 없음 (2026-12-22) — 인사팀 업무 포털에서 열면 자동으로 이어진다. 여기는 이어받지 못했을 때의 안내만.
function QzLogin({ Head }) {
  const st = api.usePortalState();
  return (<>
    <Head chip="Quiz" title="OJT 퀴즈" capT="HR Admin Only" cap="응시 결과와 문제 관리는 인사팀 관리자만 볼 수 있습니다." />
    <div className="nx-glass qz-login">
      {st === "wait" ? <div className="t" role="status">불러오는 중…</div> : (<>
        <div className="t">인사팀 업무 포털에서 열어 주세요</div>
        <p className="qz-note">포털의 <b>입퇴사 관리 인사이트</b> 버튼으로 열면 따로 로그인하지 않아도 바로 보입니다.</p>
        {st !== "none" && <div className="qz-msg bad" role="alert">{st}</div>}
      </>)}
      {api.IS_MOCK && <button className="qz-primary" onClick={api.mockLogin}>개발용 가짜 자료로 보기</button>}
    </div>
  </>);
}

// 입사자에게 나눠 줄 퀴즈 QR (2026-12-22) — 그림은 public/quiz/qr.png (원본 HR\\온보딩 퀴즈\\OJT퀴즈_QR.png)
const QUIZ_URL = "https://onboarding.bimatrix.co.kr/quiz.html";
const QR_SRC = `${process.env.PUBLIC_URL || ""}/quiz/qr.png`;
function QzQr({ onClose, toast }) {
  useEffect(() => { const h = e => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(QUIZ_URL); toast("퀴즈 주소를 복사했습니다.", "success"); }
    catch { toast("복사하지 못했습니다. 주소를 직접 선택해 복사해 주세요.", "error"); }
  };
  return (<Modal size="sm" onClose={onClose} label="입사자용 퀴즈 QR">
    <div className="qz-mh qz-dtop"><p className="qz-mt">입사자용 퀴즈 QR</p><button className="qz-x" onClick={onClose} aria-label="닫기">✕</button></div>
    <div className="qz-mb" style={{ textAlign: "center" }}>
      <img src={QR_SRC} alt={`OJT 수강 확인 퀴즈 QR — ${QUIZ_URL}`} style={{ display: "block", margin: "0 auto", maxWidth: "100%", maxHeight: "calc(100vh - 230px)" }} />
    </div>
    <div className="qz-mf"><div className="r">
      <button className="qz-btn2" onClick={copy}>주소 복사</button>
      <a className="qz-primary" href={QR_SRC} download="OJT퀴즈_QR.png" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>그림 저장</a>
    </div></div>
  </Modal>);
}

function QuizMain({ employees, isTarget, rankOfPos, Head, Card, DateRange, toast, navGuard }) {
  const emps = useMemo(() => (api.IS_MOCK ? api.mockEmployees() : (employees || [])), [employees]);
  const targetFn = useMemo(() => (api.IS_MOCK ? () => true : isTarget), [isTarget]);
  const [sub, setSub] = useState("results");
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [live, setLive] = useState(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try { const d = await api.loadAdminData(); setData(d); setErr(""); }
    catch (e) { setErr(e.message || "자료를 불러오지 못했습니다."); }
    finally { setLoading(false); }
    const v = await api.fetchLiveVersion(); if (v != null) setLive(v);
  }, []);
  useEffect(() => { reload(); }, [reload]);

  // ── 자료 풀이 ──
  const vmap = useMemo(() => Object.fromEntries((data?.versions || []).map(v => [v.version, v])), [data]);
  const latest = useMemo(() => latestOf(data?.versions), [data]);
  const attempts = useMemo(() => (data?.results || []).map(r => enrich(r, vmap)).sort((a, b) => String(a.at).localeCompare(String(b.at))), [data, vmap]);
  const { rows, unmatched, byId } = useMemo(() => {
    const byName = {};
    emps.forEach(e => { const k = norm(e.name); if (k) (byName[k] = byName[k] || []).push(e); });
    const empOf = a => (byName[a.key]?.length === 1 ? byName[a.key][0] : null);
    const byEmp = {}, loose = {};
    attempts.forEach(a => {
      const e = empOf(a);
      if (e) (byEmp[e.id] = byEmp[e.id] || []).push(a);
      else (loose[a.key] = loose[a.key] || []).push(a);
    });
    const mk = (id, emp, list, f) => ({ id, emp, attempts: list, last: list[list.length - 1] || null, done: list.length > 0, ...f });
    const rows = emps.filter(e => targetFn(e) || byEmp[e.id])
      .map(e => mk(e.id, e, byEmp[e.id] || [], { name: e.name, dept: e.department || "", pos: e.position || "", join: e.joinDate || "" }));
    const unmatched = Object.entries(loose).map(([k, list]) => {
      const l = list[list.length - 1];
      return mk("u:" + k, null, list, { name: l.name, dept: l.department || "", pos: "", join: l.join_date || "" });
    });
    const byId = Object.fromEntries([...rows, ...unmatched].map(r => [r.id, r]));
    return { rows, unmatched, byId };
  }, [emps, attempts, targetFn]);

  // ── 필터 (하위 메뉴를 오가도 유지) ──
  const F0 = { q: "", from: "", to: "", dept: "전체", status: "all", low: false };
  const [rf, setRf] = useState(F0);
  const [rsort, setRsort] = useState({ key: "join", dir: -1 });
  const [sf, setSf] = useState({ ver: null, from: "", to: "", dept: "전체" });
  const [detail, setDetail] = useState(null);   // {list, index, wrongOnly, pin}
  const [unOpen, setUnOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  // ── 문제 편집 (하위 메뉴를 오가도 유지) ──
  const [ed, setEd] = useState(null);   // {qs, base, saved(JSON), draft}
  useEffect(() => {
    if (!data || ed) return;
    const d = data.draft;
    if (d && Array.isArray(d.questions)) setEd({ qs: clone(d.questions), base: latest?.version ?? null, saved: JSON.stringify(d.questions), draft: d });
    else { const qs = clone(latest?.questions || []); setEd({ qs, base: latest?.version ?? null, saved: JSON.stringify(qs), draft: null }); }
  }, [data, ed, latest]);
  const dirty = !!ed && JSON.stringify(ed.qs) !== ed.saved;
  const dirtyRef = useRef(false); dirtyRef.current = dirty;
  const [leave, setLeave] = useState(null);
  const [saving, setSaving] = useState(false);

  const saveDraft = useCallback(async () => {
    if (!ed) return false;
    setSaving(true);
    try {
      const at = await api.saveDraft(ed.qs, ed.base);
      setEd(e => ({ ...e, saved: JSON.stringify(e.qs), draft: { questions: e.qs, base_version: e.base, saved_at: at, saved_by: data?.me } }));
      toast("임시저장했습니다. 적용하기 전까지 입사자 화면은 바뀌지 않습니다.", "success");
      return true;
    } catch (e) { toast(e.message || "임시저장하지 못했습니다.", "error"); return false; }
    finally { setSaving(false); }
  }, [ed, data, toast]);

  // 다른 탭으로 가거나 로그아웃할 때: 저장 안 한 변경이 있으면 묻는다
  useEffect(() => {
    if (!navGuard) return;
    navGuard.current = go => { if (!dirtyRef.current) return true; setLeave({ go }); return false; };
    return () => { navGuard.current = null; };
  }, [navGuard]);
  useEffect(() => {
    if (!dirty) return;
    const h = e => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // ── 적용 뒤 입사자 화면 반영 확인 (사이트 배포 3~5분) ──
  const [pub, setPub] = useState(null);   // {version, phase:"deploying"|"live"|"slow", startedAt}
  useEffect(() => {
    if (!pub || pub.phase !== "deploying") return;
    let stop = false;
    const tick = async () => {
      const v = await api.fetchLiveVersion();
      if (stop) return;
      if (v != null) setLive(v);
      if (v != null && v >= pub.version) {
        setPub(p => ({ ...p, phase: "live" }));
        api.markSeenLive(pub.version);
        toast(`v${pub.version} 문제가 입사자 화면에 반영되었습니다.`, "success");
        api.loadAdminData().then(setData).catch(() => {});
      } else if (Date.now() - pub.startedAt > 12 * 60 * 1000) setPub(p => ({ ...p, phase: "slow" }));
    };
    const t = setInterval(tick, api.IS_MOCK ? 2500 : 15000);
    tick();
    return () => { stop = true; clearInterval(t); };
  }, [pub, toast]);

  // 반영 완료 안내는 잠시 보여 준 뒤 거둔다
  useEffect(() => {
    if (pub?.phase !== "live") return;
    const t = setTimeout(() => setPub(p => (p && p.phase === "live" ? null : p)), 20000);
    return () => clearTimeout(t);
  }, [pub]);

  async function afterPublish(version) {
    setPub({ version, phase: "deploying", startedAt: Date.now() });
    try { await api.clearDraft(); } catch {}
    // 편집 화면을 새 버전 기준으로 (적용 창이 닫히지 않게 편집 화면은 그대로 둔 채 내용만 바꾼다)
    try {
      const d = await api.loadAdminData(); setData(d);
      const nl = latestOf(d.versions); const q = clone(nl?.questions || []);
      setEd({ qs: q, base: nl?.version ?? null, saved: JSON.stringify(q), draft: null });
    } catch {}
  }

  const openDetail = (list, index, wrongOnly, pin) => { if (list.length) setDetail({ list, index: Math.max(0, index), wrongOnly: !!wrongOnly, pin: pin || null }); };
  const sortedRowsRef = useRef([]);

  const tabs = (<div className="qz-tabs" role="tablist">
    {[["results", "응시 결과"], ["stats", "문항별 통계"], ["manage", "문제 관리"]].map(([k, l]) => (
      <button key={k} role="tab" aria-selected={sub === k} className={"nx-pillbtn" + (sub === k ? " on" : "")} onClick={() => setSub(k)}>{l}</button>))}
    <span className="sp" />
    {live != null && <span className="qz-livepill">입사자 화면 문제 <b>v{live}</b></span>}
    <button className="qz-btn2" onClick={() => setQrOpen(true)}>QR 보기</button>
    <button className="qz-btn2" onClick={reload} disabled={loading}>{loading ? <span className="qz-spin" /> : "↻"} 새로고침</button>
    {qrOpen && <QzQr onClose={() => setQrOpen(false)} toast={toast} />}
  </div>);

  const headProps = { chip: "Quiz", title: "OJT 퀴즈", capT: "Onboarding Quiz", cap: "입사자 OJT 퀴즈의 응시 결과와 문제를 관리합니다." };
  if (!data) return (<>
    <Head {...headProps} />{tabs}
    <div className="nx-glass">{err ? <div className="qz-msg bad">{err}<br />Supabase 설정(SQL 실행·관리자 등록)이 끝났는지 확인해 주세요.</div> : <div className="qz-empty">불러오는 중…</div>}</div>
  </>);

  return (<>
    {err && <div className="qz-msg bad">{err}</div>}
    {sub === "results" && <QzResults {...{ Head, Card, DateRange, headProps, tabs, rows, unmatched, rankOfPos, f: rf, setF: rf2 => setRf(rf2), F0, sort: rsort, setSort: setRsort, openDetail, sortedRowsRef, onUnmatched: () => setUnOpen(true) }} />}
    {sub === "stats" && <QzStats {...{ Head, Card, DateRange, headProps, tabs, attempts, versions: data.versions, live, byId, rows, unmatched, f: sf, setF: setSf, openDetail, emps }} />}
    {sub === "manage" && ed && <QzManage {...{ Head, Card, headProps, tabs, ed, setEd, latest, versions: data.versions, attempts, live, pub, dirty, saving, saveDraft, toast, afterPublish, me: data.me }} />}

    {detail && <QzDetail {...detail} onIndex={i => setDetail(d => ({ ...d, index: i }))} onClose={() => setDetail(null)} />}
    {unOpen && <QzUnmatched rows={unmatched} onClose={() => setUnOpen(false)} openDetail={openDetail} />}
    {leave && <Confirm title="저장하지 않은 문제 변경이 있습니다" onClose={() => setLeave(null)} buttons={[
      { label: "계속 편집", onClick: () => setLeave(null) },
      { label: "저장하지 않고 나가기", onClick: () => { const g = leave.go; setLeave(null); setEd(e => ({ ...e, saved: JSON.stringify(e.qs) })); dirtyRef.current = false; g(); } },
      { label: saving ? "저장 중…" : "임시저장하고 나가기", kind: "primary", disabled: saving, onClick: async () => { const g = leave.go; if (await saveDraft()) { setLeave(null); dirtyRef.current = false; g(); } } },
    ]}>
      문제 관리에서 고친 내용을 아직 임시저장하지 않았습니다.<br />임시저장하면 다음에 들어왔을 때 이어서 고칠 수 있습니다. (입사자 화면은 '적용하기' 전까지 바뀌지 않습니다)
    </Confirm>}
  </>);
}

// ═════════════════════════════════════════════════════════
// 응시 결과
// ═════════════════════════════════════════════════════════
const R_COLS = [
  { k: "name", h: "이름" }, { k: "dept", h: "소속" }, { k: "pos", h: "직급" }, { k: "join", h: "입사일" }, { k: "taken", h: "응시일" },
  { k: "score", h: "점수" }, { k: "correct", h: "정답 수" }, { k: "wrong", h: "오답 수" }, { k: "status", h: "상태" }, { k: null, h: "상세보기" },
];
function QzResults({ Head, Card, DateRange, headProps, tabs, rows, unmatched, rankOfPos, f, setF, F0, sort, setSort, openDetail, sortedRowsRef, onUnmatched }) {
  const set = patch => setF({ ...f, ...patch });
  const q = norm(f.q).toLowerCase();
  const base = rows.filter(r => {
    if (q && !norm(r.name).toLowerCase().includes(q)) return false;
    const jd = String(r.join || "").slice(0, 10);
    if ((f.from || f.to) && (!jd || (f.from && jd < f.from) || (f.to && jd > f.to))) return false;
    return f.dept === "전체" || r.dept === f.dept;
  });
  const done = base.filter(r => r.done), low = done.filter(r => isLow(r.last));
  const avg = done.length ? done.reduce((s, r) => s + r.last.score, 0) / done.length : null;
  const shown = base.filter(r => (f.status === "all" || (f.status === "done") === r.done) && (!f.low || (r.done && isLow(r.last))));
  const val = (r, k) => {
    switch (k) {
      case "name": return r.name || "";
      case "dept": return r.dept || "";
      case "pos": return rankOfPos ? rankOfPos(r.pos) : r.pos || "";
      case "join": return r.join || "";
      case "taken": return r.last?.at || "";
      case "score": return r.last?.score ?? 0;
      case "correct": return r.last?.correct ?? 0;
      case "wrong": return r.last?.wrong ?? 0;
      case "status": return r.done ? 1 : 0;
      default: return 0;
    }
  };
  const sorted = shown.slice().sort((a, b) => {
    const k = sort.key;
    if (["taken", "score", "correct", "wrong"].includes(k) && a.done !== b.done) return a.done ? -1 : 1;   // 미응시는 늘 아래
    const va = val(a, k), vb = val(b, k);
    const c = typeof va === "string" ? va.localeCompare(vb, "ko") : va - vb;
    return c * sort.dir || String(a.name).localeCompare(String(b.name), "ko");
  });
  sortedRowsRef.current = sorted;
  const doneList = sorted.filter(r => r.done);
  const open = (r, wrongOnly) => openDetail(doneList, doneList.indexOf(r), wrongOnly);
  const depts = [...new Set(rows.map(r => r.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  const filtering = JSON.stringify(f) !== JSON.stringify(F0);
  const cardSel = f.low ? "low" : f.status;
  const pick = k => setF({ ...f, status: cardSel === k || k === "low" ? "all" : k, low: k === "low" ? cardSel !== "low" : false });

  function exportXlsx() {
    const cols = [{ h: "이름", w: 10 }, { h: "소속", w: 16 }, { h: "직급", w: 8 }, { h: "입사일", w: 12 }, { h: "응시일시", w: 17 }, { h: "점수", w: 7 }, { h: "총점", w: 7 },
      { h: "정답 수", w: 8 }, { h: "오답 수", w: 8 }, { h: "정답률(%)", w: 10 }, { h: "응시 횟수", w: 9 }, { h: "상태", w: 10 }, { h: "문제 버전", w: 10 }, { h: "틀린 문항", w: 22, left: true }];
    const data = sorted.map(r => {
      const a = r.last;
      return [r.name, r.dept, r.pos, r.join, a ? fmtDT(a.at) : "", a ? round1(a.score) : "", a ? round1(a.total) : "", a ? a.correct : "", a ? a.wrong : "",
        a && a.qs.length ? Math.round(a.correct / a.qs.length * 100) : "", r.attempts.length || "", r.done ? "응시 완료" : "미응시", a ? `v${a.v}` : "",
        a ? a.per.map((x, i) => (x.ok ? null : `Q${i + 1}`)).filter(Boolean).join(", ") : ""];
    });
    const d = new Date();
    downloadXlsx(`OJT퀴즈_응시결과_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.xlsx`, "응시 결과", cols, data);
  }

  return (<>
    <Head {...headProps}>
      <div className="nx-cards c5">
        <SelCard Card={Card} sel={cardSel === "all"} icon={IC.users} bg="#eaf2ff" n={base.length} l="전체 대상자" hint={cardSel === "all" ? "조회 중" : "클릭 → 조회"} onClick={() => pick("all")} />
        <SelCard Card={Card} sel={cardSel === "done"} icon={IC.check} bg="#dff6ec" n={done.length} l="응시 완료" hint={cardSel === "done" ? "조회 중" : "클릭 → 조회"} onClick={() => pick("done")} />
        <SelCard Card={Card} sel={cardSel === "none"} icon={IC.wait} bg="#eef0f3" n={base.length - done.length} l="미응시" hint={cardSel === "none" ? "조회 중" : "클릭 → 조회"} onClick={() => pick("none")} />
        <Card icon={IC.score} bg="#efeaff" n={avg == null ? "-" : <>{fmtPt(avg)}<span style={{ fontSize: 15, marginLeft: 2 }}>점</span></>} l="평균 점수" hint={`응시 ${done.length}명 기준`} />
        <SelCard Card={Card} sel={cardSel === "low"} icon={IC.low} bg="#ffe8e6" n={low.length} l={`${LOW}점 이하`} color={low.length ? "#d93a3a" : undefined} hint={cardSel === "low" ? "조회 중" : "클릭 → 조회"} onClick={() => pick("low")} />
      </div>
    </Head>
    {tabs}
    <div className="nx-glass">
      <div className="nx-ttl">
        <div className="nx-k"><b>응시 결과</b>{filtering ? `${rows.length}명 중 ${sorted.length}명` : `대상자 ${rows.length}명`}</div>
        <div className="nx-tools">
          {unmatched.length > 0 && <button className="qz-btn2 warn" onClick={onUnmatched} title="퀴즈에 적은 이름이 입사자 명단과 맞지 않는 응시">명단에 없는 응시자 <b style={{ color: "#b4560a" }}>{unmatched.length}</b></button>}
          <button className="qz-btn2" onClick={exportXlsx} disabled={!sorted.length}>엑셀 다운로드</button>
        </div>
      </div>
      <div className="qz-filters">
        <label className="nx-search">{IC.search}
          <input value={f.q} onChange={e => set({ q: e.target.value })} placeholder="이름 검색" autoComplete="off" aria-label="이름 검색" />
          {f.q && <button className="clr" title="지우기" onClick={e => { e.preventDefault(); set({ q: "" }); }}>✕</button>}
        </label>
        <DateRange label="입사일" from={f.from} to={f.to} onChange={(a, b) => set({ from: a, to: b })} />
        <span className="nx-selw"><select className="nx-sel" value={f.dept} onChange={e => set({ dept: e.target.value })} aria-label="소속">
          <option value="전체">소속 전체</option>{depts.map(d => <option key={d} value={d}>{d}</option>)}</select></span>
        <span className="nx-selw"><select className="nx-sel" value={f.status} onChange={e => set({ status: e.target.value })} aria-label="응시 상태">
          <option value="all">응시 상태 전체</option><option value="done">응시 완료</option><option value="none">미응시</option></select></span>
        <label className={"qz-check" + (f.low ? " on" : "")}><input type="checkbox" checked={f.low} onChange={e => set({ low: e.target.checked })} />{LOW}점 이하만</label>
        <button className="qz-reset" onClick={() => { setF(F0); setSort({ key: "join", dir: -1 }); }} disabled={!filtering && sort.key === "join" && sort.dir === -1}>↺ 필터 초기화</button>
      </div>
      {rows.length === 0 ? (
        <div className="qz-empty">대상자가 없습니다.<br />'OJT 퀴즈 완료' 항목이 있는 입사자가 대상자로 잡힙니다.</div>
      ) : (
        <div className="qz-tblw"><table className="qz-tbl">
          <thead><tr>{R_COLS.map(c => (
            <th key={c.h} className={(c.k ? "srt" : "") + (sort.key === c.k ? " act" : "")} aria-sort={sort.key === c.k ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
              onClick={c.k ? () => setSort(s => (s.key === c.k ? { key: c.k, dir: -s.dir } : { key: c.k, dir: ["score", "taken", "join", "correct", "wrong"].includes(c.k) ? -1 : 1 })) : undefined}
              title={c.k ? "누를 때마다 오름차순 ↔ 내림차순" : undefined}>
              {c.h}{c.k && <span className="ar">{sort.key === c.k ? (sort.dir === 1 ? "▲" : "▼") : "↕"}</span>}
            </th>))}</tr></thead>
          <tbody>
            {sorted.map(r => {
              const a = r.last, lo = isLow(a);
              return (<tr key={r.id} className={(r.done ? "click" : "") + (lo ? " low" : "")} onClick={r.done ? () => open(r, false) : undefined} title={r.done ? "누르면 상세보기" : undefined}>
                <td><span className="nm">{r.name}</span></td>
                <td>{r.dept || "-"}</td>
                <td>{r.pos || "-"}</td>
                <td>{r.join || "-"}</td>
                <td title={a ? fmtDT(a.at) : undefined}>{a ? fmtDay(a.at) : <span className="muted">-</span>}</td>
                <td>{a ? <><span className={"sc" + (lo ? " bad" : "")}>{fmtPt(a.score)}점</span>{r.attempts.length > 1 && <span className="tries" title={`${r.attempts.length}번 응시 · 가장 최근 결과`}>({r.attempts.length}회)</span>}</> : <span className="muted">-</span>}</td>
                <td>{a ? a.correct : <span className="muted">-</span>}</td>
                <td>{a ? (a.wrong > 0 ? <button className={"qz-wl" + (lo ? " bad" : "")} title="이 입사자의 오답만 보기" onClick={e => { e.stopPropagation(); open(r, true); }}>{a.wrong}</button> : 0) : <span className="muted">-</span>}</td>
                <td><span className={"nx-badge " + (r.done ? "ok" : "none")}>{r.done ? "응시 완료" : "미응시"}</span></td>
                <td>{a ? <button className="nx-btn e" onClick={e => { e.stopPropagation(); open(r, false); }}>보기</button> : <span className="muted">-</span>}</td>
              </tr>);
            })}
            {sorted.length === 0 && <tr><td colSpan={R_COLS.length} className="qz-empty">조건에 맞는 인원이 없습니다.</td></tr>}
          </tbody>
        </table></div>
      )}
    </div>
  </>);
}

function QzUnmatched({ rows, onClose, openDetail }) {
  return (<Modal size="md" onClose={onClose} label="명단에 없는 응시자">
    <div className="qz-mh"><div className="qz-dtop"><div><p className="qz-mt">명단에 없는 응시자 {rows.length}명</p>
      <div className="qz-dmeta">퀴즈에 적은 이름이 입사자 명단과 맞지 않는 응시입니다 (오타·명단 미등록·같은 이름 두 명).<br />입사자 명단의 이름을 바로잡으면 자동으로 대상자에 연결됩니다.</div></div>
      <button className="qz-x" onClick={onClose} aria-label="닫기">✕</button></div></div>
    <div className="qz-mb"><div className="qz-tblw"><table className="qz-tbl">
      <thead><tr><th>퀴즈에 적은 이름</th><th>적은 소속</th><th>적은 입사일</th><th>응시일</th><th>점수</th><th>상세보기</th></tr></thead>
      <tbody>{rows.map((r, i) => (<tr key={r.id} className={"click" + (isLow(r.last) ? " low" : "")} onClick={() => openDetail(rows, i, false)}>
        <td><span className="nm">{r.name}</span></td><td>{r.dept || "-"}</td><td>{r.join || "-"}</td><td>{fmtDay(r.last.at)}</td>
        <td><span className={"sc" + (isLow(r.last) ? " bad" : "")}>{fmtPt(r.last.score)}점</span>{r.attempts.length > 1 && <span className="tries">({r.attempts.length}회)</span>}</td>
        <td><button className="nx-btn e" onClick={e => { e.stopPropagation(); openDetail(rows, i, false); }}>보기</button></td>
      </tr>))}</tbody>
    </table></div></div>
  </Modal>);
}

// ═════════════════════════════════════════════════════════
// 상세보기 (팝업): 응시 당시 문제 · 입사자 답 · 정답 비교, 회차별 결과, 이전/다음 응시자
// ═════════════════════════════════════════════════════════
function QzDetail({ list, index, wrongOnly: initWrong, pin, onIndex, onClose }) {
  const row = list[index];
  const [wrongOnly, setWrongOnly] = useState(initWrong);
  const [attId, setAttId] = useState(null);
  const bodyRef = useRef(null);
  useEffect(() => { setAttId(pin?.[row?.id] ?? row?.last?.id ?? null); if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [row, pin]);
  useEffect(() => {
    const h = e => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      else if (e.key === "ArrowRight" && index < list.length - 1) onIndex(index + 1);
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, [index, list.length, onClose, onIndex]);
  if (!row) return null;
  const att = row.attempts.find(a => a.id === attId) || row.last;
  const ai = row.attempts.indexOf(att);
  const lo = isLow(att);
  const items = att.qs.map((q, i) => ({ q, i, r: att.per[i] })).filter(x => !wrongOnly || !x.r.ok);
  const meta = row.emp ? [row.dept, row.pos, row.join && `입사 ${row.join}`].filter(Boolean).join(" · ")
    : `명단에 없는 응시자 · 퀴즈에 적은 소속 ${row.dept || "-"} · 입사일 ${row.join || "-"}`;
  return (<Modal size="" onClose={onClose} label={`${row.name} 응시 결과`}>
    <div className="qz-mh">
      <div className="qz-dtop">
        <div style={{ minWidth: 0 }}><div className="qz-dname">{row.name}</div><div className="qz-dmeta">{meta}</div></div>
        <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
          <div className="qz-dscore"><div className={"s" + (lo ? " bad" : "")}>{fmtPt(att.score)}<small>/ {fmtPt(att.total)}점</small></div>
            <div className="t">정답 {att.correct} · 오답 {att.wrong}</div></div>
          <button className="qz-x" onClick={onClose} aria-label="닫기">✕</button>
        </div>
      </div>
      {row.attempts.length > 1 && (<div className="qz-tries"><span>회차</span>
        {row.attempts.map((a, i) => {
          const prev = row.attempts[i - 1]; const d = prev ? round1(a.score - prev.score) : 0;
          return (<button key={a.id} className={"qz-try" + (a === att ? " on" : "")} onClick={() => setAttId(a.id)} title={`${fmtDT(a.at)} · 문제 v${a.v}`}>
            {i + 1}회 · {fmtMD(a.at)} · {fmtPt(a.score)}점{prev && d !== 0 && <span className={"d " + (d > 0 ? "up" : "dn")}>{d > 0 ? "▲" : "▼"}{fmtPt(Math.abs(d))}</span>}
          </button>);
        })}</div>)}
      <div className="qz-dbar">
        <span className="info">응시 {fmtDT(att.at)}{row.attempts.length > 1 ? ` (${ai + 1}회차)` : ""} · 문제 v{att.v} (응시 당시 문제){att.source === "import" ? " · 옛 구글 설문 결과" : ""}</span>
        <button className={"qz-btn2" + (!wrongOnly ? " on" : "")} onClick={() => setWrongOnly(false)}>전체 문제 {att.qs.length}</button>
        <button className={"qz-btn2" + (wrongOnly ? " on" : "")} onClick={() => setWrongOnly(true)}>오답만 보기 {att.wrong}</button>
      </div>
    </div>
    <div className="qz-mb" ref={bodyRef}>
      {!att.qs.length && <div className="qz-msg warn">이 응시의 문제 버전(v{att.v}) 기록을 찾지 못했습니다.</div>}
      {items.length === 0 && att.qs.length > 0 && <div className="qz-empty">틀린 문제가 없습니다. 🎉</div>}
      {items.map(({ q, i, r }) => {
        const answered = r.pick != null;
        return (<div key={q.id || i} className={"qz-q" + (r.ok ? "" : " ng")}>
          <div className="qz-qh"><span>Q{i + 1}. {q.text}</span>
            <span className={"qz-mark " + (r.ok ? "ok" : answered ? "ng" : "na")}>{r.ok ? "정답" : answered ? "오답" : "응답 없음"}</span></div>
          {!r.ok && (<div className="qz-cmp">
            <span>입사자 답 <b className="r">{answered ? `${L(r.pick)}. ${q.options[r.pick]}` : (r.text ? `"${r.text}" (보기와 다른 글자)` : "없음")}</b></span>
            <span>→ 정답 <b className="g">{L(q.answer)}. {q.options[q.answer]}</b></span>
          </div>)}
          {q.options.map((o, oi) => {
            const isAns = oi === q.answer, isPick = oi === r.pick;
            const cls = isAns ? " g" : isPick ? " r" : "";
            return (<div key={oi} className={"qz-opt" + cls}><span className="lt">{L(oi)}</span><span>{o}</span>
              {(isAns || isPick) && <span className="tg">{isPick && isAns ? "입사자 답 · 정답" : isPick ? "입사자 답" : "정답"}</span>}</div>);
          })}
          <div className="qz-exp">배점 {fmtPt(q.points)}점{q.explain ? ` · 해설: ${q.explain}` : ""}</div>
        </div>);
      })}
    </div>
    <div className="qz-mf">
      <button className="qz-btn2" onClick={() => onIndex(index - 1)} disabled={index <= 0}>‹ 이전 응시자</button>
      <span className="qz-pos"><b>{index + 1}</b> / {list.length}명</span>
      <button className="qz-btn2" onClick={() => onIndex(index + 1)} disabled={index >= list.length - 1}>다음 응시자 ›</button>
    </div>
  </Modal>);
}

// ═════════════════════════════════════════════════════════
// 문항별 통계 — 한 버전씩만 (버전이 다르면 문제가 달라 합치지 않는다), 재응시자는 그 버전의 최신 결과만
// ═════════════════════════════════════════════════════════
const S_COLS = [{ k: "no", h: "문항" }, { k: null, h: "문제 내용", l: true }, { k: "n", h: "응시자 수" }, { k: "right", h: "정답자 수" }, { k: "wrong", h: "오답자 수" },
  { k: "rr", h: "정답률" }, { k: "wr", h: "오답률" }, { k: null, h: "자세히" }];
function QzStats({ Head, Card, DateRange, headProps, tabs, attempts, versions, live, byId, f, setF, openDetail }) {
  const [sort, setSort] = useState({ key: "wr", dir: -1 });
  const [openQ, setOpenQ] = useState(null);
  const [tip, setTip] = useState(null);
  const counts = useMemo(() => { const c = {}; attempts.forEach(a => { c[a.v] = (c[a.v] || 0) + 1; }); return c; }, [attempts]);
  const vers = versions.filter(v => counts[v.version] || v.version === live).map(v => v.version).sort((a, b) => b - a);
  const ver = f.ver ?? (counts[live] ? live : (vers.find(v => counts[v]) ?? live ?? vers[0]));
  const vq = versions.find(v => v.version === ver)?.questions || [];
  const rowKeyOf = a => Object.values(byId).find(r => r.attempts.includes(a));
  // 사람마다 그 버전의 가장 최근 응시 하나
  const pop = useMemo(() => {
    const m = new Map();
    attempts.filter(a => a.v === ver).forEach(a => { const r = rowKeyOf(a); if (r) m.set(r.id, { row: r, att: a }); });
    return [...m.values()].filter(({ row, att }) => {
      const jd = String(row.emp ? row.join : att.join_date || "").slice(0, 10);
      if ((f.from || f.to) && (!jd || (f.from && jd < f.from) || (f.to && jd > f.to))) return false;
      return f.dept === "전체" || (row.emp ? row.dept : att.department) === f.dept;
    });
  }, [attempts, ver, f, byId]); // eslint-disable-line react-hooks/exhaustive-deps
  const depts = [...new Set(Object.values(byId).map(r => r.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  const stats = vq.map((q, i) => {
    const cnt = q.options.map(() => 0); let none = 0, right = 0; const wrongs = [];
    pop.forEach(p => {
      const pk = p.att.per[i]?.pick;
      if (pk != null && pk < cnt.length) { cnt[pk]++; if (pk === q.answer) right++; else wrongs.push({ ...p, pk }); }
      else { none++; wrongs.push({ ...p, pk: null }); }
    });
    const n = pop.length;
    return { i, q, n, right, wrong: n - right, rr: n ? right / n : 0, wr: n ? (n - right) / n : 0, cnt, none, wrongs };
  });
  const val = (s, k) => (k === "no" ? s.i : s[k]);
  const table = stats.slice().sort((a, b) => (val(a, sort.key) - val(b, sort.key)) * sort.dir || a.i - b.i);
  const chart = stats.slice().sort((a, b) => b.wr - a.wr || a.i - b.i);
  const avgScore = pop.length ? pop.reduce((s, p) => s + p.att.score, 0) / pop.length : null;
  const avgRate = pop.length && vq.length ? pop.reduce((s, p) => s + p.att.correct / vq.length, 0) / pop.length : null;
  const worst = pop.length ? chart[0] : null;
  const filtering = !!(f.from || f.to || f.dept !== "전체");
  const goQ = i => { setOpenQ(i); setTimeout(() => document.getElementById(`qz-srow-${i}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 30); };
  const openWrong = (s, w) => {
    const list = s.wrongs.map(x => x.row);
    const pin = Object.fromEntries(s.wrongs.map(x => [x.row.id, x.att.id]));
    openDetail(list, list.indexOf(w.row), true, pin);
  };

  return (<>
    <Head {...headProps}>
      <div className="nx-cards">
        <Card icon={IC.users} bg="#eaf2ff" n={pop.length} l="집계 응시자" hint={`문제 v${ver ?? "-"} · 1인 최신 1회`} />
        <Card icon={IC.score} bg="#efeaff" n={avgScore == null ? "-" : <>{fmtPt(avgScore)}<span style={{ fontSize: 15, marginLeft: 2 }}>점</span></>} l="평균 점수" hint="총점 10점" />
        <Card icon={IC.pct} bg="#dff6ec" n={avgRate == null ? "-" : pct(avgRate)} l="평균 정답률" hint={`${vq.length}문제 기준`} />
        <Card icon={IC.low} bg="#ffe8e6" n={worst ? `Q${worst.i + 1}` : "-"} l="오답률 최고 문항" hint={worst ? `오답률 ${pct(worst.wr)}` : "응시자 없음"} color={worst ? "#d93a3a" : undefined} onClick={worst ? () => goQ(worst.i) : undefined} />
      </div>
    </Head>
    {tabs}
    <div className="qz-filters">
      <span className="nx-selw"><select className="nx-sel" value={ver ?? ""} onChange={e => { setF({ ...f, ver: Number(e.target.value) }); setOpenQ(null); }} aria-label="문제 버전">
        {vers.map(v => <option key={v} value={v}>문제 v{v}{v === live ? " (사용 중)" : ""} · {counts[v] || 0}건</option>)}</select></span>
      <DateRange label="입사일" from={f.from} to={f.to} onChange={(a, b) => setF({ ...f, from: a, to: b })} />
      <span className="nx-selw"><select className="nx-sel" value={f.dept} onChange={e => setF({ ...f, dept: e.target.value })} aria-label="소속">
        <option value="전체">소속 전체</option>{depts.map(d => <option key={d} value={d}>{d}</option>)}</select></span>
      <button className="qz-reset" disabled={!filtering && f.ver == null} onClick={() => setF({ ver: null, from: "", to: "", dept: "전체" })}>↺ 필터 초기화</button>
      <span className="qz-note" style={{ marginLeft: "auto" }}>문제 버전마다 따로 집계합니다 · 재응시자는 그 버전의 최신 결과만</span>
    </div>

    {pop.length === 0 ? (<div className="nx-glass"><div className="qz-empty">이 조건에 맞는 응시 결과가 없습니다.</div></div>) : (<>
      <div className="nx-glass">
        <div className="nx-ttl" style={{ minHeight: 0 }}><div className="nx-k"><b>문항별 오답률</b>높은 순 · 막대를 누르면 아래 표에서 자세히</div></div>
        <div className="qz-axis"><span /><span className="tx" /><span className="sc"><span>0%</span><span>50%</span><span>100%</span></span><span /></div>
        <div className="qz-bars" onMouseLeave={() => setTip(null)}>
          {chart.map(s => (
            <button key={s.i} className={"qz-brow" + (openQ === s.i ? " on" : "")} onClick={() => goQ(s.i)}
              onMouseMove={e => setTip({ x: e.clientX, y: e.clientY, s })} aria-label={`Q${s.i + 1} 오답률 ${pct(s.wr)}`}>
              <span className="no">Q{s.i + 1}</span>
              <span className="tx">{s.q.text}</span>
              <span className="qz-track"><i style={{ width: `${s.wr * 100}%` }} /></span>
              <span className="v">{pct(s.wr)}<small>{s.wrong}/{s.n}명</small></span>
            </button>))}
        </div>
      </div>
      {tip && createPortal(<div className="qz-root qz-tip" style={{ left: Math.min(tip.x + 14, window.innerWidth - 330), top: tip.y + 14 }}>
        <b>Q{tip.s.i + 1}</b> {tip.s.q.text}<br />오답률 <b>{pct(tip.s.wr)}</b> · 오답 {tip.s.wrong}명 / 응시 {tip.s.n}명</div>, document.body)}

      <div className="nx-glass">
        <div className="nx-ttl" style={{ minHeight: 0 }}><div className="nx-k"><b>문항별 정답·오답</b>문제 v{ver} · {pop.length}명</div></div>
        <div className="qz-tblw"><table className="qz-tbl">
          <thead><tr>{S_COLS.map(c => (
            <th key={c.h} className={(c.l ? "l " : "") + (c.k ? "srt" : "") + (sort.key === c.k ? " act" : "")} onClick={c.k ? () => setSort(s => (s.key === c.k ? { key: c.k, dir: -s.dir } : { key: c.k, dir: c.k === "no" ? 1 : -1 })) : undefined}>
              {c.h}{c.k && <span className="ar">{sort.key === c.k ? (sort.dir === 1 ? "▲" : "▼") : "↕"}</span>}</th>))}</tr></thead>
          <tbody>{table.map(s => (<StatRow key={s.i} s={s} open={openQ === s.i} onToggle={() => setOpenQ(o => (o === s.i ? null : s.i))} onPerson={w => openWrong(s, w)} />))}</tbody>
        </table></div>
      </div>
    </>)}
  </>);
}
function StatRow({ s, open, onToggle, onPerson }) {
  const max = Math.max(1, s.n);
  return (<>
    <tr id={`qz-srow-${s.i}`} className={"click" + (open ? " on" : "")} onClick={onToggle}>
      <td><b>Q{s.i + 1}</b></td>
      <td className="l">{s.q.text}</td>
      <td>{s.n}</td><td>{s.right}</td>
      <td>{s.wrong > 0 ? <b style={{ color: "#d93a3a" }}>{s.wrong}</b> : 0}</td>
      <td>{pct(s.rr)}</td>
      <td><b style={{ color: s.wr >= 0.5 ? "#d93a3a" : "var(--ink)" }}>{pct(s.wr)}</b></td>
      <td><button className="qz-icon" onClick={e => { e.stopPropagation(); onToggle(); }} aria-expanded={open}>{open ? "접기 ▲" : "펼치기 ▼"}</button></td>
    </tr>
    {open && (<tr className="qz-exp-row"><td colSpan={S_COLS.length}>
      <div className="qz-two">
        <div><p className="qz-sub-t">선택지별 응답 분포</p><div className="qz-dist">
          {s.q.options.map((o, oi) => (<div key={oi} className={"qz-drow" + (oi === s.q.answer ? " g" : "")}>
            <span className="lt">{L(oi)}</span><span className="tx">{o}{oi === s.q.answer && " (정답)"}</span>
            <span className="bar"><i style={{ width: `${(s.cnt[oi] / max) * 100}%` }} /></span>
            <span className="n">{s.cnt[oi]}명<small>{pct(s.cnt[oi] / max)}</small></span></div>))}
          {s.none > 0 && <div className="qz-drow"><span className="lt">-</span><span className="tx">응답 기록 없음</span><span className="bar"><i style={{ width: `${(s.none / max) * 100}%` }} /></span><span className="n">{s.none}명</span></div>}
        </div></div>
        <div><p className="qz-sub-t">오답자 명단 {s.wrongs.length}명 <span style={{ fontWeight: 600, color: "var(--sub)" }}>· 누르면 그 사람의 오답 보기</span></p>
          {s.wrongs.length === 0 ? <div className="qz-note">모두 맞혔습니다.</div> : (<div className="qz-people">
            {s.wrongs.map(w => (<button key={w.row.id} className="qz-person" onClick={() => onPerson(w)} title={w.row.dept}>
              {w.row.name}<small>{w.pk != null ? L(w.pk) : "-"}</small></button>))}</div>)}
        </div>
      </div>
    </td></tr>)}
  </>);
}

// ═════════════════════════════════════════════════════════
// 문제 관리 — 왼쪽 목록 · 가운데 편집 · 오른쪽 입사자 화면 미리보기 (목록형 보기로 바꿀 수 있다)
// ═════════════════════════════════════════════════════════
function QzManage({ Head, Card, headProps, tabs, ed, setEd, latest, versions, attempts, live, pub, dirty, saving, saveDraft, toast, afterPublish, me }) {
  const [mode, setMode] = useState("edit");
  const [selId, setSelId] = useState(null);
  const [ask, setAsk] = useState(null);         // 확인창
  const [applyOpen, setApplyOpen] = useState(false);
  const [histOpen, setHistOpen] = useState(false);
  const [drag, setDrag] = useState(null);       // {id, over, pos}
  const [prevStart, setPrevStart] = useState(false);
  const qs = ed.qs;
  const sel = qs.find(q => q.id === selId) || qs[0] || null;
  const selIdx = sel ? qs.indexOf(sel) : -1;
  const baseQs = useMemo(() => latest?.questions || [], [latest]);
  const diff = useMemo(() => diffQs(baseQs, qs), [baseQs, qs]);
  const val = useMemo(() => validate(qs), [qs]);
  const errIdx = new Set(val.errors.map(e => e.i));
  const stateOf = q => (errIdx.has(qs.indexOf(q)) ? "err" : diff.addedIds.has(q.id) ? "add" : diff.changedIds.has(q.id) ? "mod" : "");
  const setQs = fn => setEd(e => ({ ...e, qs: fn(e.qs) }));
  const upd = (id, patch) => setQs(list => list.map(q => (q.id === id ? { ...q, ...patch } : q)));
  const canApply = diff.count > 0 && val.errors.length === 0 && val.totalOk && !(pub && pub.phase === "deploying");
  const draftOld = ed.draft && ed.draft.base_version != null && latest && ed.draft.base_version !== latest.version;

  function addQ() {
    const q = { id: newId(), text: "", options: ["", "", "", ""], answer: null, points: 1, explain: "" };
    setQs(list => [...list, q]); setSelId(q.id); setMode("edit");
  }
  function dupQ(q) {
    const c = { ...clone(q), id: newId() };
    setQs(list => { const i = list.findIndex(x => x.id === q.id); const n = list.slice(); n.splice(i + 1, 0, c); return n; });
    setSelId(c.id); toast(`${qs.indexOf(q) + 1}번 문제를 복제했습니다.`, "info");
  }
  function delQ(q) {
    const i = qs.indexOf(q);
    setAsk({ title: `${i + 1}번 문제를 삭제할까요?`, body: <>“{q.text || "(내용 없음)"}”<br />적용하기 전까지는 입사자 화면에 그대로 있고, '변경 취소'로 되돌릴 수 있습니다.</>,
      ok: "삭제", danger: true, run: () => { setQs(list => list.filter(x => x.id !== q.id)); setSelId(qs[i + 1]?.id || qs[i - 1]?.id || null); } });
  }
  function moveQ(q, d) {
    setQs(list => { const i = list.findIndex(x => x.id === q.id), j = i + d; if (j < 0 || j >= list.length) return list; const n = list.slice(); [n[i], n[j]] = [n[j], n[i]]; return n; });
  }
  function dropAt(targetId, pos) {
    const from = drag?.id; setDrag(null);
    if (!from || from === targetId) return;
    setQs(list => { const n = list.filter(x => x.id !== from); const m = list.find(x => x.id === from); let i = n.findIndex(x => x.id === targetId); if (pos === "a") i++; n.splice(i, 0, m); return n; });
  }
  function discard() {
    setAsk({ title: "변경을 모두 취소할까요?", body: <>문제를 지금 입사자 화면 기준(v{latest?.version})으로 되돌리고, 임시저장도 지웁니다.</>, ok: "변경 취소", danger: true,
      run: async () => { try { await api.clearDraft(); } catch {} const q = clone(baseQs); setEd({ qs: q, base: latest?.version ?? null, saved: JSON.stringify(q), draft: null }); toast("변경을 취소했습니다.", "info"); } });
  }
  function restore(v) {
    setHistOpen(false);
    setAsk({ title: `v${v.version} 문제를 편집 화면에 불러올까요?`, body: <>지금 편집 중인 내용은 v{v.version} 문제로 바뀝니다.<br />확인한 뒤 '적용하기'를 누르면 새 버전으로 기록됩니다 (이력은 지워지지 않습니다).</>, ok: "불러오기",
      run: () => { setQs(() => clone(v.questions)); setSelId(null); setMode("edit"); toast(`v${v.version} 문제를 불러왔습니다. 확인 후 '적용하기'를 누르세요.`, "info"); } });
  }

  const pubBanner = pub && (pub.phase === "deploying" ? <div className="qz-msg info"><span className="qz-spin" />&nbsp; v{pub.version} 적용됨 — 입사자 사이트에 배포하는 중입니다 (보통 3~5분). 이 화면을 떠나도 배포는 계속됩니다.</div>
    : pub.phase === "live" ? <div className="qz-msg ok">v{pub.version} 문제가 입사자 화면에 반영되었습니다.</div>
    : <div className="qz-msg warn">v{pub.version}이 GitHub 에는 올라갔지만 아직 입사자 화면에서 확인되지 않습니다. GitHub 의 Actions(배포) 기록을 확인해 주세요.</div>);

  return (<>
    <Head {...headProps}>
      <div className="nx-cards">
        <Card icon={IC.live} bg="#eaf2ff" n={live != null ? `v${live}` : "-"} l="입사자 화면 문제" hint={latest ? `${fmtDay(latest.live_at || latest.created_at)} 적용` : ""} />
        <Card icon={IC.list} bg="#eaf2ff" n={qs.length} l="문제 수" hint={qs.length !== baseQs.length ? `지금 ${baseQs.length}문제 → ${qs.length}문제` : "편집 중 기준"} />
        <Card icon={IC.score} bg={val.totalOk ? "#efeaff" : "#fff4dc"} n={<>{fmtPt(val.total)}<span style={{ fontSize: 15, marginLeft: 2 }}>점</span></>} l="총점" color={val.totalOk ? undefined : "#d97706"} hint={val.totalOk ? "10점 만점" : "10점이 되게 맞춰 주세요"} />
        <Card icon={IC.edit} bg="#fff4dc" n={diff.count} l="적용 전 변경" hint={diff.count ? `추가 ${diff.added.length} · 수정 ${diff.changed.length} · 삭제 ${diff.removed.length}` : "바뀐 것 없음"} />
      </div>
    </Head>
    {tabs}
    {pubBanner}
    <div className="nx-glass">
      <div className="nx-ttl">
        <div className="nx-k"><b>문제 관리</b>{latest ? `v${latest.version} 기준` : ""}</div>
        <div className="nx-tools">
          <span className="qz-seg" role="tablist" aria-label="보기 방식">
            <button className={mode === "edit" ? "on" : ""} onClick={() => setMode("edit")}>편집형</button>
            <button className={mode === "list" ? "on" : ""} onClick={() => setMode("list")}>목록형</button>
          </span>
          <button className="qz-btn2" onClick={() => setHistOpen(true)}>변경 이력</button>
          <button className="qz-btn2" onClick={discard} disabled={!diff.count && !ed.draft}>변경 취소</button>
          <button className="qz-btn2" onClick={saveDraft} disabled={!dirty || saving}>{saving ? "저장 중…" : "임시저장"}</button>
          <button className="qz-primary" onClick={() => setApplyOpen(true)} disabled={!canApply}
            title={!diff.count ? "바뀐 내용이 없습니다" : val.errors.length ? "고쳐야 할 곳이 있습니다" : !val.totalOk ? "총점을 10점으로 맞춰 주세요" : "입사자 화면에 적용"}>적용하기</button>
        </div>
      </div>
      <div className="qz-status">
        {dirty ? <span className="qz-chg">● 저장하지 않은 변경</span> : ed.draft ? <span>임시저장 <b>{fmtDT(ed.draft.saved_at)}</b>{ed.draft.saved_by ? ` · ${who(ed.draft.saved_by)}` : ""}</span> : <span>입사자 화면과 같은 문제입니다.</span>}
        {diff.count > 0 && <span>· 적용하기 전까지 입사자 화면은 바뀌지 않습니다.</span>}
      </div>
      {draftOld && <div className="qz-msg warn">이 임시저장은 v{ed.draft.base_version} 기준으로 작성되었는데, 그 뒤 v{latest.version}이 적용되었습니다. 차이를 확인한 뒤 적용해 주세요.</div>}
      {val.errors.length > 0 && <div className="qz-msg bad"><b>적용 전에 고쳐야 할 곳 {val.errors.length}건</b><ul>
        {val.errors.slice(0, 8).map((e, k) => <li key={k}>{e.i >= 0 ? <button onClick={() => { setSelId(qs[e.i].id); setMode("edit"); }}>{e.msg}</button> : e.msg}</li>)}
        {val.errors.length > 8 && <li>그 밖에 {val.errors.length - 8}건</li>}</ul></div>}
      {!val.totalOk && qs.length > 0 && <div className="qz-msg warn"><div className="row"><span><b>총점이 {fmtPt(val.total)}점입니다.</b> 문항 수와 관계없이 총점은 10점이어야 합니다.</span>
        <button className="qz-btn2" onClick={() => { setQs(autoPoints); toast("배점을 10점에 맞춰 고르게 나눴습니다.", "info"); }}>배점 자동 맞추기 (10점)</button></div></div>}
      {val.warns.length > 0 && <div className="qz-msg warn">{val.warns.map((w, k) => <div key={k}>· {w.msg}</div>)}</div>}

      <div className={"qz-man" + (mode === "list" ? " list" : "")}>
        {mode === "edit" && (<div className="qz-pane">
          <div className="qz-ql" role="listbox" aria-label="문제 목록">
            {qs.map((q, i) => {
              const st = stateOf(q);
              return (<div key={q.id} role="option" aria-selected={q === sel} tabIndex={0}
                className={"qz-qi" + (q === sel ? " on" : "") + (st === "err" ? " err" : "") + (drag?.over === q.id ? (drag.pos === "b" ? " drop-b" : " drop-a") : "")}
                draggable onDragStart={e => { setDrag({ id: q.id }); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", q.id); }}
                onDragOver={e => { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); const pos = e.clientY < r.top + r.height / 2 ? "b" : "a"; if (drag && (drag.over !== q.id || drag.pos !== pos)) setDrag(d => ({ ...d, over: q.id, pos })); }}
                onDrop={e => { e.preventDefault(); dropAt(q.id, drag?.pos || "b"); }} onDragEnd={() => setDrag(null)}
                onClick={() => setSelId(q.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelId(q.id); } }}>
                <span className="hd" title="끌어서 순서 바꾸기">⠿</span><span className="no">{i + 1}</span>
                <span className="tx">{q.text || <i style={{ color: "#a9b0bc" }}>(내용 없음)</i>}</span>
                <span className={"qz-dot " + st} />
                <span className="pt">{fmtPt(q.points)}점</span>
              </div>);
            })}
          </div>
          <button className="qz-add" onClick={addQ}>＋ 문제 추가</button>
          <div className="qz-legend"><span><i className="qz-dot mod" />수정</span><span><i className="qz-dot add" />추가</span><span><i className="qz-dot err" />고칠 곳</span><span>⠿ 끌어서 순서</span></div>
        </div>)}

        {mode === "edit" ? (sel ? (<QEditor key={sel.id} q={sel} idx={selIdx} count={qs.length} state={stateOf(sel)} errors={val.errors.filter(e => e.i === selIdx)}
          onChange={p => upd(sel.id, p)} onMove={d => moveQ(sel, d)} onDup={() => dupQ(sel)} onDel={() => delQ(sel)} />)
          : <div className="qz-pane"><div className="qz-empty">문제가 없습니다. 왼쪽 '문제 추가'를 눌러 주세요.</div></div>)
          : (<div className="qz-cards">
            {qs.map((q, i) => { const st = stateOf(q); return (<div key={q.id} className={"qz-card " + st}>
              <div className="qz-card-h"><span className="n">Q{i + 1}</span><span className="t">{q.text || <i style={{ color: "#a9b0bc" }}>(내용 없음)</i>}</span>
                <span className="m">{st === "add" && <span className="qz-k add">추가</span>}{st === "mod" && <span className="qz-k mod">수정</span>}{st === "err" && <span className="qz-k del">고칠 곳</span>}
                  <span className="nx-badge blue">{fmtPt(q.points)}점</span><button className="qz-icon" onClick={() => { setSelId(q.id); setMode("edit"); }}>편집</button></span></div>
              <div className="qz-copts">{q.options.map((o, oi) => (<div key={oi} className={"qz-copt" + (oi === q.answer ? " g" : "")}><b>{L(oi)}</b>{o || <i style={{ color: "#c0c6cf" }}>(빈 선택지)</i>}{oi === q.answer && "  ✓ 정답"}</div>))}</div>
              {q.explain && <div className="qz-cexp">해설: {q.explain}</div>}
            </div>); })}
            <button className="qz-add" onClick={addQ}>＋ 문제 추가</button>
          </div>)}

        <div className="qz-prev-col"><QzPreview qs={qs} index={prevStart ? null : Math.max(0, selIdx)} start={prevStart} setStart={setPrevStart} /></div>
      </div>
    </div>

    {ask && <Confirm title={ask.title} onClose={() => setAsk(null)} buttons={[{ label: "닫기", onClick: () => setAsk(null) },
      { label: ask.ok, kind: ask.danger ? "danger" : "primary", onClick: () => { const r = ask.run; setAsk(null); r(); } }]}>{ask.body}</Confirm>}
    {applyOpen && <QzApply latest={latest} qs={qs} diff={diff} pub={pub} onClose={() => setApplyOpen(false)} onDone={afterPublish} />}
    {histOpen && <QzHistory versions={versions} live={live} attempts={attempts} pub={pub} onRestore={restore} onClose={() => setHistOpen(false)} />}
  </>);
}

function QEditor({ q, idx, count, state, errors, onChange, onMove, onDup, onDel }) {
  const opts = q.options || [];
  const trimmed = opts.map(o => String(o || "").trim().toLowerCase());
  const dupAt = i => trimmed[i] && trimmed.indexOf(trimmed[i]) !== i;
  const setOpt = (i, v) => onChange({ options: opts.map((o, k) => (k === i ? v : o)) });
  const delOpt = i => onChange({ options: opts.filter((_, k) => k !== i), answer: q.answer === i ? null : q.answer > i ? q.answer - 1 : q.answer });
  return (<div className="qz-pane">
    <div className="qz-ed-h">
      <span className="t">문제 {idx + 1}{state === "add" && <span className="qz-k add" style={{ marginLeft: 8 }}>추가</span>}{state === "mod" && <span className="qz-k mod" style={{ marginLeft: 8 }}>수정</span>}</span>
      <button className="qz-icon" onClick={() => onMove(-1)} disabled={idx === 0} title="위로">↑</button>
      <button className="qz-icon" onClick={() => onMove(1)} disabled={idx === count - 1} title="아래로">↓</button>
      <button className="qz-icon" onClick={onDup}>복제</button>
      <button className="qz-icon del" onClick={onDel}>삭제</button>
    </div>
    <div className="qz-lab">문제 내용</div>
    <textarea className={"qz-ta" + (!String(q.text || "").trim() ? " bad" : "")} rows={3} maxLength={300} value={q.text} placeholder="예: [증명서] 재직증명서를 발급하는 방법은?"
      onChange={e => onChange({ text: e.target.value })} />
    <div className="qz-lab">선택지 <small>· 동그라미를 눌러 정답을 고릅니다</small></div>
    {opts.map((o, i) => (<div key={i} className={"qz-orow" + (q.answer === i ? " ans" : "")}>
      <button className={"qz-rad" + (q.answer === i ? " on" : "")} onClick={() => onChange({ answer: i })} aria-label={`${L(i)}를 정답으로`} title="정답으로 정하기" />
      <span className="qz-olt">{L(i)}</span>
      <input className={"qz-oin" + (!String(o || "").trim() || dupAt(i) ? " bad" : "")} value={o} maxLength={200} placeholder={`선택지 ${L(i)}`} onChange={e => setOpt(i, e.target.value)} />
      <span className="qz-ans">{q.answer === i ? "정답" : dupAt(i) ? <span style={{ color: "#d93a3a" }}>중복</span> : ""}</span>
      <button className="qz-ox" onClick={() => delOpt(i)} disabled={opts.length <= 2} title="선택지 삭제" aria-label={`${L(i)} 선택지 삭제`}>✕</button>
    </div>))}
    {opts.length < 8 && <button className="qz-add" style={{ marginTop: 8 }} onClick={() => onChange({ options: [...opts, ""] })}>＋ 선택지 추가</button>}
    <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr)", gap: 16, alignItems: "start", marginTop: 4 }}>
      <div><div className="qz-lab" style={{ marginTop: 14 }}>배점</div>
        <div className="qz-pts"><input className="qz-oin" type="number" min="0.1" max="10" step="0.1" value={q.points}
          onChange={e => onChange({ points: e.target.value === "" ? "" : Number(e.target.value) })} /><span>점</span></div></div>
      <div><div className="qz-lab" style={{ marginTop: 14 }}>해설 <small>· 답을 고른 뒤 입사자에게 보입니다 (선택)</small></div>
        <textarea className="qz-ta" rows={2} maxLength={500} value={q.explain || ""} onChange={e => onChange({ explain: e.target.value })} /></div>
    </div>
    {errors.length > 0 && <div className="qz-msg bad qz-ierr">{errors.map((e, k) => <div key={k}>· {e.msg.replace(/^\d+번 문제: /, "")}</div>)}</div>}
  </div>);
}

// 입사자 화면 미리보기 — 실제 퀴즈 페이지(quiz.html?preview=1)를 휴대폰 크기로 띄우고 고치는 중인 문제를 보낸다
function QzPreview({ qs, index, start, setStart }) {
  const frame = useRef(null), box = useRef(null);
  const [ready, setReady] = useState(false);
  const [w, setW] = useState(300);
  const H = 600;
  useEffect(() => {
    const h = e => { if (e.origin === window.location.origin && e.data?.type === "quiz-preview-ready" && e.source === frame.current?.contentWindow) setReady(true); };
    window.addEventListener("message", h); return () => window.removeEventListener("message", h);
  }, []);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([en]) => setW(Math.max(220, Math.min(340, Math.floor(en.contentRect.width)))));
    ro.observe(box.current); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      const send = qs.map(q => ({ ...q, points: Number(q.points) || 0, answer: Number.isInteger(q.answer) ? q.answer : -1 }));
      frame.current?.contentWindow?.postMessage({ type: "quiz-preview", questions: send, index: start ? null : index }, window.location.origin);
    }, 250);
    return () => clearTimeout(t);
  }, [ready, qs, index, start]);
  const inner = w - 18, s = inner / 375;
  return (<div className="qz-prev" ref={box}>
    <div className="qz-prev-h"><b>입사자 화면 미리보기</b>
      <span className="qz-seg"><button className={start ? "on" : ""} onClick={() => setStart(true)}>시작 화면</button><button className={!start ? "on" : ""} onClick={() => setStart(false)}>고르는 문제</button></span></div>
    <div className="qz-phone" style={{ width: w, height: H * s + 18 }}>
      <iframe ref={frame} title="입사자 화면 미리보기" src={`${process.env.PUBLIC_URL || ""}/quiz.html?preview=1`}
        style={{ width: 375, height: H, transform: `scale(${s})`, transformOrigin: "0 0" }} />
    </div>
    <div className="qz-prev-n">실제 입사자 화면과 같습니다. 직접 풀어 볼 수 있고, 결과는 보내지 않습니다.</div>
  </div>);
}

// ── 적용하기: 확인 → 서버 함수(저장 + GitHub) → 배포 확인 ──
function DiffList({ diff }) {
  const fmtOpts = os => os.map((o, i) => `${L(i)}. ${o}`).join(" / ");
  const fieldLine = (c, f) => {
    const b = c.before, a = c.after;
    const show = {
      text: [b.text, a.text], options: [fmtOpts(b.options), fmtOpts(a.options)],
      answer: [`${L(b.answer)}. ${b.options[b.answer] ?? ""}`, `${L(a.answer)}. ${a.options[a.answer] ?? ""}`],
      points: [`${fmtPt(b.points)}점`, `${fmtPt(a.points)}점`], explain: [b.explain || "(없음)", a.explain || "(없음)"],
    }[f];
    return (<div key={f} className="qz-ch"><span className="f">{FIELD_NAMES[f]}</span> <del>{show[0]}</del> → <ins>{show[1]}</ins></div>);
  };
  if (!diff.count) return <div className="qz-note">바뀐 내용이 없습니다.</div>;
  return (<div className="qz-diff">
    <div className="qz-sum">
      <span className="qz-k add">추가 {diff.added.length}</span><span className="qz-k mod">수정 {diff.changed.length}</span>
      <span className="qz-k del">삭제 {diff.removed.length}</span>{diff.moved && <span className="qz-k mv">순서 변경</span>}
      <span className="qz-k" style={{ background: "#eef0f3", color: "#5f6878" }}>그대로 {diff.same}</span>
    </div>
    {diff.added.map(x => (<div key={x.q.id} className="qz-dli"><span className="qz-k add">추가</span><div className="body">
      <div className="ttl">Q{x.i + 1}. {x.q.text}</div><div className="qz-ch">선택지 {x.q.options.length}개 · 정답 {L(x.q.answer)} · {fmtPt(x.q.points)}점</div></div></div>))}
    {diff.changed.map(c => (<div key={c.after.id} className="qz-dli"><span className="qz-k mod">수정</span><div className="body">
      <div className="ttl">Q{c.i + 1}{c.oi !== c.i ? ` (이전 Q${c.oi + 1})` : ""}. {c.after.text}</div>{c.fields.map(f => fieldLine(c, f))}</div></div>))}
    {diff.removed.map(x => (<div key={x.q.id} className="qz-dli"><span className="qz-k del">삭제</span><div className="body">
      <div className="ttl">이전 Q{x.i + 1}. {x.q.text}</div></div></div>))}
    {diff.moved && <div className="qz-dli"><span className="qz-k mv">순서</span><div className="body">문제 순서가 바뀌었습니다.</div></div>}
  </div>);
}
function QzApply({ latest, qs, diff, pub, onClose, onDone }) {
  const [note, setNote] = useState("");
  const [phase, setPhase] = useState("confirm");   // confirm | running | done | error
  const [error, setError] = useState(null);
  const [ver, setVer] = useState(null);
  // 적용 뒤 자료를 다시 받아도 '어디서 어디로'가 바뀌지 않도록 창을 연 때의 기준을 붙잡아 둔다
  const [from] = useState(() => ({ version: latest?.version ?? null, count: (latest?.questions || []).length }));
  const sent = useRef(null);   // 실제로 보낸 문제 (적용 뒤 편집 화면이 새 버전으로 바뀌어도 이 창은 보낸 것을 보여 준다)
  const next = (from.version || 0) + 1;
  async function go() {
    setPhase("running"); setError(null);
    const clean = qs.map(q => ({ id: q.id, text: String(q.text).trim(), options: q.options.map(o => String(o).trim()), answer: q.answer, points: round1(q.points), explain: String(q.explain || "").trim() }));
    sent.current = clean;
    try { const r = await api.publish(clean, note.trim(), from.version); setVer(r.version); setPhase("done"); onDone(r.version); }
    catch (e) { setError(e); setPhase("error"); }
  }
  // 반영 확인은 한 번 되면 붙잡아 둔다 — 편집 화면의 안내(pub)는 20초 뒤 사라지는데, 그때 이 창이 다시 '배포 중'으로 돌아가지 않게 (2026-12-18)
  const [seenLive, setSeenLive] = useState(false);
  useEffect(() => { if (pub && ver && pub.version === ver && pub.phase === "live") setSeenLive(true); }, [pub, ver]);
  const live = seenLive || !!(pub && ver && pub.version === ver && pub.phase === "live");
  const stepIcon = st => <span className={"qz-si " + st}>{st === "ok" ? "✓" : st === "run" ? <span className="qz-spin" style={{ width: 12, height: 12 }} /> : st === "ng" ? "!" : ""}</span>;
  const failAt = error?.step === "github" ? 2 : 1;
  const steps = [
    ["새 버전으로 저장", phase === "running" ? "run" : phase === "done" ? "ok" : phase === "error" ? (failAt === 1 ? "ng" : "ok") : ""],
    ["GitHub 저장소에 반영", phase === "running" ? "run" : phase === "done" ? "ok" : phase === "error" && failAt === 2 ? "ng" : ""],
    ["입사자 사이트 배포 (보통 3~5분)", phase === "done" ? (live ? "ok" : "run") : ""],
    [`입사자 화면에서 v${ver || next} 확인`, live ? "ok" : ""],
  ];
  const errText = !error ? "" : error.step === "config" ? "서버 함수(quiz-publish)나 GitHub 토큰이 아직 설정되지 않았습니다. 설정 안내를 확인해 주세요."
    : error.step === "auth" ? "로그인이 끝났습니다. 인사팀 업무 포털에서 다시 연 뒤 적용해 주세요."
    : error.step === "github" ? `GitHub 반영에 실패해 입사자 화면은 그대로입니다 (v${from.version} 유지).`
    : "적용하지 못했습니다. 입사자 화면은 그대로입니다.";
  return (<Modal size="md" onClose={phase === "running" ? undefined : onClose} label="입사자 화면에 적용">
    <div className="qz-mh"><div className="qz-dtop"><p className="qz-mt">{phase === "confirm" ? "변경 내용을 입사자 화면에 적용할까요?" : phase === "done" ? `v${ver} 적용` : phase === "error" ? "적용하지 못했습니다" : "적용하는 중…"}</p>
      {phase !== "running" && <button className="qz-x" onClick={onClose} aria-label="닫기">✕</button>}</div>
      <div className="qz-dmeta">v{from.version} → <b style={{ color: "var(--blue-d)" }}>v{ver || next}</b> · {from.count}문제 → {sent.current?.length ?? qs.length}문제 · 총점 {fmtPt((sent.current || qs).reduce((s, q) => s + Number(q.points || 0), 0))}점</div></div>
    <div className="qz-mb">
      {phase === "confirm" ? (<>
        <DiffList diff={diff} />
        <label className="qz-field">변경 메모 <span style={{ fontWeight: 600, color: "var(--sub)" }}>(변경 이력에 남습니다 · 이름 같은 개인정보는 적지 마세요)</span>
          <input className="qz-in" value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="예: 경력증명서 안내 추가, 보안 문제 1개 추가" /></label>
        <div className="qz-msg info" style={{ marginTop: 14, marginBottom: 0 }}>· 적용하면 GitHub 저장소의 문제 파일이 바뀌고, 3~5분 뒤 입사자 화면에 반영됩니다.<br />· 이미 응시한 사람의 문제·답·점수는 그대로 보존됩니다. 바뀐 문제는 반영 이후 응시자부터 나갑니다.</div>
      </>) : (<>
        <div className="qz-steps">{steps.map(([t, st]) => <div key={t} className={"qz-step" + (st ? "" : " wait")}>{stepIcon(st)}{t}</div>)}</div>
        {phase === "error" && <div className="qz-msg bad" style={{ marginTop: 16 }}><b>{errText}</b><br />{error.message}<br />고친 내용은 편집 화면에 그대로 남아 있습니다.</div>}
        {phase === "done" && !live && <div className="qz-msg info" style={{ marginTop: 16 }}>GitHub 에 반영되었습니다. 이 창을 닫아도 배포 확인은 계속되고, 반영되면 알려 드립니다.</div>}
        {live && <div className="qz-msg ok" style={{ marginTop: 16 }}>입사자 화면에 v{ver} 문제가 반영되었습니다.</div>}
      </>)}
    </div>
    <div className="qz-mf"><div className="r">
      {phase === "confirm" && <><button className="qz-btn2" onClick={onClose}>취소</button><button className="qz-primary" onClick={go}>적용하기</button></>}
      {phase === "error" && <><button className="qz-btn2" onClick={onClose}>닫기</button><button className="qz-primary" onClick={go}>다시 시도</button></>}
      {phase === "done" && <button className="qz-primary" onClick={onClose}>닫기</button>}
    </div></div>
  </Modal>);
}

// ── 변경 이력: 버전 목록 · 전후 비교 · 복구 ──
function QzHistory({ versions, live, attempts, pub, onRestore, onClose }) {
  const list = versions.filter(v => v.status !== "pending").slice().sort((a, b) => b.version - a.version);
  const [selV, setSelV] = useState(list[0]?.version ?? null);
  const [cmpV, setCmpV] = useState(null);
  const cur = list.find(v => v.version === selV);
  const others = list.filter(v => v.version !== selV);
  const against = cmpV != null ? list.find(v => v.version === cmpV) : list.filter(v => v.version < selV).sort((a, b) => b.version - a.version)[0];
  const diff = useMemo(() => (cur && against ? diffQs(against.questions, cur.questions) : null), [cur, against]);
  const cnt = v => attempts.filter(a => a.v === v).length;
  const stateBadge = v => (v.version === live ? <span className="nx-badge ok">입사자 화면 사용 중</span>
    : live != null && v.version > live ? <span className="nx-badge run">배포 중</span> : <span className="nx-badge none">이전 버전</span>);
  useEffect(() => { const h = e => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  return (<Modal size="lg" onClose={onClose} label="변경 이력">
    <div className="qz-mh"><div className="qz-dtop"><div><p className="qz-mt">변경 이력</p>
      <div className="qz-dmeta">지금 입사자에게 나가는 문제: <b style={{ color: "var(--blue-d)" }}>v{live ?? "-"}</b> · 버전을 누르면 바로 앞 버전과 비교합니다.</div></div>
      <button className="qz-x" onClick={onClose} aria-label="닫기">✕</button></div></div>
    <div className="qz-mb">
      <div className="qz-tblw"><table className="qz-tbl">
        <thead><tr><th>버전</th><th>상태</th><th>적용 일시</th><th>적용한 사람</th><th className="l">변경 메모</th><th>문제 · 총점</th><th>응시</th><th>작업</th></tr></thead>
        <tbody>{list.map(v => (<tr key={v.version} className={"click" + (v.version === selV ? " on" : "")} onClick={() => { setSelV(v.version); setCmpV(null); }}>
          <td><b style={{ color: v.version === live ? "var(--blue-d)" : "var(--ink)" }}>v{v.version}</b></td>
          <td>{stateBadge(v)}</td>
          <td>{fmtDT(v.created_at)}</td>
          <td>{v.created_by && v.created_by.includes("@") ? who(v.created_by) : v.created_by || "-"}</td>
          <td className="l">{v.note || <span className="muted">-</span>}</td>
          <td>{v.questions.length}문제 · {fmtPt(v.total)}점</td>
          <td>{cnt(v.version)}건</td>
          <td><button className="qz-icon" onClick={e => { e.stopPropagation(); onRestore(v); }} disabled={v.version === live}>이 버전으로 복구</button></td>
        </tr>))}</tbody>
      </table></div>
      {cur && (<div style={{ marginTop: 18 }}>
        <div className="qz-dbar" style={{ marginTop: 0, marginBottom: 10 }}>
          <span className="info" style={{ fontSize: 14, color: "var(--ink)", fontWeight: 800 }}>v{cur.version} 변경 내용{against ? ` (v${against.version} 대비)` : ""}</span>
          {others.length > 0 && <span className="nx-selw"><select className="nx-sel" value={against?.version ?? ""} onChange={e => setCmpV(Number(e.target.value))} aria-label="비교할 버전">
            {others.map(o => <option key={o.version} value={o.version}>v{o.version}와 비교</option>)}</select></span>}
        </div>
        {!against ? <div className="qz-note">처음 등록한 버전입니다 ({cur.questions.length}문제).</div> : <DiffList diff={diff} />}
      </div>)}
    </div>
  </Modal>);
}

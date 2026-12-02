// 자리배치도 (2026-12-02)
// 실제 배치도(본사 17·12·11·10층, KR타워 10·7층)를 위에서 내려다본 평면도로 보여 주고, 좌석 상태·배정·배치 편집을 한다.
// · 벽·방·팀 이름·기본 좌석 위치: seatmapData.js (원본 배치도 그림에서 읽은 값)
// · 바뀐 좌석(배정·상태·위치·번호)은 저장소 kv `seatmap_v1` 에 { floors: { 층id: { seats:[…] } } } 로 저장 — 저장된 층은 기본값 대신 그 값을 쓴다
// · 좌석에 배정한 사람은 입사자 명단(employees)의 id 로 잇는다. 입사일이 아직 안 됐으면 '입사 예정', 지났으면 '사용 중' 으로 보인다
// · 층별 본부 소개(본부명·소속 부서·주요 업무·좌석 연결)는 저장소 kv `seatmap_orgs_v1` 에 { floors: { 층id: [본부] } } 로 따로 저장한다 — 좌석 자료(seatmap_v1)는 건드리지 않는다
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { SEAT_BUILDINGS } from "./seatmapData";

const KEY = "seatmap_v1";
const ORG_KEY = "seatmap_orgs_v1";
const ST = {
  occupied:  { l: "사용 중",   c: "#2b8cff" },
  vacant:    { l: "공석",      c: "#22b07d" },
  reserved:  { l: "입사 예정", c: "#f5a623" },
  mobile:    { l: "Mobile",    c: "#8b6cf0" },
  outsource: { l: "외주",      c: "#14b8c4" },
  blocked:   { l: "사용 불가", c: "#a9b0bc" },
};
const ST_ORDER = ["occupied", "vacant", "reserved", "mobile", "outsource", "blocked"];
const BASE_ST = ["occupied", "vacant", "mobile", "outsource", "blocked"];   // 사람을 지정하지 않은 좌석이 가질 수 있는 상태
const SIDES = ["t", "r", "b", "l"];
const SIDE_LABEL = { t: "위", r: "오른쪽", b: "아래", l: "왼쪽" };

const pad2 = n => String(n).padStart(2, "0");
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const dday = s => { const a = new Date(String(s) + "T00:00:00"), b = new Date(); b.setHours(0, 0, 0, 0); return Math.round((a - b) / 864e5); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const snap = v => Math.round(v / 5) * 5;

const defaultSeats = () => { const m = {}; SEAT_BUILDINGS.forEach(b => b.floors.forEach(f => { m[f.id] = f.seats.map(s => ({ ...s })); })); return m; };
function mergeSaved(saved) {
  const m = defaultSeats();
  if (saved && saved.floors) Object.keys(m).forEach(fid => { const v = saved.floors[fid]; if (v && Array.isArray(v.seats)) m[fid] = v.seats.map(s => ({ ...s })); });
  return m;
}

// ── 층별 본부 소개 ──
// 구조: { 층id: [ { id, name(본부명), desc(주요 업무 1~2문장), seats:[좌석id], depts:[ { n(부서명), seats:[좌석id] } ] } ] }
// · 대표이사실·교육장 같은 방은 여기에 넣지 않는다 — 배치도에 다른 회의실과 똑같이 방으로만 그려진다
// · 좌석과는 좌석 id 로 잇기 때문에 좌석을 옮기거나 번호를 바꿔도 연결이 유지된다 (지워진 좌석은 셀 때 빼고 센다)
// · 기본값: 본부명은 층별 소개 자료, 소속 부서·좌석 연결은 배치도 이름표를 보고 임시로 이은 것. 주요 업무(desc)는 비워 둔다
const BNAME = { hq: "세방빌딩 (본사)", kr: "KR타워" };
const bname = b => BNAME[b.id] || b.name;
const PALETTE = ["#ff7a1a", "#7a5cf0", "#0ea5a8", "#e84c8b", "#3b6fd9", "#8a6d3b", "#5a9e2f"];   // 본부 구분 색 (좌석 상태 색과 겹치지 않게)
const colorOf = i => PALETTE[i % PALETTE.length];
const ALL_FLOORS = SEAT_BUILDINGS.flatMap(b => b.floors.map(f => ({ b, f })));
let uidSeq = 0;
const uid = () => "o" + Date.now().toString(36) + "_" + (uidSeq++).toString(36);
function defaultOrgs() {
  const by = (fid, letters) => (letters ? ALL_FLOORS.find(x => x.f.id === fid).f.seats.filter(s => letters.includes(s.no[0])).map(s => s.id) : []);
  const D = (fid, n, letters) => ({ n, seats: by(fid, letters) });
  const O = (fid, k, name, letters, depts) => ({ id: `${fid}-o${k}`, name, desc: "", seats: by(fid, letters), depts: depts || [] });
  return {
    hq17: [O("hq17", 1, "경영기획실", "E"), O("hq17", 2, "컨설팅사업부", "AB", [D("hq17", "솔루션컨설팅그룹", "A")]), O("hq17", 3, "전략기획실", "C")],
    hq12: [O("hq12", 1, "기술연구소", "ABCDE", [D("hq12", "AI 솔루션팀", "A"), D("hq12", "META팀", "B"), D("hq12", "AUD팀", "C"), D("hq12", "플랫폼팀"), D("hq12", "MATRIX팀"), D("hq12", "품질기술팀"), D("hq12", "아키텍처팀")])],
    hq11: [O("hq11", 1, "DX컨설팅본부", "ABC", [D("hq11", "TC팀", "A")])],
    hq10: [O("hq10", 1, "AX 사업부문", "BCDEFGHJ", [D("hq10", "공공사업부"), D("hq10", "금융사업부"), D("hq10", "CPS팀"), D("hq10", "엔터영업팀"), D("hq10", "삼성영업팀"), D("hq10", "엔터사업부")]), O("hq10", 2, "마케팅팀", "A")],
    kr10: [O("kr10", 1, "전략사업본부", "ABCDEF", [D("kr10", "Operation팀"), D("kr10", "기술연구전략팀"), D("kr10", "일본사업팀")])],
    kr07: [O("kr07", 1, "전략사업본부", "ABC")],
  };
}
const strs = a => (Array.isArray(a) ? a.filter(x => typeof x === "string") : []);
function mergeOrgs(saved) {
  const m = defaultOrgs();
  if (saved && saved.floors) Object.keys(m).forEach(fid => {
    const v = saved.floors[fid];
    if (Array.isArray(v)) m[fid] = v.filter(o => o && o.id).map(o => ({
      id: String(o.id), name: String(o.name || ""), desc: String(o.desc || ""), seats: strs(o.seats),
      depts: (Array.isArray(o.depts) ? o.depts : []).filter(Boolean).map(d => ({ n: String(d.n || ""), seats: strs(d.seats) })),
    }));
  });
  return m;
}

const SM_CSS = `
.sm-board{padding:18px 20px 20px}
.sm-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.sm-grp{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.sm-bsel{text-align:left;text-align-last:left;padding:0 34px 0 18px;min-width:128px;font-weight:700;color:var(--ink)}
.sm-floors{display:flex;gap:4px;padding:4px;border-radius:99px;background:linear-gradient(180deg,#fff,#f2f4f7);border:2px solid #fff;box-shadow:0 4px 10px rgba(40,60,100,.08)}
.sm-floors button{height:30px;min-width:50px;padding:0 12px;border-radius:99px;border:0;background:transparent;font-size:13px;font-weight:700;color:var(--ink2);cursor:pointer;transition:all .15s}
.sm-floors button:hover{background:#eef0f3}
.sm-floors button.on{background:#303236;color:#fff;box-shadow:0 4px 10px rgba(0,0,0,.2)}
.sm-wait{height:42px;padding:0 16px;border-radius:99px;border:2px solid #fff;background:#fff8e8;color:#9a6a00;font-size:12.5px;font-weight:700;cursor:pointer;box-shadow:0 4px 10px rgba(40,60,100,.08)}
.sm-wait b{color:#d98200;margin:0 1px 0 3px}
.sm-legend{display:flex;gap:6px;flex-wrap:wrap}
.sm-lg{display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 13px;border-radius:99px;border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);font-size:12.5px;font-weight:700;color:var(--ink2);cursor:pointer;box-shadow:0 4px 10px rgba(40,60,100,.08);transition:all .15s}
.sm-lg i{width:12px;height:12px;border-radius:4px;flex:none}
.sm-lg b{color:var(--sub)}
.sm-lg.on{background:#303236;color:#fff;border-color:#303236}.sm-lg.on b{color:#c8ccd3}
.sm-pill{height:36px;padding:0 14px;border-radius:99px;border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);font-size:12.5px;font-weight:700;color:var(--ink2);cursor:pointer;box-shadow:0 4px 10px rgba(40,60,100,.10);white-space:nowrap}
.sm-pill:hover{filter:brightness(.97)}
.sm-pill.blue{background:var(--blue);border-color:var(--blue);color:#fff}
.sm-pill.danger{color:#d93a3a}
.sm-mode{font-size:12.5px;font-weight:800;color:var(--blue-d);background:#e3efff;border-radius:99px;padding:8px 13px}
.sm-chg{font-size:12px;font-weight:700;color:#d98200;padding:0 6px}
.sm-sep{width:1px;height:22px;background:#e0e4ea;margin:0 4px}
.sm-stage{position:relative;height:max(600px,calc(100vh - 300px));border-radius:26px;overflow:hidden;background:#e9edf2;border:2px solid #fff;box-shadow:inset 0 2px 12px rgba(40,60,100,.10)}
.sm-stage.editing{box-shadow:inset 0 0 0 3px var(--blue)}
.sm-svg{width:100%;height:100%;display:block;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
.sm-svg.panning{cursor:grabbing}
.sm-msg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:var(--sub);font-size:14px;font-weight:600}
.sm-zoom{position:absolute;left:14px;bottom:14px;display:flex;align-items:center;gap:4px;padding:4px;border-radius:99px;background:rgba(255,255,255,.92);border:2px solid #fff;box-shadow:0 8px 20px rgba(40,60,100,.16)}
.sm-zoom button{width:32px;height:32px;border-radius:50%;border:0;background:#eef0f3;color:var(--ink);font-size:17px;font-weight:700;cursor:pointer;line-height:1;padding:0}
.sm-zoom button.txt{width:auto;padding:0 12px;border-radius:99px;font-size:12px}
.sm-zoom button:hover{background:#e3e7ee}
.sm-zoom span{min-width:48px;text-align:center;font-size:12px;font-weight:700;color:var(--ink2)}
.sm-hint{position:absolute;left:232px;bottom:22px;font-size:11.5px;color:#7b8494;font-weight:600;pointer-events:none}
.sm-tip{position:absolute;z-index:8;pointer-events:none;background:rgba(32,34,38,.94);color:#fff;font-size:12px;font-weight:600;padding:7px 11px;border-radius:12px;white-space:nowrap;box-shadow:0 8px 20px rgba(0,0,0,.25)}
.sm-tip small{font-weight:500;color:#c5cad3;margin-left:6px}
.sm-drawer{position:absolute;top:12px;right:12px;bottom:12px;width:324px;border-radius:24px;background:rgba(255,255,255,.97);border:2px solid #fff;box-shadow:0 20px 50px rgba(30,50,90,.24);padding:18px 18px 16px;overflow:auto;z-index:6}
.sm-drawer .x{position:absolute;right:14px;top:14px;width:32px;height:32px;border-radius:50%;border:0;background:#303236;color:#fff;font-size:13px;cursor:pointer}
.sm-no{font-size:34px;font-weight:800;letter-spacing:-.03em;line-height:1.1;margin-top:2px}
.sm-loc{font-size:12.5px;color:var(--sub);font-weight:600;margin:6px 0 14px}
.sm-badge{display:inline-block;font-size:11.5px;font-weight:700;padding:5px 11px;border-radius:99px;vertical-align:middle;margin-left:8px;letter-spacing:0}
.sm-badge.occupied{color:#1f6fe0;background:#e3efff}.sm-badge.vacant{color:#14885f;background:#dff6ec}.sm-badge.reserved{color:#c9820a;background:#fff4dc}
.sm-badge.mobile{color:#6a4bd6;background:#eee9ff}.sm-badge.outsource{color:#0e8f99;background:#dcf5f7}.sm-badge.blocked{color:#6f7785;background:#eceef2}
.sm-sec{font-size:12px;font-weight:800;color:var(--sub);letter-spacing:.04em;margin:16px 0 8px}
.sm-pcard{border-radius:18px;background:linear-gradient(180deg,#fff,#f3f5f8);border:2px solid #fff;box-shadow:0 6px 14px rgba(40,60,100,.09);padding:14px 16px}
.sm-pcard .nm{font-size:18px;font-weight:800}
.sm-pcard .sub{font-size:12.5px;color:var(--sub);font-weight:600;margin-top:2px;line-height:1.5}
.sm-kv{display:grid;gap:7px;margin-top:12px;font-size:13px;color:var(--ink2)}
.sm-kv div{display:flex;justify-content:space-between;border-bottom:1px dashed #e3e7ee;padding-bottom:6px}
.sm-kv span{color:var(--sub)}
.sm-acts{display:flex;flex-direction:column;gap:7px;margin-top:14px}
.sm-acts .sm-pill{height:40px}
.sm-psearch{display:flex;align-items:center;gap:8px;height:40px;padding:0 14px;border-radius:99px;border:2px solid #eef0f3;background:#f6f7f9;margin-bottom:8px}
.sm-psearch input{flex:1;min-width:0;border:0;outline:0;background:transparent;font-size:13px;color:var(--ink)}
.sm-plist{display:flex;flex-direction:column;gap:7px;max-height:300px;overflow:auto;padding:2px 2px 4px}
.sm-pitem{position:relative;text-align:left;border-radius:16px;border:2px solid #fff;background:linear-gradient(180deg,#fff,#f3f5f8);box-shadow:0 5px 12px rgba(40,60,100,.08);padding:10px 14px;cursor:pointer;transition:all .15s}
.sm-pitem:hover{border-color:var(--blue);box-shadow:0 9px 18px rgba(43,140,255,.18)}
.sm-pitem b{display:block;font-size:14px;font-weight:800;color:var(--ink)}
.sm-pitem span{display:block;font-size:12px;color:var(--sub);font-weight:600;margin-top:1px}
.sm-pitem em{position:absolute;right:12px;top:11px;font-style:normal;font-size:11px;font-weight:700;color:#c9820a;background:#fff4dc;border-radius:99px;padding:3px 8px}
.sm-pdiv{font-size:11px;font-weight:700;color:var(--sub);margin:6px 4px 0}
.sm-empty{font-size:12.5px;color:var(--sub);text-align:center;padding:16px 0;line-height:1.6}
.sm-fld{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;font-size:13px;font-weight:600;color:var(--ink2)}
.sm-fld input,.sm-fld select{width:124px;height:36px;border-radius:12px;border:2px solid #e3e7ee;background:#fff;padding:0 10px;font-size:13.5px;font-weight:700;color:var(--ink);outline:0;text-align:center;text-align-last:center}
.sm-fld input:focus,.sm-fld select:focus{border-color:var(--blue)}
.sm-fld .two{display:flex;gap:6px}.sm-fld .two input{width:59px}
.sm-fld .side{display:flex;gap:4px}
.sm-fld .side button{width:28px;height:36px;border-radius:10px;border:2px solid #e3e7ee;background:#fff;font-size:12px;font-weight:700;color:var(--ink2);cursor:pointer;padding:0}
.sm-fld .side button.on{border-color:var(--blue);background:#eef5ff;color:var(--blue-d)}
.sm-note{font-size:11.5px;color:var(--sub);line-height:1.6;margin-top:12px}
.sm-err{font-size:12px;color:#d93a3a;font-weight:600;margin:-3px 0 8px;text-align:right}
.sm-pill:disabled,.sm-bar .nx-plus:disabled{opacity:.5;cursor:default;filter:none}
.sm-cols{display:grid;grid-template-columns:330px minmax(0,1fr);gap:18px;align-items:stretch}
.sm-orgs{display:flex;flex-direction:column;height:max(600px,calc(100vh - 300px));min-height:0;min-width:0;transition:opacity .15s}
.sm-orgs.locked{opacity:.55;pointer-events:none}
.sm-orgs-h{display:flex;align-items:flex-end;justify-content:space-between;gap:8px;margin:2px 4px 10px}
.sm-orgs-h b{display:block;font-size:17px;font-weight:800}
.sm-orgs-h span{font-size:12px;color:var(--sub);font-weight:600}
.sm-orgs-h .sm-pill{height:34px;padding:0 13px}
.sm-orgs-list{flex:1;min-height:0;overflow:auto;padding:2px 4px 4px 2px;display:flex;flex-direction:column;gap:10px}
.sm-oc{position:relative;border-radius:20px;padding:12px 14px 13px 18px;background:linear-gradient(180deg,#fff,#f5f7fa);border:2px solid #fff;box-shadow:0 7px 16px rgba(40,60,100,.09);cursor:pointer;transition:all .16s;outline:0}
.sm-oc::before{content:"";position:absolute;left:0;top:14px;bottom:14px;width:5px;border-radius:0 5px 5px 0;background:var(--oc)}
.sm-oc:hover,.sm-oc:focus-visible{box-shadow:0 11px 22px rgba(40,60,100,.14)}
.sm-oc.on{border-color:var(--oc);box-shadow:0 0 0 3px color-mix(in srgb,var(--oc) 22%,transparent),0 10px 22px rgba(40,60,100,.14)}
.sm-oc-h{display:flex;align-items:center;gap:8px}
.sm-oc-h b{font-size:16px;font-weight:800;flex:1;min-width:0;letter-spacing:-.02em;word-break:keep-all}
.sm-oc-h .cnt{font-size:11.5px;font-weight:700;color:var(--ink2);background:#eef0f3;border-radius:99px;padding:4px 9px;white-space:nowrap}
.sm-oc.on .sm-oc-h .cnt{background:var(--oc);color:#fff}
.sm-oc-h .ed{border:0;background:transparent;color:var(--sub);font-size:12px;font-weight:700;cursor:pointer;padding:4px 2px;text-decoration:underline;text-underline-offset:3px;white-space:nowrap}
.sm-oc-row{display:grid;grid-template-columns:30px minmax(0,1fr);column-gap:8px;align-items:start;margin-top:8px}
.sm-oc-row .k{font-size:11px;font-weight:800;color:var(--sub);padding-top:6px}
.sm-depts{display:flex;flex-wrap:wrap;gap:5px}
.sm-dept{border:0;border-radius:99px;font-size:11.5px;font-weight:700;padding:5px 10px;background:#eef0f3;color:var(--ink2);cursor:default}
.sm-dept.link{cursor:pointer;background:color-mix(in srgb,var(--oc) 13%,#fff);color:var(--ink)}
.sm-dept.link:hover{background:color-mix(in srgb,var(--oc) 24%,#fff)}
.sm-dept.on,.sm-dept.link.on:hover{background:var(--oc);color:#fff}
.sm-dept small{font-weight:600;opacity:.75;margin-left:3px;font-size:inherit}
.sm-ph{border:1.5px dashed #cfd5df;border-radius:12px;padding:5px 10px;font-size:12px;color:#a2a9b5;font-weight:600;line-height:1.5;background:#fafbfc}
.sm-ph.center{text-align:center;padding:18px 10px;display:flex;flex-direction:column;align-items:center;gap:10px}
.sm-desc{font-size:13px;color:var(--ink2);line-height:1.55;font-weight:500;padding-top:3px;word-break:keep-all;overflow-wrap:anywhere}
.sm-none{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;border:1.5px dashed #cfd5df;border-radius:16px;padding:9px 13px;font-size:12px;font-weight:700;color:var(--ink2);cursor:pointer;background:rgba(255,255,255,.6);flex:none}
.sm-none.on{border-style:solid;border-color:#303236;background:#fff}
.sm-orgs-note{font-size:11px;color:var(--sub);line-height:1.55;margin:8px 6px 0}
.sm-own{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--ink2);background:#eef0f3;border-radius:99px;padding:5px 11px;margin:-6px 0 12px}
.sm-own i{width:9px;height:9px;border-radius:50%;flex:none}
.sm-stage.picking{box-shadow:inset 0 0 0 3px var(--pc,#2b8cff)}
.sm-banner{position:absolute;left:50%;top:12px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;max-width:calc(100% - 24px);padding:7px 8px 7px 16px;border-radius:99px;background:rgba(255,255,255,.96);border:2px solid #fff;box-shadow:0 12px 28px rgba(40,60,100,.2);font-size:12.5px;font-weight:700;color:var(--ink);white-space:nowrap;z-index:7}
.sm-banner i{width:11px;height:11px;border-radius:50%;flex:none}
.sm-banner span{overflow:hidden;text-overflow:ellipsis}
.sm-focus{position:absolute;left:14px;top:12px;display:flex;align-items:center;gap:8px;max-width:calc(100% - 28px);padding:7px 8px 7px 14px;border-radius:99px;background:rgba(48,50,54,.92);color:#fff;font-size:12.5px;font-weight:700;white-space:nowrap;z-index:5}
.sm-focus i{width:10px;height:10px;border-radius:50%;box-shadow:0 0 0 2px #fff;flex:none}
.sm-focus span{overflow:hidden;text-overflow:ellipsis}
.sm-focus button{border:0;border-radius:99px;background:rgba(255,255,255,.18);color:#fff;font-size:11.5px;font-weight:700;padding:5px 10px;cursor:pointer;flex:none}
.sm-tip em{display:block;font-style:normal;font-weight:500;color:#c5cad3;margin-top:2px}
.sm-ov{position:fixed;inset:0;z-index:400;min-height:0;background:rgba(40,50,70,.28);backdrop-filter:blur(6px);display:grid;place-items:center;padding:16px}
.sm-modal{width:520px;max-width:94vw;max-height:92vh;overflow:auto;border-radius:34px;padding:26px 28px 24px;background:linear-gradient(180deg,rgba(255,255,255,.98),rgba(246,248,251,.97));border:2px solid #fff;box-shadow:0 30px 80px rgba(30,50,90,.28)}
.sm-modal h3{margin:0 0 4px;font-size:21px;font-weight:800;letter-spacing:-.02em;color:var(--ink)}
.sm-modal .x{float:right;width:36px;height:36px;border-radius:50%;border:0;background:#303236;color:#fff;font-size:14px;cursor:pointer}
.sm-modal .sub{font-size:12.5px;color:var(--sub);margin:0 0 16px;line-height:1.6}
.sm-f{margin-bottom:14px}
.sm-f .lb{font-size:12px;font-weight:800;color:var(--sub);letter-spacing:.03em;margin-bottom:6px}
.sm-f .lb .cnt{float:right;font-size:11px;font-weight:600}
.sm-f input[type=text],.sm-f select,.sm-f textarea{width:100%;border-radius:16px;border:1.5px solid #e3e9f2;background:#fff;padding:11px 14px;font-size:14px;color:var(--ink);outline:0;font-weight:600}
.sm-f input[type=text]:focus,.sm-f select:focus,.sm-f textarea:focus{border-color:var(--blue)}
.sm-f textarea{height:84px;resize:vertical;line-height:1.6;font-weight:500;display:block}
.sm-drow{display:grid;grid-template-columns:1fr auto auto;gap:6px;align-items:center;margin-bottom:6px}
.sm-drow input[type=text]{padding:9px 12px;font-size:13px}
.sm-drow .mini{height:36px;padding:0 11px;border-radius:99px;border:0;background:#eef0f3;color:var(--ink2);font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}
.sm-drow .mini:disabled{opacity:.5;cursor:default}
.sm-drow .mini.rm{width:36px;padding:0}
.sm-linkbox{display:flex;align-items:center;justify-content:space-between;gap:10px;border-radius:16px;background:#f3f5f8;padding:10px 12px 10px 14px;font-size:13px;font-weight:700;color:var(--ink2)}
.sm-ferr{font-size:12px;color:#d93a3a;font-weight:700;margin-top:6px}
.sm-ferr.warn{color:#c9820a}
.sm-mact{display:flex;gap:8px;margin-top:18px}
.sm-mact .sm-pill{height:44px;flex:1;font-size:14px}
.sm-mact .sm-pill.danger{flex:none;padding:0 16px}
@media (max-width:1080px){.sm-cols{grid-template-columns:minmax(0,1fr)}.sm-orgs{height:auto;max-height:440px}}
.sm-floor{fill:#fcfdfe}
.sm-outer{fill:none;stroke:#8f98a6;stroke-width:6;stroke-linejoin:round}
.sm-col{fill:#6f7785}
.sm-wall{stroke:#aab1bd;stroke-width:3;stroke-linecap:round}
.sm-wall.dash{stroke-dasharray:9 8;stroke-width:2}
.sm-room{fill:#f3f5f9;stroke:#aab1bd;stroke-width:3}
.sm-room.open{fill:#f8fafc;stroke:#c9d0da;stroke-width:2;stroke-dasharray:9 7}
.sm-room-l{font-size:15px;font-weight:800;fill:#7b8494}
.sm-furn{fill:#e3e7ee;stroke:#c3c9d4;stroke-width:1.5}
.sm-mch{fill:#cfd5de}
.sm-gap{stroke:#fcfdfe;stroke-width:10}
.sm-ent-l{font-size:15px;font-weight:800;fill:#2b8cff;text-anchor:middle}
.sm-team rect{fill:#303236;opacity:.86}
.sm-team text{font-size:13px;font-weight:700;fill:#fff;text-anchor:middle}
.sm-grid{display:none}
.editing .sm-grid{display:block}
.sm-seat{cursor:pointer;transition:opacity .15s}
.sm-seat.dim{opacity:.2}
.editing .sm-seat{cursor:move}
.sm-seat .hit{fill:transparent}
.sm-seat .oring{fill:none;stroke-width:3.5;pointer-events:none}
.sm-seat .odot{stroke:#fff;stroke-width:1.6;pointer-events:none}
.sm-seat .ring{fill:rgba(43,140,255,.08);stroke:#303236;stroke-width:2.5;stroke-dasharray:7 5;pointer-events:none}
.sm-seat .desk{stroke-width:2.2}
.sm-seat .bk{fill:none;stroke-width:3.5;stroke-linecap:round}
.sm-seat .no{font-size:14px;font-weight:800;fill:#2a2d33;text-anchor:middle;dominant-baseline:middle;pointer-events:none}
.sm-seat .nm{font-size:10px;font-weight:700;fill:#4a4f58;text-anchor:middle;dominant-baseline:middle;pointer-events:none}
.sm-seat.st-occupied .desk{fill:#dcebff;stroke:#2b8cff}.sm-seat.st-occupied .ch{fill:#2b8cff}.sm-seat.st-occupied .bk{stroke:#2b8cff}
.sm-seat.st-vacant .desk{fill:#e3f6ec;stroke:#22b07d;stroke-dasharray:6 4}.sm-seat.st-vacant .ch{fill:#a8e0c7}.sm-seat.st-vacant .bk{stroke:#22b07d}.sm-seat.st-vacant .nm{fill:#14885f}
.sm-seat.st-reserved .desk{fill:#fff0d2;stroke:#f5a623}.sm-seat.st-reserved .ch{fill:#f5a623}.sm-seat.st-reserved .bk{stroke:#f5a623}
.sm-seat.st-mobile .desk{fill:#eee9ff;stroke:#8b6cf0}.sm-seat.st-mobile .ch{fill:#b9a7f7}.sm-seat.st-mobile .bk{stroke:#8b6cf0}.sm-seat.st-mobile .nm{fill:#6a4bd6}
.sm-seat.st-outsource .desk{fill:#dcf5f7;stroke:#14b8c4}.sm-seat.st-outsource .ch{fill:#14b8c4}.sm-seat.st-outsource .bk{stroke:#14b8c4}.sm-seat.st-outsource .nm{fill:#0e8f99}
.sm-seat.st-blocked .desk{fill:url(#smHatch);stroke:#a9b0bc}.sm-seat.st-blocked .ch{fill:#c5cad3}.sm-seat.st-blocked .bk{stroke:#a9b0bc}.sm-seat.st-blocked .no{fill:#8a919e}
.sm-seat:hover .desk{filter:drop-shadow(0 3px 5px rgba(40,60,100,.28))}
.sm-seat.sel .desk{stroke-width:3.4}
.hl-occupied .sm-seat:not(.st-occupied),.hl-vacant .sm-seat:not(.st-vacant),.hl-reserved .sm-seat:not(.st-reserved),.hl-mobile .sm-seat:not(.st-mobile),.hl-outsource .sm-seat:not(.st-outsource),.hl-blocked .sm-seat:not(.st-blocked){opacity:.2}
.zoom-far .sm-seat .nm{display:none}
`;

const ICON = {
  seat: (<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="9" rx="2.5"/><path d="M8 17h8M9 13v4M15 13v4M7 21h10"/></svg>),
  user: (<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c0-4.3 3.3-7 7.5-7s7.5 2.7 7.5 7"/></svg>),
  empty: (<svg viewBox="0 0 24 24" fill="none" stroke="#22b07d" strokeWidth="2.3" strokeLinecap="round"><rect x="4" y="4" width="16" height="16" rx="5" strokeDasharray="4 3.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>),
  clock: (<svg viewBox="0 0 24 24" fill="none" stroke="#f5a623" strokeWidth="2.3" strokeLinecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>),
  search: (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>),
};

// 방: 테두리 + 탁자·의자 같은 가구 + 이름
function Room({ r }) {
  const els = [];
  if (r.table) {
    const [tx, ty, tw, th] = r.table;
    els.push(<rect key="t" className="sm-furn" x={tx} y={ty} width={tw} height={th} rx="8"/>);
    if (r.ch === "tb") {
      const n = Math.max(2, Math.round(tw / 46));
      for (let i = 0; i < n; i++) {
        const px = tx + (i + 0.5) * tw / n - 10;
        els.push(<rect key={"a" + i} className="sm-mch" x={px} y={ty - 17} width="20" height="12" rx="5"/>);
        els.push(<rect key={"b" + i} className="sm-mch" x={px} y={ty + th + 5} width="20" height="12" rx="5"/>);
      }
    } else if (r.ch === "lr") {
      const n = Math.max(2, Math.round(th / 38));
      for (let i = 0; i < n; i++) {
        const py = ty + (i + 0.5) * th / n - 10;
        els.push(<rect key={"a" + i} className="sm-mch" x={tx - 17} y={py} width="12" height="20" rx="5"/>);
        els.push(<rect key={"b" + i} className="sm-mch" x={tx + tw + 5} y={py} width="12" height="20" rx="5"/>);
      }
    }
  }
  (r.f || []).forEach((q, i) => els.push(<rect key={"f" + i} className="sm-furn" x={q[0]} y={q[1]} width={q[2]} height={q[3]} rx="5"/>));
  (r.circ || []).forEach((c, i) => els.push(<circle key={"c" + i} className="sm-furn" cx={c[0]} cy={c[1]} r={c[2]}/>));
  const centered = r.lx != null;
  return (<g>
    <rect className={"sm-room" + (r.open ? " open" : "")} x={r.x} y={r.y} width={r.w} height={r.h} rx="4"/>
    {els}
    {r.n && <text className="sm-room-l" x={centered ? r.lx : r.x + 14} y={centered ? r.ly : r.y + 25} textAnchor={centered ? "middle" : "start"}>{r.n}</text>}
  </g>);
}
function TeamLabel({ l }) {
  const w = l.t.split("").reduce((a, ch) => a + (ch.charCodeAt(0) < 128 ? 8 : 13.5), 0) + 26;
  return (<g className="sm-team"><rect x={l.x - w / 2} y={l.y - 12} width={w} height="24" rx="12"/><text x={l.x} y={l.y + 4.5}>{l.t}</text></g>);
}

export default function SeatMap({ employees, loadStrict, save, toast, Head, Card }) {
  const [data, setData] = useState(null);          // { 층id: [좌석] } — null 이면 아직 불러오는 중
  const [loadErr, setLoadErr] = useState(false);
  const [bi, setBi] = useState(0);
  const [fi, setFi] = useState(0);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [fitK, setFitK] = useState(1);
  const [panning, setPanning] = useState(false);
  const [selId, setSelId] = useState(null);
  const [editing, setEditing] = useState(false);
  const [changes, setChanges] = useState(0);
  const [hl, setHl] = useState(null);              // 범례에서 고른 상태만 강조
  const [armed, setArmed] = useState(false);       // 삭제는 두 번 눌러야
  const [q, setQ] = useState("");
  const [pickOpen, setPickOpen] = useState(false);
  const [noDraft, setNoDraft] = useState("");
  const [noErr, setNoErr] = useState("");
  const [tip, setTip] = useState(null);
  const [saving, setSaving] = useState(false);
  const [orgs, setOrgs] = useState(null);          // 층별 본부 소개 { 층id: [본부] } — null 이면 아직 불러오는 중
  const [orgErr, setOrgErr] = useState(false);
  const [active, setActive] = useState(null);      // 배치도에 강조 중인 대상: { org:id, dept:번호|null } 또는 { none:true }(본부 미지정 좌석)
  const [draft, setDraft] = useState(null);        // 등록·수정 중인 본부 (창)
  const [picking, setPicking] = useState(null);    // 배치도에서 본부 좌석을 고르는 중: { dept:번호|null }
  const [orgArmed, setOrgArmed] = useState(false); // 본부 삭제는 두 번 눌러야
  const [orgMsg, setOrgMsg] = useState("");
  const [orgSaving, setOrgSaving] = useState(false);
  const snapRef = useRef(null);                    // 편집을 시작할 때의 좌석 (취소하면 되돌린다)
  const stageRef = useRef(null);
  const svgRef = useRef(null);
  const viewRef = useRef(view); viewRef.current = view;
  const dataRef = useRef(data); dataRef.current = data;

  const bld = SEAT_BUILDINGS[bi], floor = bld.floors[fi];
  const ready = !!data;
  const seats = useMemo(() => (data ? data[floor.id] : []), [data, floor]);
  const sel = selId ? seats.find(s => s.id === selId) : null;

  // ── 불러오기: 통신이 실패하면 기본값으로 덮어쓰지 않도록 화면을 잠근다 ──
  const reloadSeats = useCallback(async () => {
    setLoadErr(false);
    try { setData(mergeSaved(await loadStrict(KEY))); }
    catch (e) { setLoadErr(true); }
  }, [loadStrict]);
  useEffect(() => { reloadSeats(); }, [reloadSeats]);

  // ── 입사자 명단과 잇기 ──
  const today = todayIso();
  const empById = useMemo(() => Object.fromEntries(employees.map(e => [e.id, e])), [employees]);
  const statusOf = useCallback(s => {
    if (s.emp) { const e = empById[s.emp.id]; return e && String(e.joinDate || "") > today ? "reserved" : "occupied"; }
    return ST[s.st] && s.st !== "reserved" ? s.st : "occupied";
  }, [empById, today]);
  const counts = useMemo(() => {
    const c = { occupied: 0, vacant: 0, reserved: 0, mobile: 0, outsource: 0, blocked: 0 };
    seats.forEach(s => { c[statusOf(s)] += 1; });
    return c;
  }, [seats, statusOf]);
  const bldTotal = data ? bld.floors.reduce((a, f) => a + data[f.id].length, 0) : 0;
  // 아직 좌석이 없는 입사자: 입사 예정(오늘 이후)이 먼저, 그다음 최근 입사 순
  const pool = useMemo(() => {
    const used = new Set();
    if (data) Object.values(data).forEach(arr => arr.forEach(s => { if (s.emp) used.add(s.emp.id); }));
    return employees.filter(e => !used.has(e.id)).sort((a, b) => {
      const ja = String(a.joinDate || ""), jb = String(b.joinDate || ""), fa = ja >= today, fb = jb >= today;
      if (fa !== fb) return fa ? -1 : 1;
      return fa ? ja.localeCompare(jb) : jb.localeCompare(ja);
    });
  }, [employees, data, today]);
  const waiting = pool.filter(e => String(e.joinDate || "") >= today).length;

  // ── 층별 본부 소개: 불러오기 · 좌석과 잇기 ──
  const reloadOrgs = useCallback(async () => {
    setOrgErr(false);
    try { setOrgs(mergeOrgs(await loadStrict(ORG_KEY))); }
    catch (e) { setOrgErr(true); }
  }, [loadStrict]);
  useEffect(() => { reloadOrgs(); }, [reloadOrgs]);
  const orgList = useMemo(() => (orgs ? orgs[floor.id] || [] : []), [orgs, floor]);
  const seatIdx = useMemo(() => {   // 좌석 id → { org, i(색 순번), dept(부서명) }
    const m = new Map();
    orgList.forEach((o, i) => {
      o.seats.forEach(id => m.set(id, { org: o, i, dept: null }));
      o.depts.forEach(d => d.seats.forEach(id => { const x = m.get(id); if (x && x.org === o) x.dept = d.n; }));
    });
    return m;
  }, [orgList]);
  const hlOrg = useMemo(() => {   // 지금 강조할 좌석 묶음 { set, color, label } — 없으면 null
    if (picking && draft) { const d = picking.dept == null ? draft : draft.depts[picking.dept]; return { set: new Set(d ? d.seats : []), color: draft.color, label: "" }; }
    if (!active) return null;
    if (active.none) return { set: new Set(seats.filter(s => !seatIdx.has(s.id)).map(s => s.id)), color: "#303236", label: "본부가 정해지지 않은 좌석" };
    const i = orgList.findIndex(o => o.id === active.org); if (i < 0) return null;
    const o = orgList[i], d = active.dept == null ? null : o.depts[active.dept];
    if (active.dept != null && !d) return null;
    return { set: new Set(d ? d.seats : o.seats), color: colorOf(i), label: d ? `${o.name} · ${d.n}` : o.name };
  }, [picking, draft, active, seats, seatIdx, orgList]);
  const hlCount = hlOrg ? seats.filter(s => hlOrg.set.has(s.id)).length : 0;
  const liveCount = ids => { const set = new Set(ids); return seats.filter(s => set.has(s.id)).length; };   // 지워진 좌석은 빼고 센다
  const orgStat = ids => { const set = new Set(ids), mine = seats.filter(s => set.has(s.id)); return { n: mine.length, vacant: mine.filter(s => statusOf(s) === "vacant").length }; };
  const freeCount = orgs ? seats.filter(s => !seatIdx.has(s.id)).length : 0;

  // ── 확대·축소·이동 ──
  const fit = useCallback(() => {
    const el = stageRef.current; if (!el) return;
    const r = el.getBoundingClientRect(), [vx, vy, vw, vh0] = floor.vb, vh = vh0 + 50;   // 아래쪽 '출입구' 글자 자리
    const k = Math.min(r.width / vw, r.height / vh) * 0.98;
    setFitK(k); setView({ k, x: (r.width - vw * k) / 2 - vx * k, y: (r.height - vh * k) / 2 - vy * k });
  }, [floor]);
  useEffect(() => { if (ready) fit(); }, [fit, ready]);
  useEffect(() => { window.addEventListener("resize", fit); return () => window.removeEventListener("resize", fit); }, [fit]);
  const zoomAt = useCallback((cx, cy, f) => {
    setView(v => { const k = clamp(v.k * f, fitK * 0.5, fitK * 6); return { k, x: cx - (cx - v.x) * k / v.k, y: cy - (cy - v.y) * k / v.k }; });
  }, [fitK]);
  const zoomCenter = f => { const r = stageRef.current.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, f); };
  useEffect(() => {   // 휠 확대는 기본 스크롤을 막아야 해서 직접 건다
    const el = svgRef.current; if (!el) return undefined;
    const on = e => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.14 : 1 / 1.14); };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, [zoomAt]);
  useEffect(() => {   // 고른 좌석이 오른쪽 상세 창에 가리지 않게 화면을 살짝 민다
    if (!selId || !stageRef.current) return;
    const s = ((dataRef.current && dataRef.current[floor.id]) || []).find(z => z.id === selId); if (!s) return;
    const w = stageRef.current.getBoundingClientRect().width, v = viewRef.current, sx = s.x * v.k + v.x, limit = w - 390;
    if (sx > limit) setView({ ...v, x: v.x - (sx - limit) - 20 });
  }, [selId, floor]);

  // ── 값 바꾸기 · 저장 ──
  const patchSeats = fn => { const cur = dataRef.current; const next = { ...cur, [floor.id]: fn(cur[floor.id]) }; dataRef.current = next; setData(next); return next; };
  async function persist(next, msg) {
    const payload = { v: 1, savedAt: new Date().toISOString(), floors: Object.fromEntries(Object.entries(next).map(([fid, arr]) => [fid, { seats: arr }])) };
    setSaving(true);
    await save(KEY, payload, true);
    let ok = false;
    try { const back = await loadStrict(KEY); ok = !!back && back.savedAt === payload.savedAt; } catch (e) { ok = false; }
    setSaving(false);
    toast(ok ? msg : "저장에 실패했습니다. 잠시 후 다시 시도해 주세요.", ok ? "success" : "error");
    return ok;
  }
  const pick = id => { setSelId(id); setArmed(false); setPickOpen(false); setQ(""); setNoErr(""); const s = id && seats.find(z => z.id === id); setNoDraft(s ? s.no : ""); };
  function assign(e) {
    const no = sel.no;
    const next = patchSeats(a => a.map(s => (s.id === selId ? { ...s, st: "occupied", emp: { id: e.id, name: e.name } } : s)));
    setPickOpen(false); setQ("");
    persist(next, `${e.name} 님을 ${no} 좌석에 배정했습니다.`);
  }
  function unassign() {
    const no = sel.no;
    const next = patchSeats(a => a.map(s => { if (s.id !== selId) return s; const { emp, ...rest } = s; return { ...rest, st: "vacant" }; }));
    persist(next, `${no} 좌석을 비웠습니다.`);
  }
  function setBase(st) {
    const no = sel.no;
    const next = patchSeats(a => a.map(s => (s.id === selId ? { ...s, st } : s)));
    setPickOpen(false);
    persist(next, `${no} 좌석을 '${ST[st].l}'(으)로 바꿨습니다.`);
  }

  // ── 층별 본부 소개: 강조 · 등록 · 수정 · 좌석 잇기 ──
  const toggleOrg = (id, di) => setActive(a => {
    if (di != null) return a && a.org === id && a.dept === di ? { org: id, dept: null } : { org: id, dept: di };
    return a && a.org === id && a.dept == null ? null : { org: id, dept: null };
  });
  function openOrg(id) {
    if (editing) { toast("배치 편집 중에는 본부 정보를 바꿀 수 없습니다. 먼저 저장하거나 취소하세요.", "warning"); return; }
    if (!orgs || !ready || picking) return;
    const i = id ? orgList.findIndex(o => o.id === id) : -1, live = new Set(seats.map(s => s.id));
    const src = i >= 0 ? orgList[i] : { id: null, name: "", desc: "", seats: [], depts: [] };
    const mine = src.seats.filter(x => live.has(x));   // 지워진 좌석과의 연결은 여기서 정리한다
    setDraft({ id: src.id, name: src.name, desc: src.desc, seats: mine, depts: src.depts.map(d => ({ n: d.n, seats: d.seats.filter(x => mine.includes(x)) })),
      floor: floor.id, from: floor.id, color: colorOf(i >= 0 ? i : orgList.length) });
    setOrgArmed(false); setOrgMsg(""); setActive(null); pick(null);
  }
  const closeOrg = () => { setDraft(null); setPicking(null); setOrgArmed(false); setOrgMsg(""); };
  const patchDraft = p => { setDraft(d => ({ ...d, ...p })); setOrgArmed(false); setOrgMsg(""); };
  const setDeptName = (i, n) => patchDraft({ depts: draft.depts.map((d, k) => (k === i ? { ...d, n } : d)) });
  const addDept = () => {   // 새 칸을 만들고 바로 입력할 수 있게 커서를 둔다
    patchDraft({ depts: [...draft.depts, { n: "", seats: [] }] });
    setTimeout(() => { const ins = document.querySelectorAll(".sm-modal .sm-drow input"); if (ins.length) ins[ins.length - 1].focus(); }, 0);
  };
  const startPick = dept => { setPicking({ dept }); pick(null); setHl(null); };
  function toggleDraftSeat(id) {   // 고르는 중: 넣고 빼기 (한 좌석은 한 본부·한 부서에만)
    const di = picking.dept;
    setDraft(d => {
      if (!d) return d;
      const inOrg = d.seats.includes(id);
      if (di == null) {
        return inOrg ? { ...d, seats: d.seats.filter(x => x !== id), depts: d.depts.map(p => ({ ...p, seats: p.seats.filter(x => x !== id) })) } : { ...d, seats: [...d.seats, id] };
      }
      const has = !!d.depts[di] && d.depts[di].seats.includes(id);
      return { ...d, seats: inOrg ? d.seats : [...d.seats, id],
        depts: d.depts.map((p, k) => ({ ...p, seats: k === di && !has ? [...p.seats.filter(x => x !== id), id] : p.seats.filter(x => x !== id) })) };
    });
  }
  // 저장: 방금 다른 사람이 저장한 내용을 덮어쓰지 않도록 최신 자료를 다시 읽어 그 위에 이번 변경만 얹고, 저장 뒤 다시 읽어 확인한다
  async function commitOrgs(change, msg) {
    setOrgSaving(true);
    let ok = false, next = null;
    try {
      next = change(mergeOrgs(await loadStrict(ORG_KEY)));
      const payload = { v: 1, savedAt: new Date().toISOString(), floors: next };
      await save(ORG_KEY, payload);
      const back = await loadStrict(ORG_KEY);
      ok = !!back && back.savedAt === payload.savedAt;
    } catch (e) { ok = false; }
    setOrgSaving(false);
    if (ok) { setOrgs(next); toast(msg, "success"); }
    return ok;
  }
  async function saveOrg() {
    const d = draft, name = d.name.trim();
    if (!name) { setOrgMsg("본부명을 입력하세요."); return; }
    const moved = d.floor !== d.from, isNew = !d.id;
    const o = { id: d.id || uid(), name, desc: d.desc.trim(), seats: moved ? [] : d.seats.slice(),
      depts: d.depts.filter(p => p.n.trim()).map(p => ({ n: p.n.trim(), seats: moved ? [] : p.seats.filter(x => d.seats.includes(x)) })) };
    const mine = new Set(o.seats);
    const ok = await commitOrgs(base => {
      const next = { ...base }, had = !isNew && (next[d.from] || []).some(x => x.id === o.id);
      if (had) next[d.from] = moved ? next[d.from].filter(x => x.id !== o.id) : next[d.from].map(x => (x.id === o.id ? o : x));
      if (!had || moved) next[d.floor] = [...(next[d.floor] || []), o];
      // 한 좌석은 한 본부에만: 이 본부가 가져간 좌석은 같은 층 다른 본부에서 뺀다
      next[d.floor] = next[d.floor].map(x => (x.id === o.id ? x : { ...x, seats: x.seats.filter(s => !mine.has(s)), depts: x.depts.map(p => ({ ...p, seats: p.seats.filter(s => !mine.has(s)) })) }));
      return next;
    }, isNew ? `‘${name}’ 을(를) 추가했습니다.` : moved ? `‘${name}’ 을(를) 다른 층으로 옮겼습니다.` : `‘${name}’ 정보를 저장했습니다.`);
    if (ok) closeOrg(); else setOrgMsg("저장에 실패했습니다. 잠시 후 다시 시도해 주세요.");
  }
  async function removeOrg() {
    if (!orgArmed) { setOrgArmed(true); return; }
    const d = draft;
    const ok = await commitOrgs(base => ({ ...base, [d.from]: (base[d.from] || []).filter(x => x.id !== d.id) }), `‘${d.name}’ 을(를) 삭제했습니다. 좌석은 그대로이고 본부 연결만 풀렸습니다.`);
    if (ok) closeOrg(); else setOrgMsg("삭제에 실패했습니다. 잠시 후 다시 시도해 주세요.");
  }

  // ── 배치 편집 (저장을 눌러야 유지) ──
  const bump = () => setChanges(c => c + 1);
  function startEdit() { if (picking || draft) return; snapRef.current = JSON.stringify(dataRef.current[floor.id]); setChanges(0); setEditing(true); pick(null); setHl(null); setActive(null); toast("배치 편집을 시작합니다. 좌석을 끌어 옮기세요.", "info"); }
  function cancelEdit() { patchSeats(() => JSON.parse(snapRef.current)); snapRef.current = null; setChanges(0); setEditing(false); pick(null); toast("바꾼 내용을 취소했습니다.", "info"); }
  async function saveEdit() {
    const n = changes;
    const ok = await persist(dataRef.current, `배치를 저장했습니다${n ? ` (${n}건)` : ""}. 다시 접속해도 유지됩니다.`);
    if (ok) { snapRef.current = null; setChanges(0); setEditing(false); pick(null); }
  }
  function addSeat() {
    const r = stageRef.current.getBoundingClientRect(), v = viewRef.current, [vx, vy, vw, vh] = floor.vb, list = dataRef.current[floor.id];
    let x = clamp(snap((r.width / 2 - v.x) / v.k), vx + 40, vx + vw - 40), y = clamp(snap((r.height / 2 - v.y) / v.k), vy + 40, vy + vh - 40);
    const taken = (px, py) => list.some(s => Math.abs(s.x - px) < floor.sw && Math.abs(s.y - py) < floor.sh);   // 다른 좌석과 겹치지 않는 자리를 찾는다
    while (taken(x, y)) { x += floor.sw + 10; if (x > vx + vw - 40) { x = vx + 40; y += floor.sh + 10; } }
    const usedNo = new Set(list.map(s => s.no));
    let i = 1; while (usedNo.has("N" + pad2(i))) i += 1;
    const s = { id: floor.id + "-n" + Date.now().toString(36), no: "N" + pad2(i), x, y, side: "b", st: "vacant" };
    patchSeats(a => [...a, s]); bump(); setSelId(s.id); setArmed(false); setNoDraft(s.no); setNoErr("");
    toast(`새 좌석 ${s.no} 을 추가했습니다. 끌어서 자리를 잡고 번호를 바꾸세요.`, "info");
  }
  function removeSel() {
    if (!armed) { setArmed(true); return; }
    const no = sel.no;
    patchSeats(a => a.filter(s => s.id !== selId)); bump(); pick(null);
    toast(`${no} 좌석을 삭제했습니다. [저장]을 눌러야 유지됩니다.`, "info");
  }
  function applyNo() {
    const v = noDraft.trim().toUpperCase();
    if (!sel || v === sel.no) { setNoErr(""); return; }
    if (!v) { setNoErr("번호를 입력하세요."); return; }
    if (seats.some(s => s.id !== selId && s.no === v)) { setNoErr("이 층에 이미 있는 번호입니다."); return; }
    patchSeats(a => a.map(s => (s.id === selId ? { ...s, no: v } : s))); bump(); setNoErr(""); setNoDraft(v);
  }
  const setSide = side => { if (sel.side === side) return; patchSeats(a => a.map(s => (s.id === selId ? { ...s, side } : s))); bump(); };
  const setPos = (key, val) => {
    const n = parseFloat(val); if (isNaN(n)) return;
    const [vx, vy, vw, vh] = floor.vb, lim = key === "x" ? [vx + 20, vx + vw - 20] : [vy + 20, vy + vh - 20];
    patchSeats(a => a.map(s => (s.id === selId ? { ...s, [key]: clamp(Math.round(n), lim[0], lim[1]) } : s))); bump();
  };
  useEffect(() => {
    const on = e => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (e.key === "Escape") { if (picking) setPicking(null); else if (!draft) setSelId(null); return; }
      if (!editing || !selId || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      const d = e.shiftKey ? 25 : 5, mv = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[e.key];
      if (!mv) return;
      e.preventDefault();
      const [vx, vy, vw, vh] = floor.vb;
      patchSeats(a => a.map(s => (s.id === selId ? { ...s, x: clamp(s.x + mv[0], vx + 20, vx + vw - 20), y: clamp(s.y + mv[1], vy + 20, vy + vh - 20) } : s)));
      setChanges(c => c + 1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  // ── 마우스: 빈 곳 끌기 = 화면 이동, 좌석 누르기 = 상세, (편집 중) 좌석 끌기 = 옮기기 ──
  function onDown(e) {
    if (e.button !== 0 || !ready) return;
    const el = e.target.closest ? e.target.closest("[data-seat]") : null;
    const id = el ? el.getAttribute("data-seat") : null;
    const start = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
    let moved = false, orig = null;
    if (id && editing) { const s = dataRef.current[floor.id].find(z => z.id === id); orig = { x: s.x, y: s.y }; if (selId !== id) pick(id); }
    setTip(null);
    const mv = ev => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      if (orig) {
        const k = viewRef.current.k, [vx, vy, vw, vh] = floor.vb;
        const x = clamp(snap(orig.x + dx / k), vx + 20, vx + vw - 20), y = clamp(snap(orig.y + dy / k), vy + 20, vy + vh - 20);
        patchSeats(a => a.map(s => (s.id === id ? { ...s, x, y } : s)));
      } else { setPanning(true); setView(v => ({ ...v, x: start.vx + dx, y: start.vy + dy })); }
    };
    const up = () => {
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      setPanning(false);
      if (!moved) { if (picking) { if (id) toggleDraftSeat(id); } else if (id) { if (!editing) pick(id); } else pick(null); }
      else if (orig) { const s = dataRef.current[floor.id].find(z => z.id === id); if (s && (s.x !== orig.x || s.y !== orig.y)) bump(); }
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  }
  function onHover(e) {
    if (e.buttons) { if (tip) setTip(null); return; }
    const el = e.target.closest ? e.target.closest("[data-seat]") : null;
    if (!el) { if (tip) setTip(null); return; }
    const s = seats.find(z => z.id === el.getAttribute("data-seat")); if (!s) return;
    const r = stageRef.current.getBoundingClientRect(), st = statusOf(s), em = s.emp ? (empById[s.emp.id] || s.emp) : null, own = seatIdx.get(s.id);
    setTip({ x: Math.max(8, Math.min(e.clientX - r.left + 14, r.width - 250)), y: e.clientY - r.top + 16, a: `${s.no} · ${ST[st].l}`, b: em ? `${em.name}${em.department ? " · " + em.department : ""}` : "",
      c: orgs ? (own ? `${own.org.name}${own.dept ? " / " + own.dept : ""}` : "본부 미지정") : "" });
  }
  function goFloor(b, f) {
    if (editing) { toast("편집 중에는 건물·층을 바꿀 수 없습니다. 먼저 저장하거나 취소하세요.", "warning"); return; }
    if (picking) { toast("좌석을 고르는 중에는 건물·층을 바꿀 수 없습니다. 먼저 [완료]를 누르세요.", "warning"); return; }
    setBi(b); setFi(f); pick(null); setHl(null); setActive(null);
  }

  // ── 그림 ──
  const structure = useMemo(() => {
    const f = floor, pts = f.outline.map(p => p.join(",")).join(" "), [ex, ey] = f.ent;
    return (<g>
      <polygon className="sm-floor" points={pts}/>
      {f.rooms.map((r, i) => <Room key={"r" + i} r={r}/>)}
      {f.f.map((r, i) => <rect key={"f" + i} className="sm-furn" x={r[0]} y={r[1]} width={r[2]} height={r[3]} rx="4"/>)}
      {f.walls.map((w, i) => <line key={"w" + i} className={"sm-wall" + (w[4] === "d" ? " dash" : "")} x1={w[0]} y1={w[1]} x2={w[2]} y2={w[3]}/>)}
      <polygon className="sm-outer" points={pts}/>
      {f.cols.map((c, i) => <rect key={"c" + i} className="sm-col" x={c[0]} y={c[1]} width={c[2]} height={c[3]} rx="2"/>)}
      <line className="sm-gap" x1={ex - 52} y1={ey} x2={ex + 52} y2={ey}/>
      <path d={`M${ex} ${ey + 14} l13 20 h-26 z`} fill="#2b8cff"/>
      <text className="sm-ent-l" x={ex} y={ey + 56}>출입구</text>
      {f.labels.map((l, i) => <TeamLabel key={"l" + i} l={l}/>)}
      <rect className="sm-grid" x={f.vb[0]} y={f.vb[1]} width={f.vb[2]} height={f.vb[3]} fill="url(#smGrid)" pointerEvents="none"/>
    </g>);
  }, [floor]);
  const seatEls = useMemo(() => seats.map(s => {
    const st = statusOf(s), sw = floor.sw, sh = floor.sh, hw = sw / 2, hh = sh / 2, big = sh >= 40;
    const em = s.emp ? (empById[s.emp.id] || s.emp) : null;
    const sub = em ? em.name : (st === "occupied" ? null : ST[st].l);
    const own = seatIdx.get(s.id), inHl = !!hlOrg && hlOrg.set.has(s.id);
    let chair, back;
    if (s.side === "t") { chair = <rect className="ch" x={-13} y={-hh - 20} width="26" height="17" rx="6"/>; back = <path className="bk" d={`M-13 ${-hh - 21} Q0 ${-hh - 29} 13 ${-hh - 21}`}/>; }
    else if (s.side === "b") { chair = <rect className="ch" x={-13} y={hh + 3} width="26" height="17" rx="6"/>; back = <path className="bk" d={`M-13 ${hh + 21} Q0 ${hh + 29} 13 ${hh + 21}`}/>; }
    else if (s.side === "l") { chair = <rect className="ch" x={-hw - 20} y={-13} width="17" height="26" rx="6"/>; back = <path className="bk" d={`M${-hw - 21} -13 Q${-hw - 29} 0 ${-hw - 21} 13`}/>; }
    else { chair = <rect className="ch" x={hw + 3} y={-13} width="17" height="26" rx="6"/>; back = <path className="bk" d={`M${hw + 21} -13 Q${hw + 29} 0 ${hw + 21} 13`}/>; }
    return (<g key={s.id} data-seat={s.id} className={"sm-seat st-" + st + (s.id === selId ? " sel" : "") + (hlOrg && !inHl ? " dim" : "")} transform={`translate(${s.x} ${s.y})`}>
      {s.id === selId && <rect className="ring" x={-hw - 32} y={-hh - 32} width={sw + 64} height={sh + 64} rx="14"/>}
      <rect className="hit" x={-hw - 3} y={-hh - 3} width={sw + 6} height={sh + 6}/>
      {back}{chair}
      {inHl && <rect className="oring" x={-hw - 6} y={-hh - 6} width={sw + 12} height={sh + 12} rx="11" style={{ stroke: hlOrg.color }}/>}
      <rect className="desk" x={-hw} y={-hh} width={sw} height={sh} rx="7"/>
      {own && <circle className="odot" cx={-hw + 9} cy={-hh + 9} r="4.4" fill={colorOf(own.i)}/>}
      <text className="no" y={sub ? -5 : 1} style={{ fontSize: sub ? (big ? 15 : 13.5) : (big ? 17 : 15) }}>{s.no}</text>
      {sub && <text className="nm" y={big ? 11 : 9} style={{ fontSize: big ? 10.5 : 9.5 }}>{sub}</text>}
    </g>);
  }), [seats, statusOf, floor, selId, empById, seatIdx, hlOrg]);

  // ── 오른쪽 상세 창 ──
  const total = seats.length;
  const selSt = sel ? statusOf(sel) : null;
  const selEmp = sel && sel.emp ? (empById[sel.emp.id] || null) : null;
  const selOwn = sel ? seatIdx.get(sel.id) : null;
  const ql = q.trim().toLowerCase();
  const shown = pool.filter(e => !ql || String(e.name || "").toLowerCase().includes(ql) || String(e.department || "").toLowerCase().includes(ql) || String(e.empId || "").toLowerCase().includes(ql));
  const picker = (<>
    <label className="sm-psearch">{ICON.search}<input value={q} onChange={e => setQ(e.target.value)} placeholder="이름·부서·사번 검색" autoComplete="off"/></label>
    <div className="sm-plist">
      {pool.length === 0 && <div className="sm-empty">좌석이 없는 입사자가 없습니다.</div>}
      {pool.length > 0 && shown.length === 0 && <div className="sm-empty">검색 결과가 없습니다.</div>}
      {shown.map((e, i) => {
        const d = dday(e.joinDate), future = String(e.joinDate || "") >= today;
        const firstPast = !future && (i === 0 || String(shown[i - 1].joinDate || "") >= today);
        return (<div key={e.id} style={{ display: "contents" }}>
          {firstPast && <div className="sm-pdiv">이미 입사한 인원</div>}
          <button type="button" className="sm-pitem" onClick={() => assign(e)}>
            <b>{e.name}</b><span>{e.department} · {e.position} · 입사 {String(e.joinDate || "").slice(5).replace("-", ".")}</span>
            {future && <em>{d > 0 ? "D-" + d : "오늘 입사"}</em>}
          </button>
        </div>);
      })}
    </div>
  </>);
  const stateSelect = sel && !sel.emp && (<div className="sm-fld" style={{ marginTop: 14 }}><span>좌석 상태</span>
    <select value={BASE_ST.includes(sel.st) ? sel.st : "occupied"} onChange={e => setBase(e.target.value)} disabled={saving}>
      {BASE_ST.map(k => <option key={k} value={k}>{ST[k].l}</option>)}
    </select></div>);
  const drawer = sel && (<aside className="sm-drawer">
    <button type="button" className="x" title="닫기" onClick={() => pick(null)}>✕</button>
    {editing ? (<>
      <div className="sm-sec" style={{ marginTop: 2 }}>좌석 편집</div>
      <div className="sm-no">{sel.no}<span className={"sm-badge " + selSt}>{ST[selSt].l}</span></div>
      <div className="sm-loc">{bname(bld)} · {floor.name}</div>
      <div className="sm-fld"><span>좌석 번호</span><input value={noDraft} maxLength={6} autoComplete="off" onChange={e => setNoDraft(e.target.value)} onBlur={applyNo} onKeyDown={e => { if (e.key === "Enter") applyNo(); }}/></div>
      {noErr && <div className="sm-err">{noErr}</div>}
      <div className="sm-fld"><span>의자 방향</span><span className="side">{SIDES.map(k => <button type="button" key={k} className={sel.side === k ? "on" : ""} title={`의자를 ${SIDE_LABEL[k]}에`} onClick={() => setSide(k)}>{{ t: "↑", r: "→", b: "↓", l: "←" }[k]}</button>)}</span></div>
      <div className="sm-fld"><span>위치 (가로 · 세로)</span><span className="two">
        <input key={"x" + sel.x} type="number" step="5" defaultValue={sel.x} onBlur={e => setPos("x", e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}/>
        <input key={"y" + sel.y} type="number" step="5" defaultValue={sel.y} onBlur={e => setPos("y", e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}/>
      </span></div>
      <div className="sm-acts"><button type="button" className="sm-pill danger" onClick={removeSel}>{armed ? "한 번 더 누르면 삭제됩니다" : "이 좌석 삭제"}</button></div>
      <p className="sm-note">좌석을 끌거나 화살표 키(5씩, Shift 는 25씩)로 옮길 수 있습니다.<br/>위쪽 [저장]을 눌러야 다시 접속해도 유지됩니다.</p>
    </>) : (<>
      <div className="sm-no">{sel.no}<span className={"sm-badge " + selSt}>{ST[selSt].l}</span></div>
      <div className="sm-loc">{bname(bld)} · {floor.name}</div>
      {orgs && <div className="sm-own">{selOwn ? (<><i style={{ background: colorOf(selOwn.i) }}/>{selOwn.org.name}{selOwn.dept ? " / " + selOwn.dept : ""}</>) : "본부 미지정"}</div>}
      {sel.emp ? (<>
        <div className="sm-sec">{selSt === "reserved" ? "배정된 신규입사자" : "사용자"}</div>
        <div className="sm-pcard">
          <div className="nm">{selEmp ? selEmp.name : sel.emp.name}</div>
          {selEmp ? (<>
            <div className="sub">{selEmp.department} · {selEmp.position}</div>
            <div className="sm-kv"><div><span>사번</span><b>{selEmp.empId || "-"}</b></div><div><span>입사일</span><b>{selEmp.joinDate}{dday(selEmp.joinDate) > 0 ? ` (D-${dday(selEmp.joinDate)})` : ""}</b></div></div>
          </>) : <div className="sub">입사자 명단에서 지워진 사람입니다.</div>}
        </div>
        <div className="sm-acts"><button type="button" className="sm-pill" disabled={saving} onClick={unassign}>{selSt === "reserved" ? "배정 취소" : "자리 비우기"} (공석으로)</button></div>
      </>) : selSt === "vacant" ? (<>
        <div className="sm-sec">신규입사자 배정 — 배정할 사람을 고르세요</div>
        {picker}
        {stateSelect}
      </>) : (<>
        <div className="sm-pcard"><div className="sub" style={{ margin: 0 }}>
          {selSt === "occupied" ? "사용 중인 좌석입니다. 누가 쓰는지는 아직 적혀 있지 않습니다."
            : selSt === "mobile" ? "Mobile 좌석(자율 좌석)입니다."
            : selSt === "outsource" ? "외주 인력이 쓰는 좌석입니다." : "사용 불가로 표시한 좌석입니다."}
        </div></div>
        {selSt === "occupied" && (<>
          <div className="sm-acts"><button type="button" className="sm-pill" onClick={() => setPickOpen(o => !o)}>{pickOpen ? "사용자 지정 닫기" : "입사자 명단에서 사용자 지정"}</button></div>
          {pickOpen && <div style={{ marginTop: 10 }}>{picker}</div>}
        </>)}
        {stateSelect}
      </>)}
    </>)}
  </aside>);

  // ── 왼쪽: 고른 층의 본부 소개 ──
  const orgPanel = (<aside className={"sm-orgs" + (picking ? " locked" : "")}>
    <div className="sm-orgs-h">
      <div><b>{floor.name} 본부 소개</b><span>{bname(bld)} · 본부 {orgList.length}곳</span></div>
      <button type="button" className="sm-pill" disabled={!orgs || !ready} onClick={() => openOrg(null)}>＋ 본부 추가</button>
    </div>
    <div className="sm-orgs-list">
      {!orgs ? (<div className="sm-ph center">{orgErr ? (<><span>본부 소개 자료를 불러오지 못했습니다.</span><button type="button" className="sm-pill" onClick={reloadOrgs}>다시 시도</button></>) : "불러오는 중..."}</div>) : (<>
        {orgList.length === 0 && <div className="sm-ph">이 층에 등록된 본부가 없습니다. [＋ 본부 추가]로 등록하세요.</div>}
        {orgList.map((o, i) => {
          const on = !!active && active.org === o.id, st = orgStat(o.seats);
          return (<div key={o.id} className={"sm-oc" + (on ? " on" : "")} style={{ "--oc": colorOf(i) }} role="button" tabIndex={0} aria-pressed={on} title="누르면 이 본부의 좌석이 배치도에 표시됩니다"
            onClick={() => toggleOrg(o.id, null)} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggleOrg(o.id, null); } }}>
            <div className="sm-oc-h"><b>{o.name}</b><span className="cnt">{st.n ? `${st.n}석 · 공석 ${st.vacant}` : "좌석 미연결"}</span>
              <button type="button" className="ed" onClick={e => { e.stopPropagation(); openOrg(o.id); }}>수정</button></div>
            <div className="sm-oc-row"><span className="k">부서</span>
              {o.depts.length ? (<div className="sm-depts">{o.depts.map((d, di) => {
                const n = liveCount(d.seats);
                return n ? (<button type="button" key={di} className={"sm-dept link" + (on && active.dept === di ? " on" : "")} title="이 부서 좌석만 보기" onClick={e => { e.stopPropagation(); toggleOrg(o.id, di); }}>{d.n}<small>{n}석</small></button>)
                  : (<span key={di} className="sm-dept" title="아직 좌석을 잇지 않은 부서">{d.n}</span>);
              })}</div>) : (<div className="sm-ph">소속 부서를 입력하세요</div>)}</div>
            <div className="sm-oc-row"><span className="k">업무</span>{o.desc ? (<div className="sm-desc">{o.desc}</div>) : (<div className="sm-ph">주요 업무를 1~2문장으로 입력하세요</div>)}</div>
          </div>);
        })}
        {freeCount > 0 && (<button type="button" className={"sm-none" + (active && active.none ? " on" : "")} title="어느 본부에도 이어지지 않은 좌석 보기" onClick={() => setActive(a => (a && a.none ? null : { none: true }))}><span>본부가 정해지지 않은 좌석</span><b>{freeCount}석</b></button>)}
      </>)}
    </div>
    <p className="sm-orgs-note">본부명은 층별 소개 자료 기준입니다. 소속 부서와 좌석 연결은 배치도 이름표를 보고 임시로 이어 둔 것이니 [수정]에서 바로잡아 주세요. 주요 업무도 [수정]에서 입력합니다.</p>
  </aside>);

  // ── 본부 등록·수정 창 (좌석을 고르는 동안에는 잠시 숨는다) ──
  const dMoved = !!draft && draft.floor !== draft.from;
  const pickName = picking && draft ? (picking.dept == null ? (draft.name || "새 본부") : `${draft.name || "새 본부"} · ${(draft.depts[picking.dept] || {}).n || "부서"}`) : "";
  const orgModal = draft && !picking && createPortal(
    <div className="nx-app sm-ov" onMouseDown={e => { if (e.target === e.currentTarget && !orgSaving) closeOrg(); }}>
      <div className="sm-modal" role="dialog" aria-modal="true" aria-label={draft.id ? "본부 정보 수정" : "본부 추가"}>
        <button type="button" className="x" title="닫기" disabled={orgSaving} onClick={closeOrg}>✕</button>
        <h3>{draft.id ? "본부 정보 수정" : "본부 추가"}</h3>
        <p className="sub">본부명·소속 부서·주요 업무를 적고, 배치도에서 이 본부의 좌석을 이어 줍니다.</p>
        <div className="sm-f"><div className="lb">본부명</div>
          <input type="text" aria-label="본부명" value={draft.name} placeholder="예: ○○본부" maxLength={30} autoComplete="off" onChange={e => patchDraft({ name: e.target.value })}/></div>
        <div className="sm-f"><div className="lb">위치 (건물 · 층)</div>
          <select aria-label="위치" value={draft.floor} onChange={e => patchDraft({ floor: e.target.value })}>
            {ALL_FLOORS.map(x => <option key={x.f.id} value={x.f.id}>{bname(x.b)} {x.f.name}</option>)}
          </select>
          {dMoved && <div className="sm-ferr warn">층을 옮기면 좌석 연결은 비워집니다. 옮긴 층에서 다시 이어 주세요.</div>}</div>
        <div className="sm-f"><div className="lb">소속 부서</div>
          {draft.depts.map((d, i) => (<div className="sm-drow" key={i}>
            <input type="text" aria-label="부서명" value={d.n} placeholder="부서명" maxLength={30} autoComplete="off" onChange={e => setDeptName(i, e.target.value)}/>
            <button type="button" className="mini" disabled={dMoved} title="배치도에서 이 부서의 좌석 고르기" onClick={() => startPick(i)}>좌석 {d.seats.length}석 · 잇기</button>
            <button type="button" className="mini rm" title="부서 빼기" onClick={() => patchDraft({ depts: draft.depts.filter((_, k) => k !== i) })}>✕</button>
          </div>))}
          <button type="button" className="sm-pill" onClick={addDept}>＋ 부서 추가</button></div>
        <div className="sm-f"><div className="lb">주요 업무 소개 <span className="cnt">{draft.desc.length}/120</span></div>
          <textarea aria-label="주요 업무 소개" value={draft.desc} maxLength={120} placeholder="주요 담당 업무를 1~2문장으로 입력하세요." onChange={e => patchDraft({ desc: e.target.value })}/></div>
        <div className="sm-f"><div className="lb">좌석 연결</div>
          <div className="sm-linkbox"><span>{dMoved ? "층을 옮기는 중 — 저장 뒤 그 층에서 잇기" : `${draft.seats.length}석 연결됨`}</span>
            <button type="button" className="sm-pill" disabled={dMoved} onClick={() => startPick(null)}>배치도에서 고르기</button></div></div>
        {orgMsg && <div className="sm-ferr">{orgMsg}</div>}
        <div className="sm-mact">
          {draft.id && <button type="button" className="sm-pill danger" disabled={orgSaving} onClick={removeOrg}>{orgArmed ? "한 번 더 누르면 삭제" : "삭제"}</button>}
          <button type="button" className="sm-pill" disabled={orgSaving} onClick={closeOrg}>취소</button>
          <button type="button" className="sm-pill blue" disabled={orgSaving} onClick={saveOrg}>{orgSaving ? "저장 중" : "저장"}</button>
        </div>
      </div>
    </div>, document.body);

  const rate = total ? Math.round(counts.occupied / total * 100) : 0;
  return (<div className="nx-page">
    <style>{SM_CSS}</style>
    <Head chip="Seat Map" title="자리배치도" capT="Office Floor Plan"
      cap={<>건물과 층을 고르면 그 층의 본부 소개와 좌석 배치가 함께 보입니다.<br/>본부 카드를 누르면 그 본부의 좌석이, 좌석을 누르면 상세 정보가 보입니다.</>}>
      <div className="nx-cards">
        <Card icon={ICON.seat} bg="#eaf2ff" n={total} l="전체 좌석" hint={`${bname(bld)} 전체 ${bldTotal}석`}/>
        <Card icon={ICON.user} bg="#dcebff" n={counts.occupied} l="사용 중" hint={`사용률 ${rate}%`}/>
        <Card icon={ICON.empty} bg="#dff6ec" n={counts.vacant} l="공석" hint="바로 배정 가능" color="#14885f"/>
        <Card icon={ICON.clock} bg="#fff4dc" n={counts.reserved} l="입사 예정" hint="배정 완료 · 입사 전"/>
      </div>
    </Head>
    <div className="nx-glass sm-board">
      <div className="sm-bar">
        <div className="sm-grp">
          <span className="nx-selw"><select className="nx-sel sm-bsel" aria-label="건물 선택" value={bi} onChange={e => goFloor(parseInt(e.target.value, 10), 0)}>
            {SEAT_BUILDINGS.map((b, i) => <option key={b.id} value={i}>{bname(b)}</option>)}
          </select></span>
          <div className="sm-floors" role="tablist" aria-label="층 선택">
            {bld.floors.map((f, i) => <button type="button" key={f.id} role="tab" className={i === fi ? "on" : ""} onClick={() => goFloor(bi, i)}>{f.name}</button>)}
          </div>
          <button type="button" className="sm-wait" title="입사 예정인데 아직 좌석이 없는 인원" onClick={() => { setHl("vacant"); toast(waiting ? `좌석 배정을 기다리는 입사 예정자 ${waiting}명 — 초록색 공석을 눌러 배정하세요.` : "좌석 배정을 기다리는 입사 예정자가 없습니다.", "info"); }}>배정 대기 <b>{waiting}</b>명</button>
        </div>
        {editing ? (<div className="sm-grp">
          <span className="sm-mode">배치 편집 중</span>
          <button type="button" className="sm-pill" onClick={addSeat}>＋ 좌석 추가</button>
          <span className="sm-sep"/>
          <span className="sm-chg">{changes ? `바뀐 곳 ${changes}건` : "바뀐 곳 없음"}</span>
          <button type="button" className="sm-pill" disabled={saving} onClick={cancelEdit}>취소</button>
          <button type="button" className="sm-pill blue" disabled={saving} onClick={saveEdit}>{saving ? "저장 중" : "저장"}</button>
        </div>) : (<div className="sm-grp">
          <div className="sm-legend">
            {ST_ORDER.filter(k => counts[k] > 0 || k === "occupied" || k === "vacant" || k === "reserved").map(k => (
              <button type="button" key={k} className={"sm-lg" + (hl === k ? " on" : "")} title="이 상태만 강조" onClick={() => setHl(h => (h === k ? null : k))}><i style={{ background: ST[k].c }}/>{ST[k].l}<b>{counts[k]}</b></button>))}
          </div>
          <button type="button" className="nx-plus" disabled={!ready || !!picking} onClick={startEdit}>배치 편집</button>
        </div>)}
      </div>
      <div className="sm-cols">
      {orgPanel}
      <div className={"sm-stage" + (editing ? " editing" : "") + (picking ? " picking" : "")} style={picking && draft ? { "--pc": draft.color } : undefined} ref={stageRef}>
        <svg ref={svgRef} className={"sm-svg" + (panning ? " panning" : "") + (editing ? " editing" : "") + (hl ? " hl-" + hl : "") + (view.k < 0.8 ? " zoom-far" : "")}
          onPointerDown={onDown} onMouseMove={onHover} onMouseLeave={() => setTip(null)}>
          <defs>
            <pattern id="smHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#eceef2"/><line x1="0" y1="0" x2="0" y2="8" stroke="#cfd4dc" strokeWidth="3"/></pattern>
            <pattern id="smGrid" width="25" height="25" patternUnits="userSpaceOnUse"><circle cx="0.8" cy="0.8" r="1" fill="#b4bcc9"/></pattern>
          </defs>
          {ready && <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>{structure}<g>{seatEls}</g></g>}
        </svg>
        {!ready && <div className="sm-msg">{loadErr ? (<><span>자리배치 자료를 불러오지 못했습니다.</span><button type="button" className="sm-pill" onClick={reloadSeats}>다시 시도</button></>) : "불러오는 중..."}</div>}
        <div className="sm-zoom">
          <button type="button" title="축소" onClick={() => zoomCenter(1 / 1.25)}>−</button><span>{Math.round(view.k / fitK * 100)}%</span><button type="button" title="확대" onClick={() => zoomCenter(1.25)}>＋</button>
          <button type="button" className="txt" title="전체가 보이게" onClick={fit}>맞춤</button>
        </div>
        {picking && draft && (<div className="sm-banner"><i style={{ background: draft.color }}/><span>‘{pickName}’ 좌석을 눌러 고르세요 — {hlCount}석 선택됨</span>
          <button type="button" className="sm-pill blue" onClick={() => setPicking(null)}>완료</button></div>)}
        {!picking && active && hlOrg && (<div className="sm-focus"><i style={{ background: hlOrg.color }}/><span>{hlOrg.label} {hlCount}석 표시 중</span>
          <button type="button" onClick={() => setActive(null)}>끄기</button></div>)}
        <div className="sm-hint">{picking ? "좌석을 누르면 넣고 빼집니다 · 빈 곳을 끌면 화면 이동" : editing ? "좌석을 끌어 옮기세요 · 빈 곳을 끌면 화면 이동 · 저장을 눌러야 유지됩니다" : "빈 곳을 끌면 이동 · 마우스 휠로 확대/축소 · 좌석을 누르면 상세"}</div>
        {tip && <div className="sm-tip" style={{ left: tip.x, top: tip.y }}>{tip.a}{tip.b && <small>{tip.b}</small>}{tip.c && <em>{tip.c}</em>}</div>}
        {!picking && drawer}
      </div>
      </div>
      {orgModal}
    </div>
  </div>);
}

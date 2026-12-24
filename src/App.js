import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import SeatMap from "./SeatMap";
import QuizAdmin from "./QuizAdmin";
import { useQuizSession, logout as quizLogout, loadQuizDone, loadQuizScores } from "./quizApi";

const DEFAULT_TEMPLATE = [
  { id:"cat_1", category:"입사 2주 전", dueDays:-14, color:"#9B59B6",
    items:[{id:"c01",label:"근로계약서 서명 및 제출"},{id:"c02",label:"개인정보 수집·이용 동의서 제출"},
           {id:"c03",label:"보안서약서 서명 및 제출"}]},
  { id:"cat_2", category:"입사 1주 전", dueDays:-7, color:"#2b8cff",
    items:[{id:"c04",label:"신분증 사본 제출"},{id:"c05",label:"통장 사본 제출 (급여 계좌)"},
           {id:"w01",label:"4대보험 가입신청서 제출"},{id:"w02",label:"주민등록등본 제출 (3개월 이내 발급)"},
           {id:"w03",label:"가족관계증명서 제출 (해당자)"}]},
  { id:"cat_3", category:"입사 당일", dueDays:0, color:"#e5484d",
    items:[{id:"w04",label:"최종학력증명서 제출"},{id:"w05",label:"경력증명서 제출 (경력자 해당)"},
           {id:"w06",label:"자격증 사본 제출 (해당자)"},{id:"m01",label:"건강검진 결과서 제출"}]},
  { id:"cat_4", category:"입사 후", dueDays:30, color:"#27AE60",
    items:[{id:"m02",label:"사내 IT 시스템 교육 이수"},{id:"m03",label:"정보보안 교육 이수"},
           {id:"m04",label:"팀 OT(오리엔테이션) 완료"},{id:"m05",label:"멘토 1:1 미팅 완료"},
           {id:"m06",label:"사내 복지제도 안내 확인"}]},
];
const CAT_COLORS = ["#e5484d","#F5A623","#2b8cff","#27AE60","#9B59B6","#16A085","#E67E22","#34495E"];

const DEFAULT_OFFBOARDING_TEMPLATE = [
  { id:"ocat_1", category:"퇴사 당일", dueDays:0, color:"#e5484d",
    items:[{id:"o01",label:"퇴직자 영업비밀 서약서 작성 및 제출"},{id:"o02",label:"사원증 반납"}]},
  { id:"ocat_2", category:"퇴사 1주일 전", dueDays:-7, color:"#F5A623",
    items:[{id:"o03",label:"노트북 반납"},{id:"o04",label:"모니터 및 기타 장비 반납"},{id:"o05",label:"계정/시스템 접근 권한 회수"}]},
  { id:"ocat_3", category:"퇴사 1개월 전", dueDays:-30, color:"#2b8cff",
    items:[{id:"o06",label:"인수인계 문서 작성 완료"},{id:"o07",label:"퇴직연금 정산 확인"},{id:"o08",label:"연차 발생일 계산 및 정산 확인"}]},
];

// ── utils ──
const uid = () => `id_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
const daysBetween = d => { const a=new Date(d),b=new Date(); a.setHours(0,0,0,0); b.setHours(0,0,0,0); return Math.floor((b-a)/86400000); };
const calcProgress = (checks,tpl) => { const all=(tpl||[]).flatMap(c=>c.items); const done=all.filter(i=>checks?.[i.id]).length; return {done,total:all.length,pct:all.length?Math.round((done/all.length)*100):0}; };
const getEffDue = (itemId,catDueDays,ov) => ov?.[itemId]??catDueDays;
const isOverdue = (joinDate,dueDays,checked) => !checked && daysBetween(joinDate)>dueDays;
const fmtD = v => v < 0 ? `D${v}` : `D+${v}`;
const fmtDT = iso => { if(!iso)return""; const d=new Date(iso); return `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,"0")}.${String(d.getDate()).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`; };


function toast(msg,type="info"){
  const C={info:"#2b8cff",success:"#27AE60",warning:"#F5A623",error:"#e5484d"};
  const el=document.createElement("div");
  el.style.cssText=`position:fixed;bottom:26px;right:26px;background:${C[type]};color:#fff;padding:12px 22px;border-radius:99px;font-family:'Pretendard','Malgun Gothic',sans-serif;font-size:14px;font-weight:600;z-index:9999;box-shadow:0 6px 24px rgba(0,0,0,.2);animation:_t .3s ease`;
  el.textContent=msg;
  const s=document.createElement("style"); s.textContent=`@keyframes _t{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}`; document.head.appendChild(s); document.body.appendChild(el); setTimeout(()=>el.remove(),3200);
}

const SUPABASE_URL  = 'https://hontxxomiezpikjgwayv.supabase.co';
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhvbnR4eG9taWV6cGlramd3YXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgwODkzODgsImV4cCI6MjA5MzY2NTM4OH0.l6oiw0zbWvpQ7DeJZLAm1gjNWaojfhPYQKuc1sdo5Rg';

const load = async (k) => {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/kv_store?key=eq.${encodeURIComponent(k)}&select=value`,
      { headers: { 'apikey': SUPABASE_ANON, 'Authorization': `Bearer ${SUPABASE_ANON}` } }
    );
    const data = await res.json();
    return data?.[0]?.value ?? null;
  } catch { return null; }
};

// 값이 없으면 null, 통신이 실패하면 예외를 던진다.
// load 는 실패도 null 로 돌려줘서 '값 없음'과 구분이 안 된다 — 그 상태로 저장하면 있던 자료를 기본값으로 덮어쓸 수 있어, 자리배치처럼 통째로 저장하는 화면은 이것을 쓴다
const loadStrict = async (k) => {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/kv_store?key=eq.${encodeURIComponent(k)}&select=value`,
    { headers: { 'apikey': SUPABASE_ANON, 'Authorization': `Bearer ${SUPABASE_ANON}` } }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data?.[0]?.value ?? null;
};

const save = async (k, v) => {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/kv_store`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_ANON,
        'Authorization': `Bearer ${SUPABASE_ANON}`,
        'Content-Type': 'application/json',
        'Prefer': 'resolution=merge-duplicates'
      },
      body: JSON.stringify({ key: encodeURIComponent(k), value: v })
    });
  } catch {}
};
// ─────────────────────────────────────────────────────────
// 새 디자인 (2026-12-02): 왼쪽 사이드바 · 유리 패널 · 알약 줄 — 공용 스타일과 틀
// ─────────────────────────────────────────────────────────
const NX_CSS=`
.nx-app{--blue:#2b8cff;--blue-d:#1f6fe0;--ink:#2a2d33;--ink2:#4a4f58;--sub:#8a919e;--ok:#22b07d;--warn:#f5a623;--bad:#ef5350;
  font-family:"Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:var(--ink);min-height:100vh;letter-spacing:-.01em;-webkit-font-smoothing:antialiased}
.nx-app *{box-sizing:border-box}
.nx-app button,.nx-app input,.nx-app select,.nx-app textarea{font-family:inherit}
.nx-bg{position:fixed;inset:0;z-index:0;pointer-events:none;
  background:radial-gradient(1100px 760px at 108% -8%, rgba(86,150,255,.62), rgba(150,200,235,.34) 38%, rgba(214,236,224,.22) 55%, transparent 72%),
    radial-gradient(700px 520px at 100% 100%, rgba(120,170,250,.30), transparent 70%),#f6f7f9}
.nx-bg::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(128deg, rgba(255,255,255,.34) 0 3px, transparent 3px 30px);
  -webkit-mask-image:radial-gradient(900px 900px at 100% 40%, #000 0, transparent 68%);mask-image:radial-gradient(900px 900px at 100% 40%, #000 0, transparent 68%)}
.nx-side{position:fixed;left:0;top:0;bottom:0;width:106px;z-index:5;display:flex}
.nx-bar{width:18px;background:var(--blue)}
.nx-col{flex:1;background:#eff0f2;display:flex;flex-direction:column;align-items:center;padding:14px 0 18px;gap:14px;box-shadow:inset -1px 0 0 rgba(0,0,0,.03)}
.nx-navitem{display:flex;flex-direction:column;align-items:center;gap:7px}
.nx-tile{position:relative;width:50px;height:50px;border-radius:15px;background:#fff;border:0;cursor:pointer;display:grid;place-items:center;padding:0;
  box-shadow:0 4px 12px rgba(40,60,100,.10), 0 0 0 2px rgba(255,255,255,.9);transition:all .22s cubic-bezier(.3,1.3,.5,1)}
.nx-tile svg{width:28px;height:28px;transition:all .22s}
.nx-tile:hover{transform:translateY(-2px);box-shadow:0 8px 18px rgba(40,60,100,.16), 0 0 0 2px #fff}
.nx-tile.on{width:72px;height:72px;border-radius:20px;box-shadow:0 10px 24px rgba(43,140,255,.22), 0 0 0 2px #fff}
.nx-tile.on svg{width:42px;height:42px}
.nx-tile.on::before{content:"";position:absolute;left:-19px;top:50%;transform:translateY(-50%);border:9px solid transparent;border-left:13px solid var(--blue);border-right:0}
.nx-lbl{font-size:10px;color:var(--sub);font-weight:600}
.nx-main{position:relative;margin-left:106px;padding:30px 44px 60px;min-width:1120px}
.nx-main.bare{margin-left:0}
.nx-main.fluid{min-width:0}
.nx-topline{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;color:var(--sub);font-size:13px;margin-bottom:26px;min-height:36px}
.nx-topline b.brand{color:var(--ink2);font-weight:700;letter-spacing:.14em;font-size:11px}
.nx-brand{display:inline-flex;align-items:center;gap:10px}
.nx-logo{display:inline-flex;align-items:center;background:#303236;border-radius:10px;padding:6px 12px;box-shadow:0 6px 14px rgba(0,0,0,.14)}
.nx-logo img{height:19px;width:auto;display:block}
.nx-admin{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:var(--ink2);white-space:nowrap}
.nx-admin i{width:8px;height:8px;border-radius:50%;background:var(--ok);display:inline-block}
.nx-topright{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.nx-reqs{display:flex;gap:6px;align-items:center}
.nx-reqs-l{font-size:11.5px;font-weight:700;color:var(--sub);margin-right:2px}
.nx-pillbtn{border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);border-radius:99px;padding:7px 14px;font-size:12.5px;font-weight:700;color:var(--ink2);
  cursor:pointer;box-shadow:0 4px 10px rgba(40,60,100,.08);transition:all .15s;white-space:nowrap}
.nx-pillbtn b{color:var(--blue);margin-left:3px}
.nx-pillbtn:hover{transform:translateY(-1px);box-shadow:0 7px 14px rgba(40,60,100,.13)}
.nx-pillbtn.on{background:#303236;color:#fff;border-color:#303236}.nx-pillbtn.on b{color:#9cc8ff}
.nx-page{animation:nxin .28s ease}
@keyframes nxin{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.nx-head{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin-bottom:26px}
.nx-chip{display:inline-block;background:#303236;color:#fff;font-size:13px;font-weight:500;padding:9px 22px;border-radius:99px;box-shadow:0 6px 14px rgba(0,0,0,.18)}
.nx-h1{font-size:50px;line-height:1.1;margin:18px 0 0;font-weight:800;color:#2e3035;letter-spacing:-.03em}
.nx-cap{margin-top:16px}
.nx-cap .t{color:var(--blue);font-weight:700;font-size:16px}
.nx-cap .t::after{content:"";display:block;width:30px;height:2px;background:var(--blue);margin:9px 0}
.nx-cap p{margin:0;font-size:13px;color:var(--ink2);line-height:1.6}
.nx-cards{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;flex:1;max-width:760px}
.nx-card{position:relative;border-radius:26px;padding:18px 20px 16px;background:linear-gradient(180deg,rgba(255,255,255,.92),rgba(246,247,250,.78));border:2px solid #fff;
  box-shadow:0 12px 28px rgba(50,80,130,.10), inset 0 -10px 18px rgba(205,212,224,.22);backdrop-filter:blur(10px)}
.nx-card.click{cursor:pointer;user-select:none;transition:transform .18s, box-shadow .18s}
.nx-card.click:hover{transform:translateY(-3px);box-shadow:0 18px 34px rgba(43,140,255,.20), inset 0 -10px 18px rgba(205,212,224,.22)}
.nx-ic{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;margin-bottom:10px}
.nx-ic svg{width:19px;height:19px}
.nx-n{font-size:32px;font-weight:800;letter-spacing:-.03em;line-height:1}
.nx-l{font-size:13px;color:var(--sub);font-weight:600;margin-top:6px}
.nx-h{font-size:11px;color:var(--blue);font-weight:600;margin-top:5px}
.nx-go{position:absolute;right:14px;top:14px;width:26px;height:26px;border-radius:50%;background:#303236;color:#fff;display:grid;place-items:center;font-size:13px}
.nx-glass{position:relative;border-radius:36px;padding:26px 30px 30px;margin-bottom:20px;background:linear-gradient(180deg,rgba(255,255,255,.50),rgba(255,255,255,.26));
  border:1.5px solid rgba(255,255,255,.95);box-shadow:0 24px 60px rgba(60,90,140,.12), inset 0 1px 0 #fff;backdrop-filter:blur(16px)}
.nx-ttl{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px;min-height:46px}
.nx-k{font-size:17px;color:#b7bcc5;font-weight:500}
.nx-k b{color:var(--ink);font-weight:800;margin-right:10px}
.nx-sub-t{font-size:15px;font-weight:800;margin:0 0 4px;color:var(--ink)}.nx-sub-d{font-size:12px;color:var(--sub);margin:0 0 14px;line-height:1.6}
.nx-plus{height:42px;padding:0 18px 0 14px;border-radius:99px;border:0;background:#303236;color:#fff;flex:none;font-size:13.5px;font-weight:600;cursor:pointer;
  display:flex;align-items:center;gap:7px;box-shadow:0 8px 18px rgba(0,0,0,.20);transition:transform .15s}
.nx-plus:hover{transform:scale(1.04)}
.nx-plus i{font-style:normal;font-size:21px;font-weight:300;line-height:1;margin-top:-2px}
.nx-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end;margin-left:auto}
.nx-search{display:flex;align-items:center;gap:9px;width:230px;height:42px;padding:0 16px 0 14px;border-radius:99px;border:2px solid #fff;
  background:linear-gradient(180deg,#fff,#f2f4f7);box-shadow:0 4px 10px rgba(40,60,100,.08);transition:box-shadow .15s}
.nx-search:focus-within{box-shadow:0 0 0 3px rgba(43,140,255,.22), 0 4px 10px rgba(40,60,100,.08)}
.nx-search svg{width:17px;height:17px;flex:none}
.nx-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;font-size:13.5px;color:var(--ink)}
.nx-search input::placeholder{color:#a9b0bc}
.nx-search .clr{border:0;background:#e3e7ee;color:#6f7785;width:18px;height:18px;border-radius:50%;font-size:10px;cursor:pointer;padding:0;line-height:18px}
.nx-selw{position:relative;display:inline-flex;align-items:center}
.nx-selw::after{content:"▾";position:absolute;right:13px;top:50%;transform:translateY(-50%);font-size:11px;color:var(--sub);pointer-events:none}
.nx-sel{appearance:none;-webkit-appearance:none;height:42px;border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);border-radius:99px;padding:0 30px;min-width:118px;
  text-align:center;text-align-last:center;font-size:13px;font-weight:600;color:var(--ink2);box-shadow:0 4px 10px rgba(40,60,100,.08);cursor:pointer;outline:0}
.nx-datew.act::after{display:none}
.nx-datebtn{display:inline-flex;align-items:center;justify-content:center;white-space:nowrap}
.nx-datebtn:focus-visible{box-shadow:0 0 0 3px rgba(43,140,255,.22), 0 4px 10px rgba(40,60,100,.08)}
.nx-datew.act .nx-datebtn{color:var(--blue-d)}
.nx-dclr{position:absolute;right:10px;top:50%;transform:translateY(-50%);border:0;background:#e3e7ee;color:#6f7785;width:18px;height:18px;border-radius:50%;font-size:10px;cursor:pointer;padding:0;line-height:18px}
.nx-cal{position:absolute;right:0;top:calc(100% + 10px);z-index:40;width:312px;padding:16px;border-radius:26px;background:linear-gradient(180deg,#fff,#f6f8fb);border:2px solid #fff;
  box-shadow:0 24px 60px rgba(30,50,90,.24);cursor:default}
.nx-cal-f{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}
.nx-cal-f button{border:2px solid #eef0f3;background:#f6f7f9;border-radius:16px;padding:8px 12px;text-align:left;font-size:13.5px;font-weight:700;color:var(--ink);cursor:pointer;transition:all .15s}
.nx-cal-f button small{display:block;font-size:11px;font-weight:600;color:var(--sub);margin-bottom:2px}
.nx-cal-f button.none{color:#a9b0bc}
.nx-cal-f button.on{border-color:var(--blue);background:#eef5ff}
.nx-cal-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.nx-cal-h b{font-size:14.5px;font-weight:800;color:var(--ink)}
.nx-cal-h button{width:30px;height:30px;border-radius:50%;border:0;background:#eef0f3;color:var(--ink2);font-size:17px;cursor:pointer;line-height:1;padding:0 0 2px}
.nx-cal-h button:hover{background:#e3e7ee}
.nx-cal-g{display:grid;grid-template-columns:repeat(7,1fr);row-gap:3px}
.nx-cal-g .w{font-size:11px;font-weight:700;color:var(--sub);text-align:center;padding:4px 0 6px}
.nx-cal-g .d{height:36px;border:0;background:transparent;font-size:13px;font-weight:600;color:var(--ink2);cursor:pointer;border-radius:50%;padding:0}
.nx-cal-g .d:hover{background:#eef0f3}
.nx-cal-g .d.today{box-shadow:inset 0 0 0 1.5px #c3cedf}
.nx-cal-g .d.mid{background:#e6f0ff;border-radius:0;color:var(--blue-d)}
.nx-cal-g .d.edge{background:var(--blue);color:#fff;box-shadow:0 3px 8px rgba(43,140,255,.4)}
.nx-cal-b{display:flex;justify-content:space-between;align-items:center;margin-top:12px}
.nx-scroll{overflow-x:auto;margin:0 -8px;padding:0 8px 4px}
.nx-grid{display:grid;grid-template-columns:44px 92px 1.2fr 1.7fr .8fr 1.1fr .8fr 1.9fr 96px 150px;align-items:center;column-gap:8px;min-width:1010px}
.nx-thead{padding:8px 22px 8px 14px;font-size:12px;font-weight:700;color:var(--sub)}
.nx-thead span{text-align:center;user-select:none;white-space:nowrap}
.nx-thead span.srt{cursor:pointer}
.nx-thead span.act{color:var(--blue)}
.nx-row{position:relative;min-height:62px;margin-bottom:12px;padding:0 22px 0 14px;border-radius:99px;font-size:14.5px;color:var(--ink2);cursor:pointer;
  background:linear-gradient(180deg,#fff,#f3f5f8);border:2px solid #fff;box-shadow:0 7px 16px rgba(40,60,100,.09), inset 0 -8px 14px rgba(205,212,224,.22);
  transition:transform .16s, box-shadow .16s;user-select:none}
.nx-row:hover{transform:translateY(-2px);box-shadow:0 12px 24px rgba(43,140,255,.16), inset 0 -8px 14px rgba(205,212,224,.22)}
.nx-row.flat{cursor:default}.nx-row.flat:hover{transform:none;box-shadow:0 7px 16px rgba(40,60,100,.09), inset 0 -8px 14px rgba(205,212,224,.22)}
.nx-row>div{text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nx-row .id{font-size:12.5px;color:var(--sub)}
.nx-row .nm{font-weight:800;color:var(--ink);display:flex;align-items:center;justify-content:center;gap:6px}
.nx-row.sm{min-height:54px;font-size:13.5px;margin-bottom:9px}
.emp-handle{display:inline-block;touch-action:none;color:#c2c8d2;font-size:17px;cursor:grab;border-radius:8px;line-height:1;padding:5px 6px;user-select:none}
.emp-handle:hover{color:var(--blue);background:#eaf2ff}
.emp-handle:active{cursor:grabbing}
.emp-row.emp-dragging{opacity:.4}
.emp-row.emp-drop-before::before,.emp-row.emp-drop-after::after{content:"";position:absolute;left:26px;right:26px;height:4px;border-radius:4px;background:var(--blue);box-shadow:0 0 0 3px rgba(43,140,255,.18)}
.emp-row.emp-drop-before::before{top:-10px}.emp-row.emp-drop-after::after{bottom:-10px}
.nx-prog{display:flex;align-items:center;gap:10px;padding:0 6px}
.nx-prog .tr{flex:1;height:7px;border-radius:9px;background:#e6eaf0;overflow:hidden}
.nx-prog .tr i{display:block;height:100%;border-radius:9px;transition:width .4s}
.nx-prog b{font-size:12.5px;min-width:34px;text-align:right}
.nx-badge{display:inline-block;font-size:11.5px;font-weight:700;padding:5px 11px;border-radius:99px}
.nx-badge.run{color:#c9820a;background:#fff4dc}.nx-badge.no{color:#d93a3a;background:#ffe8e6}.nx-badge.ok{color:#14885f;background:#dff6ec}
.nx-acts{display:flex;gap:6px;justify-content:center}
.nx-btn{border:0;border-radius:99px;font-size:12px;font-weight:700;padding:7px 13px;cursor:pointer;transition:filter .15s;white-space:nowrap}
.nx-btn:hover{filter:brightness(.95)}
.nx-btn.e{background:#eaf2ff;color:var(--blue-d)}.nx-btn.d{background:#eef0f3;color:#7b8494}.nx-btn.p{background:var(--blue);color:#fff}
.nx-empty{text-align:center;color:var(--sub);font-size:14px;padding:38px 0 24px;line-height:1.7}
.nx-empty b{display:block;color:var(--ink2);font-size:15px;margin-bottom:4px}
.nx-two{display:grid;grid-template-columns:1.5fr 1fr;gap:20px}
.nx-three{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.nx-ygrid{display:grid;grid-template-columns:repeat(6,1fr);align-items:center}
.nx-num{width:92px;height:42px;padding:0 14px;border-radius:99px;border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);box-shadow:0 4px 10px rgba(40,60,100,.08);
  font-size:13.5px;font-weight:600;color:var(--ink);outline:0;text-align:center}
.nx-hint{font-size:12px;color:var(--sub);font-weight:600}
.nx-mlist{max-height:380px;overflow:auto;padding:4px 6px 4px 2px}
.nx-panel-row{background:linear-gradient(180deg,#fff,#f5f7fa);border:2px solid #fff;border-radius:22px;padding:13px 18px;margin-bottom:10px;box-shadow:0 6px 14px rgba(40,60,100,.08);
  display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap}
.nx-detail{display:grid;grid-template-columns:320px minmax(0,1fr);gap:40px;align-items:start;animation:nxin .28s ease}
.nx-back{border:2px solid #fff;background:linear-gradient(180deg,#fff,#f2f4f7);border-radius:99px;padding:8px 16px;font-size:13px;font-weight:700;color:var(--ink2);
  cursor:pointer;box-shadow:0 4px 10px rgba(40,60,100,.08);margin-bottom:22px}
.nx-ring{display:flex;align-items:center;gap:16px;margin-top:24px}
.nx-ring .a{font-weight:800;font-size:15px}.nx-ring .b{font-size:12.5px;color:var(--sub);margin-top:4px}
.nx-meta{display:grid;gap:9px;margin-top:22px;font-size:13.5px;color:var(--ink2)}
.nx-meta>div{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;border-bottom:1px dashed #dfe3ea;padding-bottom:8px;min-height:34px}
.nx-meta span.k{color:var(--sub)}
.nx-meta b{display:inline-flex;align-items:center;gap:8px}
.nx-dacts{display:flex;gap:7px;flex-wrap:wrap;margin-top:16px}
.nx-toolbar{position:sticky;top:12px;z-index:50;display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding:8px 18px;margin-bottom:16px;border-radius:99px;
  background:rgba(255,255,255,.86);border:2px solid #fff;box-shadow:0 10px 24px rgba(40,60,100,.12);backdrop-filter:blur(12px)}
.nx-cathead{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:20px 6px 12px}
.nx-cathead.first{margin-top:4px}
.nx-fold{background:#eef0f3;color:#66718c;border:none;border-radius:99px;padding:5px 9px;font-size:10px;font-weight:700;line-height:1.2;cursor:pointer;font-family:inherit;transition:background .15s,color .15s}
.nx-fold:hover{background:#eaf2ff;color:#1f6fe0}
.nx-catcount{font-size:13px;color:#6b7a99;font-weight:700;white-space:nowrap}
.nx-catcount.all{color:#16966a}
.nx-item{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-height:60px;padding:9px 18px 9px 22px;margin-bottom:12px;border-radius:32px;font-size:15px;color:var(--ink2);cursor:pointer;
  background:linear-gradient(180deg,#fff,#f3f5f8);border:2px solid #fff;box-shadow:0 7px 16px rgba(40,60,100,.09), inset 0 -8px 14px rgba(205,212,224,.22);transition:box-shadow .15s}
.nx-item.sel{box-shadow:0 0 0 3px rgba(43,140,255,.55), 0 7px 16px rgba(40,60,100,.09)}
.nx-item.over{background:linear-gradient(180deg,#fff,#fff1f0)}
.nx-item .tx{flex:1 1 140px}
.nx-item.done .tx{color:var(--sub)}
.nx-ck{width:24px;height:24px;border-radius:50%;flex:none;display:grid;place-items:center;border:2px solid #cfd5df;background:#fff;cursor:pointer;transition:all .15s}
.nx-item.over .nx-ck{border-color:var(--bad)}
.nx-item.done .nx-ck{border:0;background:var(--blue);box-shadow:0 3px 8px rgba(43,140,255,.45)}
.nx-item.done .nx-ck::after{content:"";width:9px;height:5px;border-left:2.4px solid #fff;border-bottom:2.4px solid #fff;transform:rotate(-45deg) translateY(-1px)}
.nx-note{margin:-4px 18px 12px 56px;background:#fffbf0;border:1px solid #f5a62330;border-radius:16px;padding:9px 14px}
.nx-notice{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#fffbf0;border:1px solid #f5a62340;border-radius:20px;padding:10px 16px;margin-bottom:14px}
.nx-pickhead{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 14px;padding:0 4px 12px 1px;border-bottom:1px dashed #dfe3ea;font-size:12.5px;font-weight:700;color:var(--ink2)}
.nx-pickhead .lab{cursor:pointer;user-select:none}
.nx-pickhead .cnt{color:var(--blue-d)}
.nx-pickhead .legend{margin-left:auto;display:flex;align-items:center;gap:6px;color:var(--sub);font-weight:600}
.nx-pickhead .legend .sq{width:14px;height:14px;border-radius:4px;border:2px solid #303236;background:#fff;display:inline-block}
.nx-pickhead .legend .ci{width:14px;height:14px;border-radius:50%;background:var(--blue);display:inline-block;margin-left:12px}
.nx-pickrow{display:flex;align-items:flex-start;gap:10px}
.nx-pickcell{flex:none;width:22px;height:60px;display:flex;align-items:center;justify-content:center}
.nx-pickbody{flex:1;min-width:0}
.nx-pick{width:20px;height:20px;border-radius:6px;border:2px solid #b3bac6;background:#fff;cursor:pointer;display:grid;place-items:center;flex:none;padding:0;transition:all .15s}
.nx-pick:hover{border-color:#303236}
.nx-pick.on{background:#303236;border-color:#303236}
.nx-pick.on::after{content:"";width:9px;height:5px;border-left:2.2px solid #fff;border-bottom:2.2px solid #fff;transform:rotate(-45deg) translateY(-1px)}
.nx-pick.some{border-color:#303236}
.nx-pick.some::after{content:"";width:9px;height:2.6px;background:#303236;border-radius:2px}
.nx-item.picked{background:linear-gradient(180deg,#f1f4f9,#e4e9f2);border-color:#cfd6e2}
.nx-bulk{position:sticky;bottom:18px;z-index:60;display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:max-content;max-width:100%;margin:0 auto;padding:8px 10px 8px 20px;border-radius:99px;
  background:#303236;color:#fff;box-shadow:0 14px 34px rgba(0,0,0,.32);animation:nxin .2s ease}
.nx-bulk .cnt{font-size:13.5px;font-weight:700;margin-right:6px;white-space:nowrap}
.nx-bulk .cnt b{color:#9cc8ff;font-size:15px;margin-right:2px}
.nx-bulk button{height:36px;padding:0 15px;border-radius:99px;border:0;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;transition:filter .15s}
.nx-bulk button:hover{filter:brightness(.94)}
.nx-bulk .done{background:var(--blue);color:#fff}
.nx-bulk .undone{background:#fff;color:#2a2d33}
.nx-bulk .ren{background:#4a4e56;color:#fff}
.nx-bulk .del{background:#e5484d;color:#fff}
.nx-bulk .clear{background:transparent;color:#c5cad3}
.nx-donebox{background:linear-gradient(135deg,#2b8cff,#62b4ff);border-radius:30px;padding:24px;margin-top:4px;color:#fff;text-align:center;box-shadow:0 14px 30px rgba(43,140,255,.28)}
`;
const nxg=(id,a,b)=>(<linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={a}/><stop offset="1" stopColor={b}/></linearGradient>);
const NX_NAV=[
  {k:"onboarding",l:"입사자",icon:(<svg viewBox="0 0 48 48"><defs>{nxg("nxa1","#7cc0ff","#2b7cff")}{nxg("nxa2","#b9a4ff","#7a5cf0")}</defs>
    <circle cx="31" cy="17" r="7" fill="url(#nxa2)"/><path d="M19 40c0-8 5-13 12-13s12 5 12 13z" fill="url(#nxa2)" opacity=".9"/>
    <circle cx="18" cy="15" r="8" fill="url(#nxa1)"/><path d="M4 41c0-9 6-15 14-15s14 6 14 15z" fill="url(#nxa1)"/></svg>)},
  // OJT 퀴즈 관리 (2026-12-18) — 입사자 바로 아래. 인사팀 관리자 로그인 후에만 내용이 보인다 (QuizAdmin.js)
  {k:"quiz",l:"Quiz",icon:(<svg viewBox="0 0 48 48"><defs>{nxg("nxq1","#b9a4ff","#7a5cf0")}{nxg("nxq2","#7cc0ff","#2b7cff")}</defs>
    <rect x="9" y="7" width="30" height="36" rx="6" fill="url(#nxq1)"/><rect x="17" y="3" width="14" height="8" rx="3" fill="url(#nxq2)"/>
    <path d="M16 26l5.5 5.5L32.5 20" stroke="#fff" strokeWidth="4.2" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>)},
  {k:"offboarding",l:"퇴사자",icon:(<svg viewBox="0 0 48 48"><defs>{nxg("nxb1","#ffd27a","#ff9d2e")}{nxg("nxb2","#ff8fb5","#e84c8b")}</defs>
    <rect x="9" y="5" width="22" height="38" rx="5" fill="url(#nxb1)"/><circle cx="25" cy="25" r="2.4" fill="#fff"/>
    <path d="M30 24h10m0 0-5-5m5 5-5 5" stroke="url(#nxb2)" strokeWidth="4.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>)},
  {k:"stats",l:"통계",icon:(<svg viewBox="0 0 48 48"><defs>{nxg("nxc1","#7cc4ff","#2b8cff")}{nxg("nxc2","#2b8cff","#1a55e0")}</defs>
    <rect x="6" y="26" width="9" height="16" rx="3" fill="url(#nxc1)"/><rect x="19" y="18" width="9" height="24" rx="3" fill="url(#nxc1)"/>
    <rect x="32" y="9" width="9" height="33" rx="3" fill="url(#nxc2)"/><path d="M37 3l7 9H30z" fill="url(#nxc2)"/></svg>)},
  {k:"seats",l:"자리배치",icon:(<svg viewBox="0 0 48 48"><defs>{nxg("nxd1","#8ee6c4","#22b07d")}{nxg("nxd2","#7cc4ff","#2b8cff")}</defs>
    <rect x="5" y="8" width="17" height="12" rx="3.5" fill="url(#nxd2)"/><rect x="9.5" y="22" width="8" height="6" rx="2.5" fill="url(#nxd2)" opacity=".75"/>
    <rect x="26" y="8" width="17" height="12" rx="3.5" fill="url(#nxd1)"/><rect x="30.5" y="22" width="8" height="6" rx="2.5" fill="url(#nxd1)" opacity=".75"/>
    <rect x="5" y="31" width="17" height="12" rx="3.5" fill="url(#nxd1)"/><rect x="26" y="31" width="17" height="12" rx="3.5" fill="url(#nxd2)"/></svg>)},
];
const NXI={
  users:(<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.2" strokeLinecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5M16 5a3.5 3.5 0 010 6.5M18 13.8c2.2.8 3.5 3 3.5 6.2"/></svg>),
  check:(<svg viewBox="0 0 24 24" fill="none" stroke="#22b07d" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>),
  run:(<svg viewBox="0 0 24 24" fill="none" stroke="#f5a623" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12a8 8 0 11-2.4-5.7M20 4v4h-4"/></svg>),
  wait:(<svg viewBox="0 0 24 24" fill="none" stroke="#ef5350" strokeWidth="2.3" strokeLinecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>),
  leave:(<svg viewBox="0 0 24 24" fill="none" stroke="#e84c8b" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M10 4H6.5A1.5 1.5 0 005 5.5v13A1.5 1.5 0 006.5 20H10"/><path d="M10 12h10m0 0-3.5-3.5M20 12l-3.5 3.5"/></svg>),
  updown:(<svg viewBox="0 0 24 24" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M8 19V5m0 0L4 9m4-4 4 4" stroke="#22b07d"/><path d="M16 5v14m0 0-4-4m4 4 4-4" stroke="#ef5350"/></svg>),
  pct:(<svg viewBox="0 0 24 24" fill="none" stroke="#7a5cf0" strokeWidth="2.3" strokeLinecap="round"><path d="M18.5 5.5l-13 13"/><circle cx="7.5" cy="7.5" r="2.8"/><circle cx="16.5" cy="16.5" r="2.8"/></svg>),
  search:(<svg viewBox="0 0 24 24" fill="none" stroke="#2b8cff" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>),
};
// 화면 틀: 배경 + 왼쪽 사이드바 + 맨 윗줄. bare 는 사이드바 없이(직원용 화면)
function Shell({active,onNav,right,bare,children}){
  return(<div className="nx-app">
    <style>{NX_CSS}</style>
    <div className="nx-bg"/>
    {!bare&&<nav className="nx-side"><div className="nx-bar"/><div className="nx-col">
      {NX_NAV.map(n=>(<div key={n.k} className="nx-navitem">
        <button className={"nx-tile"+(active===n.k?" on":"")} onClick={()=>onNav(n.k)} title={n.l}>{n.icon}</button>
        <div className="nx-lbl">{n.l}</div>
      </div>))}
    </div></nav>}
    {/* Quiz 탭은 노트북·작은 화면에서도 가로 스크롤 없이 맞춰지도록 최소 너비를 풀어 둔다 */}
    <main className={"nx-main"+(bare?" bare":"")+(active==="quiz"?" fluid":"")}>
      {/* 회사 로고 (흰색 원본 그대로 — 밝은 배경에서 보이도록 진회색 배지 위에, 2026-12-18) */}
      <div className="nx-topline"><span className="nx-brand"><span className="nx-logo"><img src={`${process.env.PUBLIC_URL||""}/brand/bimatrix-logo-white.png`} alt="BI MATRIX"/></span>·&nbsp;입퇴사 관리 인사이트</span><div className="nx-topright">{right}</div></div>
      {children}
    </main>
  </div>);
}
function NxHead({chip,title,capT,cap,children}){
  return(<div className="nx-head">
    <div><span className="nx-chip">{chip}</span><h1 className="nx-h1">{title}</h1>
      <div className="nx-cap"><div className="t">{capT}</div><p>{cap}</p></div></div>
    {children}
  </div>);
}
function NxCard({icon,bg,n,l,hint,color,onClick}){
  return(<div className={"nx-card"+(onClick?" click":"")} onClick={onClick}>
    {onClick&&<span className="nx-go">›</span>}
    <div className="nx-ic" style={{background:bg}}>{icon}</div>
    <div className="nx-n" style={color?{color}:undefined}>{n}</div><div className="nx-l">{l}</div>
    {hint&&<div className="nx-h">{hint}</div>}
  </div>);
}
// 명단 창 공용 줄 (완료 명단·통계 명단). 한 번 클릭으로 상세 (dbl 을 주면 더블클릭 — 2026-12-18 부터 쓰는 곳 없음)
function NxPeople({rows,isOff,pctOf,onOpen,dbl,empty="해당하는 인원이 없습니다."}){
  const cols=pctOf?"90px 1fr 1.5fr .8fr 1.1fr 70px":"90px 1fr 1.5fr .8fr 1.1fr";
  const g={display:"grid",gridTemplateColumns:cols,columnGap:8,alignItems:"center"};
  return(<div>
    <div className="nx-thead" style={{...g,padding:"6px 24px 8px 18px"}}>
      {["사번","성명","부서","직급",isOff?"퇴사일":"입사일",...(pctOf?["완료율"]:[])].map(h=><span key={h}>{h}</span>)}
    </div>
    <div className="nx-mlist">
      {rows.map(e=>(<div key={e.id} className="nx-row sm" style={g}
        onClick={dbl?undefined:()=>onOpen(e)} onDoubleClick={dbl?()=>onOpen(e):undefined}>
        <div className="id">{e.empId||"-"}</div><div className="nm">{e.name}</div><div>{e.department}</div><div>{e.position}</div>
        <div>{isOff?e.leaveDate:e.joinDate}</div>
        {pctOf&&<div style={{fontWeight:800,color:pctOf(e)===100?"#22b07d":"#f5a623"}}>{pctOf(e)}%</div>}
      </div>))}
      {rows.length===0&&<div className="nx-empty">{empty}</div>}
    </div>
  </div>);
}

// 기간 고르기 (달력, 2026-12-02): 알약 버튼을 누르면 달력이 열리고 시작일·종료일을 각각 고른다.
// 값은 "YYYY-MM-DD" 또는 ""(안 고름). 날짜를 누르는 즉시 onChange(from,to) 로 알린다.
function NxDateRange({label,from,to,onChange}){
  const [open,setOpen]=useState(false);
  const [field,setField]=useState("from");   // 다음에 누르는 날짜가 들어갈 칸
  const [ym,setYm]=useState(()=>{const d=new Date();return {y:d.getFullYear(),m:d.getMonth()};});
  const [leftAlign,setLeftAlign]=useState(false);
  const ref=useRef(null);
  useEffect(()=>{
    if(!open)return;
    const onDown=e=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false);};  // 바깥을 누르면 닫힌다
    const onKey=e=>{if(e.key==="Escape")setOpen(false);};
    document.addEventListener("mousedown",onDown); document.addEventListener("keydown",onKey);
    return()=>{document.removeEventListener("mousedown",onDown);document.removeEventListener("keydown",onKey);};
  },[open]);
  const pad=n=>String(n).padStart(2,"0");
  const iso=(y,m,d)=>`${y}-${pad(m+1)}-${pad(d)}`;
  const now=new Date(), today=iso(now.getFullYear(),now.getMonth(),now.getDate());
  function toggle(){
    if(!open){
      const base=from||to||today;             // 고른 날짜가 있으면 그 달부터 보여 준다
      setYm({y:parseInt(base.slice(0,4),10),m:parseInt(base.slice(5,7),10)-1});
      setField(from&&!to?"to":"from");
      const r=ref.current?ref.current.getBoundingClientRect():null;
      setLeftAlign(!!r&&r.right-324<130);     // 왼쪽에 자리가 없으면(사이드바에 가려지면) 왼쪽 맞춤으로 연다
    }
    setOpen(o=>!o);
  }
  function pick(d){
    if(field==="from"){onChange(d,to&&to<d?"":to); setField("to");}
    else if(from&&d<from)onChange(d,from);    // 종료일을 시작일보다 앞 날짜로 고르면 둘을 맞바꾼다
    else onChange(from,d);
  }
  const move=n=>setYm(p=>{const d=new Date(p.y,p.m+n,1);return {y:d.getFullYear(),m:d.getMonth()};});
  const lead=new Date(ym.y,ym.m,1).getDay(), last=new Date(ym.y,ym.m+1,0).getDate();
  const cells=[...Array(lead).fill(0),...Array.from({length:last},(_,i)=>i+1)];
  const active=!!(from||to);
  const short=v=>v?v.slice(2).replace(/-/g,"."):"";
  return(<span className={"nx-selw nx-datew"+(active?" act":"")} ref={ref}>
    <button type="button" className="nx-sel nx-datebtn" onClick={toggle} aria-haspopup="dialog" aria-expanded={open}
      title={active?`${label} ${from||"처음"} ~ ${to||"끝"}`:`${label} 기간 고르기`}>
      {active?`${short(from)} ~ ${short(to)}`.trim():label}
    </button>
    {active&&<button type="button" className="nx-dclr" title={`${label} 초기화`} onClick={()=>{onChange("","");setField("from");}}>✕</button>}
    {open&&(<div className="nx-cal" style={leftAlign?{left:0,right:"auto"}:undefined} role="dialog" aria-label={`${label} 기간 선택`}>
      <div className="nx-cal-f">
        <button type="button" className={(field==="from"?"on":"")+(from?"":" none")} onClick={()=>setField("from")}><small>시작일</small>{from||"날짜 선택"}</button>
        <button type="button" className={(field==="to"?"on":"")+(to?"":" none")} onClick={()=>setField("to")}><small>종료일</small>{to||"날짜 선택"}</button>
      </div>
      <div className="nx-cal-h">
        <button type="button" onClick={()=>move(-1)} aria-label="이전 달">‹</button>
        <b>{ym.y}년 {ym.m+1}월</b>
        <button type="button" onClick={()=>move(1)} aria-label="다음 달">›</button>
      </div>
      <div className="nx-cal-g">
        {["일","월","화","수","목","금","토"].map(w=><span key={w} className="w">{w}</span>)}
        {cells.map((c,i)=>{
          if(!c)return <span key={"e"+i}/>;
          const d=iso(ym.y,ym.m,c);
          const edge=d===from||d===to, mid=!!from&&!!to&&d>from&&d<to;
          return(<button type="button" key={d} data-date={d} className={"d"+(edge?" edge":"")+(mid?" mid":"")+(d===today?" today":"")} onClick={()=>pick(d)}>{c}</button>);
        })}
      </div>
      <div className="nx-cal-b">
        <button type="button" className="nx-btn d" onClick={()=>{onChange("","");setField("from");}}>초기화</button>
        <button type="button" className="nx-btn p" onClick={()=>setOpen(false)}>닫기</button>
      </div>
    </div>)}
  </span>);
}

// ── 직급에 따라 기본 명단에 덧붙는 항목 (2026-12-08) ──
// 기본 명단(checklist_template)을 따르는 사람에게만 덧붙인다. 개인 명단(emp_tpl_)이 있는 사람은 그 명단이 그대로 쓰인다
// (그래서 한 사람에게서만 이 항목을 빼면 다시 생기지 않는다. 항목 id 는 고정 — 바꾸면 체크 기록이 끊긴다).
const TPL_EXTRAS=[
  {from:"2026-12-07",positions:["사원"],catId:"id_1781082874308_q2eor",catName:"입사 후(관리자용)",
   item:{id:"id_pos_sawon_sme_tax",label:"중소기업 소득세 감면 신청"}},
];
function tplFor(emp,base){
  if(!emp||!Array.isArray(base))return base;
  const pos=(emp.position||"").trim(), join=emp.joinDate||"";
  let out=base;
  TPL_EXTRAS.forEach(x=>{
    if(!x.positions.includes(pos)||join<x.from)return;
    if(out.some(c=>c.items.some(i=>i.id===x.item.id)))return;
    const cat=out.find(c=>c.id===x.catId)||out.find(c=>c.category===x.catName);
    if(!cat)return;
    out=out.map(c=>c===cat?{...c,items:[...c.items,{...x.item}]}:c);
  });
  return out;
}

// ── OJT 퀴즈 완료 (2026-12-18) ──
// 입사자가 OJT 퀴즈(onboarding.bimatrix.co.kr/quiz.html)를 내면 '입사 후(입사자용)'의 이 항목이 자동으로 체크된다.
// 자동 체크는 quiz_done_for_checklist() (누가 냈는지만, 누구나), 상세 화면 점수는 quiz_scores_for_checklist() — 2026-12-18부터
// 인사팀 관리자가 Quiz 탭에서 로그인했을 때만 받는다 (quizApi.js · HR\온보딩 퀴즈\Supabase_Quiz관리.sql).
// 함수가 없거나 통신이 실패하면 점수·자동 체크 없이 그대로 동작한다.
// 항목 id 는 고정 — 바꾸면 자동 체크가 끊긴다. 2026-07-13(첫 퀴즈 응답) 이후 입사자 명단에만 넣었다.
const OJT_QUIZ_ITEM_ID="ojt_quiz_done";
const hasItem=(tpl,id)=>Array.isArray(tpl)&&tpl.some(c=>(c.items||[]).some(i=>i.id===id));
const fmtDay=iso=>{if(!iso)return"";const d=new Date(iso);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;};

// ── 체크리스트 일괄 처리 (2026-12-02) ──
// 줄 바깥 왼쪽의 검은 '네모' = 일괄 처리할 항목 고르기, 줄 안의 파란 '동그라미' = 완료 표시. 둘이 헷갈리지 않게 모양·자리·색을 다르게 했다.
// 고른 목록은 화면에만 있는 값이라 저장하지 않는다 (지워진 항목은 자동으로 빠진다).
function usePicks(allIds){
  const [picked,setPicked]=useState({});
  const ids=allIds.filter(id=>picked[id]);
  const all=allIds.length>0&&ids.length===allIds.length;
  const toggle=id=>setPicked(p=>{const n={...p};if(n[id])delete n[id];else n[id]=true;return n;});
  const toggleAll=()=>setPicked(all?{}:Object.fromEntries(allIds.map(id=>[id,true])));
  const clear=()=>setPicked({});
  return {picked,ids,all,some:ids.length>0&&!all,toggle,toggleAll,clear};
}
// ── 카테고리 자동 접힘 (2026-12-09) ──
// 카테고리 안 항목이 전부 완료되면 제목 줄만 남기고 접는다. 미완료가 생기면(완료 취소·새 항목 추가·되살리기) 저절로 펼친다.
// 제목 옆 화살표(접힘 ▼ / 펼침 ▲)로 손으로도 접고 펼 수 있다. 완료 여부가 '바뀌는 순간'에만 자동으로 움직이므로,
// 손으로 펼쳐 둔 완료 카테고리가 다른 조작 때문에 다시 접히지는 않는다. 접힘 상태는 화면에만 있는 값이라 저장하지 않는다.
function useCatFold(tpl,checks){
  const doneNow=Object.fromEntries(tpl.map(c=>[c.id,c.items.length>0&&c.items.every(i=>checks[i.id])]));
  const [st,setSt]=useState(()=>({done:doneNow,fold:doneNow}));
  const fold={}; let changed=false;
  tpl.forEach(c=>{
    if(st.done[c.id]!==doneNow[c.id]){fold[c.id]=doneNow[c.id];changed=true;}
    else fold[c.id]=!!st.fold[c.id];
  });
  if(changed)setSt({done:doneNow,fold});
  const toggle=id=>setSt(s=>({...s,fold:{...s.fold,[id]:!s.fold[id]}}));
  return {folded:id=>!!fold[id],toggle};
}
function NxFold({folded,onClick}){
  const t=folded?"하위 항목 펼치기":"하위 항목 접기";
  return(<button type="button" className="nx-fold" aria-expanded={folded?"false":"true"} title={t} aria-label={t}
    onClick={e=>{e.stopPropagation();onClick();}}>{folded?"▼":"▲"}</button>);
}
// 카테고리 완료 건수 — 전부 끝나면 초록 글씨로 '6/6 완료' (자리·크기는 전과 같다)
function NxCatCount({done,total}){
  const all=total>0&&done===total;
  return <span className={"nx-catcount"+(all?" all":"")}>{done}/{total}{all?" 완료":""}</span>;
}
function NxPick({on,some,onClick,title}){
  return(<button type="button" className={"nx-pick"+(on?" on":some?" some":"")} role="checkbox" aria-checked={on?"true":some?"mixed":"false"}
    title={title} aria-label={title} onClick={e=>{e.stopPropagation();onClick();}}/>);
}
function NxPickHead({picks,total}){
  const label=picks.all?"전체 선택 해제":"전체 선택";
  return(<div className="nx-pickhead">
    <NxPick on={picks.all} some={picks.some} onClick={picks.toggleAll} title={label}/>
    <span className="lab" onClick={picks.toggleAll}>{label}</span>
    {picks.ids.length>0&&<span className="cnt">{picks.ids.length}/{total}개 선택</span>}
    <span className="legend"><i className="sq"/>네모 = 일괄 처리할 항목 선택<i className="ci"/>동그라미 = 완료 표시</span>
  </div>);
}
// 하나 이상 고르면 화면 아래쪽에 뜨는 일괄 처리 막대 (고른 항목이 없으면 아예 안 보인다)
function NxBulkBar({count,onSet,onRename,onDelete,onClear}){
  if(!count)return null;
  return(<div className="nx-bulk" role="toolbar" aria-label="일괄 처리">
    <span className="cnt"><b>{count}</b>개 선택</span>
    <button type="button" className="done" onClick={()=>onSet(true)}>완료로 변경</button>
    <button type="button" className="undone" onClick={()=>onSet(false)}>미완료로 변경</button>
    {onRename&&<button type="button" className="ren" onClick={onRename}>이름 변경</button>}
    {onDelete&&<button type="button" className="del" onClick={onDelete}>삭제</button>}
    <button type="button" className="clear" onClick={onClear}>선택 해제</button>
  </div>);
}
// 고른 항목의 이름을 한 창에서 한꺼번에 고친다 (2026-12-08). 바뀐 것만 {항목id:새 이름} 으로 돌려준다
function NxBulkRename({items,who,onSave,onClose}){
  const [vals,setVals]=useState(()=>Object.fromEntries(items.map(i=>[i.id,i.label])));
  const changed=items.filter(i=>(vals[i.id]||"").trim()!==i.label);
  function apply(){
    if(items.some(i=>!(vals[i.id]||"").trim())){toast("비어 있는 항목명이 있습니다.","warning");return;}
    if(!changed.length){toast("바뀐 이름이 없습니다.","info");return;}
    onSave(Object.fromEntries(changed.map(i=>[i.id,vals[i.id].trim()])));
  }
  return(<Modal title={`항목 이름 변경 — ${items.length}개`} onClose={onClose} width={560}>
    {who&&<div style={{background:"#f0f8ff",border:"1px solid #2b8cff20",borderRadius:8,padding:"9px 13px",fontSize:12,color:"#2b8cff",marginBottom:14}}>
      ℹ️ 이 변경은 <strong>{who}</strong> 님 명단에만 적용됩니다. 이름만 바뀌고 체크·메모·첨부·기한은 그대로입니다.
    </div>}
    <div style={{maxHeight:"50vh",overflowY:"auto",paddingRight:4,marginBottom:14}}>
      {items.map((i,n)=>{
        const 바뀜=(vals[i.id]||"").trim()!==i.label;
        return(<div key={i.id} style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
          <span style={{fontSize:12,fontWeight:700,color:"#9aa3b5",minWidth:22,textAlign:"right"}}>{n+1}</span>
          <FI value={vals[i.id]} autoFocus={n===0} onChange={e=>setVals(p=>({...p,[i.id]:e.target.value}))}
            onKeyDown={e=>e.key==="Enter"&&apply()} placeholder={i.label}
            style={{flex:1,padding:"9px 14px",...(바뀜?{background:"#f2f8ff"}:{})}}/>
          {i.catName&&<Badge text={i.catName} color={i.catColor||"#8a94ab"}/>}
        </div>);
      })}
    </div>
    <div style={{display:"flex",gap:10}}>
      <PBtn onClick={apply} style={{flex:1}}>{changed.length?`${changed.length}개 이름 저장`:"저장"}</PBtn>
      <OBtn onClick={onClose} style={{flex:1}}>취소</OBtn>
    </div>
  </Modal>);
}
// 고른 항목만 완료/미완료로 바꾼 새 체크 기록을 만든다. 이미 그 상태인 항목과 고르지 않은 항목은 건드리지 않는다
function bulkChecks(checks,ids,val){
  const next={...checks}; let n=0;
  ids.forEach(id=>{if(!!next[id]!==val){next[id]=val;n++;}});
  const word=val?"완료":"미완료";
  const msg=n?`${n}개 항목을 ${word}로 바꿨습니다.${ids.length>n?` (${ids.length-n}개는 이미 ${word})`:""}`:`고른 ${ids.length}개 항목은 이미 ${word} 상태입니다.`;
  return {next,n,msg};
}

// ── UI primitives ──
function ProgressRing({pct,size=64,stroke=6,color="#2b8cff",textColor="#151c2e",trackColor="#e8ecf0"}){
  const r=(size-stroke)/2,circ=2*Math.PI*r,off=circ-(pct/100)*circ;
  return(<svg width={size} height={size} style={{transform:"rotate(-90deg)"}}>
    <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={trackColor} strokeWidth={stroke}/>
    <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeDasharray={circ} strokeDashoffset={off} style={{transition:"stroke-dashoffset .6s ease"}} strokeLinecap="round"/>
    <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" style={{fontSize:size*.24,fontWeight:700,fill:textColor,fontFamily:"'Pretendard',sans-serif",transform:"rotate(90deg)",transformOrigin:"center"}}>{pct}%</text>
  </svg>);
}
function Badge({text,color}){
  return <span style={{background:color+"18",color,border:`1px solid ${color}40`,padding:"2px 9px",borderRadius:99,fontSize:11,fontWeight:700,letterSpacing:".3px",whiteSpace:"nowrap"}}>{text}</span>;
}
function FI({value,onChange,placeholder="",type="text",style={},onKeyDown,autoFocus}){
  const [f,setF]=useState(false);
  return <input autoFocus={autoFocus} type={type} value={value} onChange={onChange} placeholder={placeholder} onKeyDown={onKeyDown}
    style={{width:"100%",padding:"11px 16px",borderRadius:16,border:`1.5px solid ${f?"#2b8cff":"#e3e9f2"}`,fontSize:14,outline:"none",boxSizing:"border-box",transition:"border .2s",fontFamily:"inherit",...style}}
    onFocus={()=>setF(true)} onBlur={()=>setF(false)}/>;
}
function Field({label,children}){return <div style={{marginBottom:14}}><label style={{fontSize:12,fontWeight:700,color:"#66718c",display:"block",marginBottom:5,letterSpacing:".4px"}}>{label}</label>{children}</div>;}
function Modal({title,onClose,children,width=480,titleColor="#151c2e"}){
  return createPortal(<div style={{position:"fixed",inset:0,background:"rgba(40,50,70,.28)",backdropFilter:"blur(6px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:400,padding:16,fontFamily:"'Pretendard','Malgun Gothic',sans-serif"}} onClick={onClose}>
    <div style={{background:"linear-gradient(180deg,rgba(255,255,255,.97),rgba(246,248,251,.96))",border:"2px solid #fff",borderRadius:34,padding:"28px 28px 30px",width,maxWidth:"94vw",maxHeight:"90vh",overflowY:"auto",boxShadow:"0 30px 80px rgba(30,50,90,.28)"}} onClick={e=>e.stopPropagation()}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:20}}>
        <h3 style={{fontWeight:800,fontSize:20,color:titleColor,margin:0,letterSpacing:"-.02em"}}>{title}</h3>
        <button onClick={onClose} style={{background:"#303236",border:"none",borderRadius:"50%",width:36,height:36,flexShrink:0,cursor:"pointer",fontSize:14,color:"#fff"}}>✕</button>
      </div>
      {children}
    </div>
  </div>,document.body);
}
function ConfirmDialog({message,onYes,onNo,yesColor="#e5484d",yesLabel="Yes, 삭제",noLabel="No"}){
  return createPortal(<div style={{position:"fixed",inset:0,background:"rgba(40,50,70,.32)",backdropFilter:"blur(6px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:500,padding:16,fontFamily:"'Pretendard','Malgun Gothic',sans-serif"}}>
    <div style={{background:"#fff",border:"2px solid #fff",borderRadius:30,padding:"32px 28px",width:380,maxWidth:"92vw",boxShadow:"0 30px 80px rgba(30,50,90,.28)"}}>
      <div style={{fontSize:22,textAlign:"center",marginBottom:14}}>⚠️</div>
      <p style={{fontSize:15,fontWeight:600,color:"#151c2e",textAlign:"center",lineHeight:1.6,margin:"0 0 24px"}}>{message}</p>
      <div style={{display:"flex",gap:10}}>
        <button onClick={onYes} style={{flex:1,background:yesColor,color:"#fff",border:"none",borderRadius:99,padding:"13px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>{yesLabel}</button>
        <button onClick={onNo} style={{flex:1,background:"transparent",color:"#66718c",border:"1.5px solid #e3e9f2",borderRadius:99,padding:"13px",fontSize:14,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}}>{noLabel}</button>
      </div>
    </div>
  </div>,document.body);
}
function SBtn({children,onClick,bg="#f0f4fa",color="#2b8cff",hoverBg,style={},title=""}){
  const [hov,setHov]=useState(false);
  return <button onClick={onClick} title={title}
    onMouseEnter={()=>setHov(true)} onMouseLeave={()=>setHov(false)}
    style={{background:hov&&hoverBg?hoverBg:bg,color,border:"none",borderRadius:99,padding:"5px 11px",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit",transition:"background .15s,opacity .15s",opacity:hov?0.85:1,...style}}>{children}</button>;
}
function PBtn({children,onClick,color="#2b8cff",disabled=false,style={}}){
  return <button onClick={disabled?undefined:onClick} disabled={disabled} style={{background:color,color:"#fff",border:"none",borderRadius:99,padding:"12px 18px",fontSize:14,fontWeight:700,cursor:disabled?"not-allowed":"pointer",opacity:disabled?.5:1,fontFamily:"inherit",...style}}>{children}</button>;
}
function OBtn({children,onClick,color="#66718c",style={}}){
  return <button onClick={onClick} style={{background:"transparent",color,border:`1.5px solid ${color}`,borderRadius:99,padding:"11px 18px",fontSize:14,fontWeight:600,cursor:"pointer",fontFamily:"inherit",...style}}>{children}</button>;
}
function IBtn({icon,label,onClick,active=false,disabled=false,color="#2b8cff"}){
  const [h,setH]=useState(false);
  return(<button onClick={disabled?undefined:onClick} title={label} onMouseEnter={()=>setH(true)} onMouseLeave={()=>setH(false)}
    style={{display:"flex",flexDirection:"column",alignItems:"center",gap:2,background:active?"#e8f0ff":h&&!disabled?"#f0f4fa":"transparent",
      border:`1.5px solid ${active?color:"transparent"}`,borderRadius:14,padding:"5px 9px",cursor:disabled?"not-allowed":"pointer",
      opacity:disabled?.35:1,transition:"all .15s",minWidth:46,fontFamily:"inherit"}}>
    <span style={{fontSize:16,lineHeight:1}}>{icon}</span>
    <span style={{fontSize:9,fontWeight:700,color:active?color:"#66718c",letterSpacing:".2px",whiteSpace:"nowrap"}}>{label}</span>
  </button>);
}

// ─────────────────────────────────────────────────────────
// USER HOME
// ─────────────────────────────────────────────────────────
function UserHome({onLogin}){
  const [type,setType]=useState(null); // null | "onboarding" | "offboarding"
  const [name,setName]=useState("");
  const [empId,setEmpId]=useState("");
  const [date,setDate]=useState("");
  const [loading,setLoading]=useState(false);
  const [err,setErr]=useState("");
  const [blockedEmp,setBlockedEmp]=useState(null);
  const [reloginReason,setReloginReason]=useState("");
  const [reloginSent,setReloginSent]=useState(false);

  async function submit(){
    if(!name.trim()||!empId.trim()||!date){setErr("모든 항목을 입력해주세요.");return;}
    setLoading(true); setErr("");
    if(type==="onboarding"){
      const emps=(await load("employees",true))||[];
      const emp=emps.find(e=>e.name.trim()===name.trim()&&e.empId===empId.trim()&&e.joinDate===date);
      if(!emp){setErr("등록된 입사자 정보를 찾을 수 없습니다. 인사팀에 문의해주세요.");setLoading(false);return;}
      const survey=await load(`survey_on_${emp.id}`,true);
      if(survey&&!survey.reloginApproved){
        // check if already has a pending request
        const allReqs=(await load("relogin_requests",true))||[];
        const hasPending=allReqs.some(r=>r.empId===emp.id&&r.status==="pending");
        setBlockedEmp({...emp,surveyKey:`survey_on_${emp.id}`});
        setReloginSent(hasPending);
        setLoading(false);return;
      }
      onLogin(emp);
    } else {
      const emps=(await load("offboarding_employees",true))||[];
      const emp=emps.find(e=>e.name.trim()===name.trim()&&e.empId===empId.trim()&&e.leaveDate===date);
      if(!emp){setErr("등록된 퇴사자 정보를 찾을 수 없습니다. 인사팀에 문의해주세요.");setLoading(false);return;}
      const survey=await load(`survey_off_${emp.id}`,true);
      if(survey&&!survey.reloginApproved){
        const allReqs=(await load("relogin_requests",true))||[];
        const hasPending=allReqs.some(r=>r.empId===emp.id&&r.status==="pending");
        setBlockedEmp({...emp,offboarding:true,surveyKey:`survey_off_${emp.id}`});
        setReloginSent(hasPending);
        setLoading(false);return;
      }
      onLogin({...emp,offboarding:true});
    }
    setLoading(false);
  }

  async function submitReloginRequest(){
    if(!reloginReason.trim()){toast("재로그인 사유를 입력해주세요.","warning");return;}
    const req={id:uid(),empId:blockedEmp.id,empName:blockedEmp.name,department:blockedEmp.department,
      position:blockedEmp.position,type:blockedEmp.offboarding?"off":"on",
      surveyKey:blockedEmp.surveyKey,reason:reloginReason.trim(),
      status:"pending",createdAt:new Date().toISOString()};
    const all=(await load("relogin_requests",true))||[];
    await save("relogin_requests",[...all,req],true);
    setReloginSent(true); setReloginReason("");
    toast("재로그인 요청이 인사기획팀에 전달되었습니다.","success");
  }

  if(blockedEmp) return(
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Pretendard',sans-serif",position:"relative",padding:"16px",background:"radial-gradient(1000px 480px at 85% -10%,#d5e8ff 0%,transparent 60%),radial-gradient(900px 420px at -10% 0%,#dbf1ff 0%,transparent 55%),#f2f5fb"}}>
      <div style={{background:"#fff",borderRadius:28,boxShadow:"0 8px 48px rgba(37,99,235,.13)",padding:"40px 32px",width:"100%",maxWidth:420,position:"relative",zIndex:1}}>
        <div style={{textAlign:"center",marginBottom:24}}>
          <div style={{width:64,height:64,background:"linear-gradient(135deg,#2b8cff,#38bdf8)",borderRadius:18,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px",fontSize:28}}>✅</div>
          <div style={{fontSize:11,fontWeight:700,letterSpacing:"3px",color:"#38bdf8",marginBottom:8}}>BI MATRIX</div>
          <h2 style={{fontSize:18,fontWeight:800,color:"#151c2e",margin:"0 0 10px",lineHeight:1.5}}>모든 온보딩 체크리스트가<br/>완료되었습니다.</h2>
          <p style={{fontSize:13,color:"#66718c",lineHeight:1.7,margin:0}}>접속이 필요한 경우,<br/>인사기획팀에 문의주세요.</p>
        </div>
        <div style={{borderTop:"1px solid #f0f0f8",paddingTop:20}}>
          {reloginSent?(
            <div style={{background:"#f0f8ff",border:"1px solid #2b8cff30",borderRadius:12,padding:"16px",textAlign:"center"}}>
              <div style={{fontSize:20,marginBottom:8}}>📬</div>
              <div style={{fontWeight:700,fontSize:14,color:"#2b8cff",marginBottom:4}}>재로그인 요청이 접수되었습니다</div>
              <div style={{fontSize:12,color:"#66718c",lineHeight:1.6}}>인사기획팀 승인 후 접속 가능합니다.</div>
            </div>
          ):(
            <>
              <div style={{fontSize:13,fontWeight:700,color:"#151c2e",marginBottom:8}}>🔓 재로그인 요청</div>
              <textarea value={reloginReason} onChange={e=>setReloginReason(e.target.value)}
                placeholder="재접속이 필요한 사유를 입력해주세요." rows={3}
                style={{width:"100%",padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",resize:"none",fontFamily:"inherit",boxSizing:"border-box",lineHeight:1.6,marginBottom:10}}/>
              <button onClick={submitReloginRequest}
                style={{width:"100%",padding:"13px",borderRadius:14,border:"none",background:"linear-gradient(135deg,#2b8cff,#38bdf8)",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit",marginBottom:10}}>
                재로그인 요청 보내기
              </button>
            </>
          )}
          <button onClick={()=>{setBlockedEmp(null);setType(null);setName("");setEmpId("");setDate("");setErr("");setReloginReason("");setReloginSent(false);}}
            style={{width:"100%",padding:"12px",borderRadius:14,border:"1.5px solid #e2e4f0",background:"#fff",color:"#6b6b8a",fontSize:13,fontWeight:600,cursor:"pointer",fontFamily:"inherit",transition:"background .15s"}}
            onMouseEnter={e=>e.currentTarget.style.background="#f5f5fa"}
            onMouseLeave={e=>e.currentTarget.style.background="#fff"}>← 처음으로</button>
        </div>
      </div>
    </div>
  );

  const BG = (
    <div style={{position:"fixed",inset:0,background:"radial-gradient(1000px 480px at 85% -10%,#d5e8ff 0%,transparent 60%),radial-gradient(900px 420px at -10% 0%,#dbf1ff 0%,transparent 55%),#f2f5fb",zIndex:0}}>
      <div style={{position:"absolute",top:32,left:32,width:72,height:72,borderRadius:18,background:"rgba(130,100,255,.18)"}}/>
      <div style={{position:"absolute",top:28,right:36,width:60,height:60,borderRadius:16,background:"rgba(100,200,190,.18)"}}/>
      <div style={{position:"absolute",bottom:36,left:40,width:52,height:52,borderRadius:14,background:"rgba(255,120,120,.18)"}}/>
      <div style={{position:"absolute",bottom:30,right:32,width:64,height:64,borderRadius:18,background:"rgba(140,100,255,.18)"}}/>
    </div>
  );

  const wrap = children => (
    <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Pretendard',sans-serif",position:"relative",padding:"16px"}}>
      {BG}
      <div style={{background:"#fff",borderRadius:28,boxShadow:"0 8px 48px rgba(37,99,235,.13)",padding:"clamp(28px,5vw,44px) clamp(20px,5vw,40px) 32px",width:"100%",maxWidth:400,position:"relative",zIndex:1,boxSizing:"border-box"}}>
        <div style={{textAlign:"center",marginBottom:28}}>
          <div style={{width:56,height:56,background:"linear-gradient(135deg,#38bdf8,#38bdf8)",borderRadius:16,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 14px",fontSize:26}}>📋</div>
          <div style={{fontSize:11,fontWeight:700,letterSpacing:"3px",color:"#38bdf8",marginBottom:6}}>BI MATRIX</div>
          <h1 style={{fontSize:22,fontWeight:800,color:"#151c2e",margin:"0 0 6px",letterSpacing:"-.3px"}}>입퇴사 관리 인사이트</h1>
          <p style={{color:"#9090aa",fontSize:13,margin:0}}>아래 유형을 선택하세요</p>
        </div>
        {children}
      </div>
    </div>
  );

  if(!type) return wrap(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      <div style={{display:"flex",gap:14,flexWrap:"wrap"}}>
        {[{key:"onboarding",label:"입사자",sub:"온보딩 체크리스트",grad:"linear-gradient(135deg,#2b8cff,#38bdf8)",
            icon:<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10,17 15,12 10,7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>},
          {key:"offboarding",label:"퇴사자",sub:"오프보딩 체크리스트",grad:"linear-gradient(135deg,#e84c8b,#e5484d)",
            icon:<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16,17 21,12 16,7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>}
          ].map(t=>(
          <button key={t.key} onClick={()=>setType(t.key)}
            style={{flex:"1 1 120px",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:8,
              padding:"24px 12px",borderRadius:20,border:"none",background:t.grad,
              cursor:"pointer",fontFamily:"inherit",transition:"transform .18s, box-shadow .18s",
              boxShadow:"0 4px 18px rgba(37,99,235,.22)"}}
            onMouseEnter={e=>{e.currentTarget.style.transform="translateY(-3px)";e.currentTarget.style.boxShadow="0 8px 28px rgba(37,99,235,.32)";}}
            onMouseLeave={e=>{e.currentTarget.style.transform="translateY(0)";e.currentTarget.style.boxShadow="0 4px 18px rgba(37,99,235,.22)";}}>
            {t.icon}
            <span style={{fontWeight:800,fontSize:17,color:"#fff"}}>{t.label}</span>
            <span style={{fontSize:11,color:"rgba(255,255,255,.8)",fontWeight:500}}>{t.sub}</span>
          </button>
        ))}
      </div>
      <button onClick={()=>onLogin({adminMode:true})}
        style={{width:"100%",padding:"13px",borderRadius:14,border:"1.5px solid #e2e4f0",background:"#fff",
          color:"#6b6b8a",fontSize:14,fontWeight:600,cursor:"pointer",fontFamily:"inherit",
          transition:"background .15s"}}
        onMouseEnter={e=>e.currentTarget.style.background="#f5f5fa"}
        onMouseLeave={e=>e.currentTarget.style.background="#fff"}>
        🔐 관리자 로그인
      </button>
    </div>
  );

  const isOn=type==="onboarding";
  const accentGrad=isOn?"linear-gradient(135deg,#2b8cff,#38bdf8)":"linear-gradient(135deg,#e84c8b,#e5484d)";
  const accentColor=isOn?"#2b8cff":"#e5484d";
  return wrap(
    <div style={{display:"flex",flexDirection:"column",gap:13}}>
      <button onClick={()=>{setType(null);setErr("");}} style={{background:"none",border:"none",color:"#9090aa",fontSize:13,cursor:"pointer",fontFamily:"inherit",fontWeight:600,textAlign:"left",marginBottom:2,padding:0}}>← 유형 선택으로</button>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:2}}>
        <span style={{fontSize:18}}>{isOn?"🧑‍💼":"👋"}</span>
        <span style={{fontWeight:800,fontSize:15,color:accentColor}}>{isOn?"입사자":"퇴사자"} 체크리스트</span>
      </div>
      <Field label="성명"><FI value={name} onChange={e=>setName(e.target.value)} placeholder="홍길동" onKeyDown={e=>e.key==="Enter"&&submit()}/></Field>
      <Field label="사번"><FI value={empId} onChange={e=>setEmpId(e.target.value)} placeholder="예: EMP001" onKeyDown={e=>e.key==="Enter"&&submit()}/></Field>
      <Field label={isOn?"입사일":"퇴사일"}><FI type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field>
      {err&&<p style={{color:"#e5484d",fontSize:13,margin:0,background:"#fff0f0",padding:"8px 12px",borderRadius:8}}>{err}</p>}
      <button onClick={submit} disabled={loading}
        style={{width:"100%",padding:"14px",borderRadius:14,border:"none",background:accentGrad,
          color:"#fff",fontSize:14,fontWeight:700,cursor:loading?"not-allowed":"pointer",
          fontFamily:"inherit",opacity:loading?.6:1,boxShadow:"0 4px 14px rgba(37,99,235,.25)"}}>
        {loading?"확인 중...":"체크리스트 열기 →"}
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// USER CHECKLIST
// ─────────────────────────────────────────────────────────
function UserChecklist({employee,onBack}){
  const [checks,setChecks]=useState({});
  const [tpl,setTpl]=useState([]);
  const [itemOverrides,setItemOverrides]=useState({});
  const [notes,setNotes]=useState({});
  const [extReqs,setExtReqs]=useState([]);
  const [loading,setLoading]=useState(true);
  const [extModal,setExtModal]=useState(null);
  const [extDays,setExtDays]=useState("");
  const [extReason,setExtReason]=useState("");
  // Panel state: null = closed, "all" | "pending" | "approved" = open with filter
  const [extPanel,setExtPanel]=useState(null);
  const [showSurvey,setShowSurvey]=useState(false);
  const [surveyDone,setSurveyDone]=useState(false);
  const [prevSurvey,setPrevSurvey]=useState(null);
  useEffect(()=>{
    Promise.all([
      load(`checks_${employee.id}`,true), load("checklist_template",true),
      load(`item_overrides_${employee.id}`,true), load(`item_notes_${employee.id}`,true),
      load(`ext_requests_${employee.id}`,true), load(`survey_on_${employee.id}`,true),
      load(`emp_tpl_${employee.id}`,true),
    ]).then(([c,t,ov,n,er,sv,pt])=>{
      // 개인 명단이 있으면 그것을 먼저 쓴다 (인사팀이 이 사람 항목을 지웠을 수 있다)
      setChecks(c||{}); setTpl(pt||tplFor(employee,t||DEFAULT_TEMPLATE)); setItemOverrides(ov||{}); setNotes(n||{}); setExtReqs(er||[]);
      if(sv&&!sv.reloginApproved)setSurveyDone(true);
      if(sv)setPrevSurvey(sv);
      setLoading(false);
    });
  }, [employee.id,employee.position,employee.joinDate]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function toggle(id){
    const next={...checks,[id]:!checks[id]};
    setChecks(next); await save(`checks_${employee.id}`,next,true);
    if(next[id])toast("✅ 항목 완료!","success");
  }

  async function submitExt(){
    const d=parseInt(extDays);
    if(!d||d<=0){toast("연장 일수를 올바르게 입력하세요.","warning");return;}
    if(!extReason.trim()){toast("사유를 입력해주세요.","warning");return;}
    const effDue=getEffDue(extModal.item.id,extModal.catDueDays,itemOverrides);
    const req={id:uid(),itemId:extModal.item.id,itemLabel:extModal.item.label,empId:employee.id,
      empName:employee.name,department:employee.department,currentDue:effDue,requestDays:d,
      reason:extReason.trim(),status:"pending",createdAt:new Date().toISOString()};
    const all=[...extReqs,req]; setExtReqs(all);
    await save(`ext_requests_${employee.id}`,all,true);
    const gl=(await load("ext_requests_all",true))||[];
    await save("ext_requests_all",[...gl,req],true);
    toast("기한 연장 요청이 인사팀에 전달되었습니다.","success");
    setExtModal(null); setExtDays(""); setExtReason("");
  }

  function handleTabClick(key){
    // toggle: same tab closes, different tab switches
    setExtPanel(p=>p===key?null:key);
  }

  const elapsed=daysBetween(employee.joinDate);
  const {done,total,pct}=calcProgress(checks,tpl);
  const cntAll=extReqs.length, cntPending=extReqs.filter(r=>r.status==="pending").length, cntApproved=extReqs.filter(r=>r.status==="approved").length;

  if(loading)return <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Pretendard',sans-serif"}}>불러오는 중...</div>;

 const cntRejected=extReqs.filter(r=>r.status==="rejected").length;
  const EXT_TABS=[
    {key:"all",    icon:"📬", label:"전체",  count:cntAll,    color:"#fff", activeBg:"rgba(255,255,255,.25)"},
    {key:"pending",icon:"⏳", label:"검토중", count:cntPending,color:"#F5A623", activeBg:"rgba(245,166,35,.22)"},
    {key:"approved",icon:"✅",label:"승인됨", count:cntApproved,color:"#27AE60",activeBg:"rgba(39,174,96,.22)"},
    {key:"rejected",icon:"❌",label:"반려됨", count:cntRejected,color:"#e5484d",activeBg:"rgba(232,69,69,.22)"},
  ];

  const filteredReqs = extReqs.slice().reverse().filter(r=>{
    if(extPanel==="all")return true;
    if(extPanel==="pending")return r.status==="pending";
    if(extPanel==="approved")return r.status==="approved";
    if(extPanel==="rejected")return r.status==="rejected";
    return false;
  });

  return(<div style={{minHeight:"100vh",background:"radial-gradient(1000px 480px at 85% -10%,#d5e8ff 0%,transparent 60%),radial-gradient(900px 420px at -10% 0%,#dbf1ff 0%,transparent 55%),#f2f5fb",fontFamily:"'Pretendard',sans-serif"}}>
    {/* Header */}
    <div style={{background:"linear-gradient(135deg,#2b8cff,#38bdf8)",padding:"24px 28px",color:"#fff"}}>
      <div style={{maxWidth:780,margin:"0 auto"}}>
        <button onClick={onBack}
          onMouseEnter={e=>e.currentTarget.style.background="rgba(255,255,255,.25)"}
          onMouseLeave={e=>e.currentTarget.style.background="rgba(255,255,255,.12)"}
          style={{background:"rgba(255,255,255,.12)",border:"none",color:"#fff",padding:"6px 14px",borderRadius:8,fontSize:13,cursor:"pointer",marginBottom:16,transition:"background .15s"}}>← 돌아가기</button>
        <div style={{display:"flex",alignItems:"flex-start",gap:18,flexWrap:"wrap"}}>
          <ProgressRing pct={pct} size={78} stroke={7} color="#fff" textColor="#fff" trackColor="rgba(255,255,255,.3)"/>
          <div style={{flex:1,minWidth:200}}>
            <div style={{fontSize:11,fontWeight:700,letterSpacing:".8px",color:"rgba(255,255,255,.65)",marginBottom:4}}>온보딩 진행률</div>
            <h2 style={{fontSize:22,fontWeight:800,margin:"0 0 4px",letterSpacing:"-.4px"}}>{employee.name}님 체크리스트</h2>
            <div style={{fontSize:13,color:"rgba(255,255,255,.75)"}}>{employee.department} · {employee.position} · 입사 {elapsed}일차 · {done}/{total} 완료</div>
          </div>
          {/* ── Extension request status icons ── */}
          {cntAll>0&&(
            <div style={{display:"flex",flexDirection:"column",gap:6,alignItems:"flex-end"}}>
              <div style={{fontSize:10,color:"rgba(255,255,255,.45)",letterSpacing:".5px",fontWeight:600}}>기한 연장 요청 현황</div>
              <div style={{display:"flex",gap:6}}>
                {EXT_TABS.map(tab=>{
                  const isActive=extPanel===tab.key;
                  return(
                    <button key={tab.key} onClick={()=>handleTabClick(tab.key)}
                      title={`${tab.label} (${tab.count}건) 클릭하여 내용 보기`}
                      onMouseEnter={e=>{if(!isActive)e.currentTarget.style.background="rgba(255,255,255,.18)";}}
                      onMouseLeave={e=>{if(!isActive)e.currentTarget.style.background="rgba(255,255,255,.08)";}}
                      style={{background:isActive?tab.activeBg:"rgba(255,255,255,.08)",
                        border:`1.5px solid ${isActive?tab.color:"rgba(255,255,255,.18)"}`,
                        borderRadius:12,padding:"8px 12px",cursor:"pointer",textAlign:"center",
                        minWidth:60,transition:"all .18s",fontFamily:"inherit"}}>
                      <div style={{fontSize:20}}>{tab.icon}</div>
                      <div style={{fontSize:10,fontWeight:700,color:isActive?tab.color:"rgba(255,255,255,.65)",marginTop:2}}>{tab.label}</div>
                      <div style={{fontSize:15,fontWeight:800,color:isActive?tab.color:"#fff",marginTop:1}}>{tab.count}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>

    {/* Extension panel — appears below header when a tab is active */}
    {extPanel!==null&&cntAll>0&&(
      <div style={{background:"rgba(255,255,255,.85)",backdropFilter:"blur(8px)",borderBottom:"1.5px solid rgba(37,99,235,.15)"}}>
        <div style={{maxWidth:780,margin:"0 auto",padding:"16px 24px"}}>
          {/* Tab row */}
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:14,flexWrap:"wrap",gap:8}}>
            <div style={{display:"flex",gap:6,alignItems:"center"}}>
              <span style={{fontWeight:700,fontSize:13,color:"#9a7020",marginRight:4}}>📬 기한 연장 요청</span>
              {EXT_TABS.map(tab=>(
                <button key={tab.key} onClick={()=>handleTabClick(tab.key)}
                  style={{background:extPanel===tab.key?tab.color+"22":"#f4f7fb",
                    color:extPanel===tab.key?tab.color:"#66718c",
                    border:`1.5px solid ${extPanel===tab.key?tab.color+"60":"#e3e9f2"}`,
                    borderRadius:99,padding:"3px 12px",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",transition:"all .15s"}}>
                  {tab.icon} {tab.label} ({tab.count})
                </button>
              ))}
            </div>
            <button onClick={()=>setExtPanel(null)} style={{background:"transparent",border:"none",color:"#66718c",fontSize:13,cursor:"pointer",fontFamily:"inherit",fontWeight:600}}>✕ 닫기</button>
          </div>
          {/* Content */}
          {filteredReqs.length===0?(
            <div style={{textAlign:"center",color:"#bbb",fontSize:13,padding:"14px 0"}}>해당 항목이 없습니다.</div>
          ):filteredReqs.map(r=>{
            const si={pending:["⏳ 검토중","#F5A623"],approved:["✅ 승인됨","#27AE60"],rejected:["❌ 반려됨","#e5484d"]}[r.status];
            return(<div key={r.id} style={{background:"#fff",borderRadius:12,padding:"13px 16px",marginBottom:8,boxShadow:"0 2px 10px rgba(0,0,0,.06)"}}>
              <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
                <Badge text={si[0]} color={si[1]}/>
                <span style={{fontWeight:700,fontSize:13,color:"#151c2e",flex:1}}>{r.itemLabel}</span>
                {r.status==="approved"&&<Badge text={`${fmtD(r.currentDue+r.requestDays)} (연장 확정)`} color="#27AE60"/>}
                {r.status==="rejected"&&r.rejectReason&&(
  <div style={{fontSize:12,color:"#e5484d",marginTop:4,background:"#fff0f0",borderRadius:7,padding:"6px 10px"}}>
    💬 반려 사유: {r.rejectReason}
  </div>
)}
              </div>
              <div style={{fontSize:12,color:"#66718c",marginTop:6}}>요청: {fmtD(r.currentDue)} → {fmtD(r.currentDue+r.requestDays)} ({r.requestDays}일 연장)</div>
              <div style={{fontSize:12,color:"#6b7a99",marginTop:3,fontStyle:"italic"}}>사유: {r.reason}</div>
              <div style={{fontSize:11,color:"#bbb",marginTop:3}}>{fmtDT(r.createdAt)}</div>
            </div>);
          })}
        </div>
      </div>
    )}

    <div style={{maxWidth:780,margin:"0 auto",padding:"24px 16px"}}>
      {tpl.map(cat=>{
        const catDone=cat.items.filter(i=>checks[i.id]).length;
        return(<div key={cat.id} style={{background:"#fff",borderRadius:16,marginBottom:20,overflow:"hidden",boxShadow:"0 4px 20px rgba(37,99,235,.1)"}}>
          <div style={{padding:"14px 18px",background:"linear-gradient(135deg,#eef4ff,#eef0ff)",borderBottom:"1px solid rgba(37,99,235,.12)",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <div style={{width:4,height:20,background:cat.color,borderRadius:2}}/>
              <span style={{fontWeight:700,fontSize:15,color:"#151c2e"}}>{cat.category}</span>
              <Badge text={cat.dueDays < 0 ? `D${cat.dueDays}` : `D+${cat.dueDays}`} color={cat.color}/>
            </div>
            <span style={{fontSize:13,color:"#6b7a99",fontWeight:600}}>{catDone}/{cat.items.length}</span>
          </div>
          {cat.items.map(item=>{
            const done=!!checks[item.id];
            const effDue=getEffDue(item.id,cat.dueDays,itemOverrides);
            const over=isOverdue(employee.joinDate,effDue,done);
            const note=notes[item.id];
            const pendingReq=extReqs.find(r=>r.itemId===item.id&&r.status==="pending");
            const approvedReq=extReqs.find(r=>r.itemId===item.id&&r.status==="approved");
            const hasOverride=itemOverrides[item.id]!==undefined;
            return(<div key={item.id}>
              <div onClick={()=>toggle(item.id)}
                style={{display:"flex",alignItems:"center",gap:12,padding:"12px 18px",cursor:"pointer",
                  background:done?"#f6fff9":over?"#fff8f8":"#fff",borderBottom:note?"none":"1px solid #f4f7fa",transition:"background .15s"}}
                onMouseEnter={e=>e.currentTarget.style.background=done?"#edfbf3":over?"#fff0f0":"#f8faff"}
                onMouseLeave={e=>e.currentTarget.style.background=done?"#f6fff9":over?"#fff8f8":"#fff"}>
                <div style={{width:22,height:22,borderRadius:6,flexShrink:0,border:`2px solid ${done?"#27AE60":over?"#e5484d":"#cdd8e8"}`,background:done?"#27AE60":"transparent",display:"flex",alignItems:"center",justifyContent:"center",transition:"all .2s"}}>
                  {done&&<span style={{color:"#fff",fontSize:13,fontWeight:700}}>✓</span>}
                </div>
                <span style={{fontSize:14,color:done?"#6b8c7a":"#151c2e",textDecoration:done?"line-through":"none",flex:1}}>{item.label}</span>
                {approvedReq&&hasOverride&&<Badge text={`✅ 연장: ${fmtD(effDue)}`} color="#27AE60"/>}
                {!approvedReq&&hasOverride&&<Badge text={`${fmtD(effDue)} (연장)`} color="#27AE60"/>}
                {over&&!done&&<Badge text="기한초과" color="#e5484d"/>}
                {pendingReq&&<Badge text="연장요청중" color="#F5A623"/>}
                {!done&&!pendingReq&&(
                  <SBtn onClick={e=>{e.stopPropagation();setExtModal({item,catDueDays:cat.dueDays});}}
                    bg={over?"#FFF3CD":"#f0f4fa"} hoverBg={over?"#ffe8a0":"#e4eaf8"} color={over?"#9a7020":"#66718c"} style={{fontSize:11}}>⏰ 기한연장요청</SBtn>
                )}
                <AttachBtn itemId={item.id} empId={employee.id} prefix="on"/>
              </div>
              {note&&(
                <div style={{padding:"8px 18px 10px 52px",background:done?"#f6fff9":over?"#fff8f8":"#fff",borderBottom:"1px solid #f4f7fa"}}>
                  <div style={{background:"#fffbf0",border:"1px solid #F5A62330",borderRadius:8,padding:"8px 12px"}}>
                    <div style={{fontSize:11,fontWeight:700,color:"#F5A623",marginBottom:3}}>💬 인사팀 메모</div>
                    <div style={{fontSize:13,color:"#5a4a20",lineHeight:1.5,whiteSpace:"pre-wrap"}}>{note.text}</div>
                    <div style={{fontSize:11,color:"#bbb",marginTop:3}}>{fmtDT(note.updatedAt)}</div>
                  </div>
                </div>
              )}
            </div>);
          })}
        </div>);
      })}
      {pct===100&&(<div style={{background:"linear-gradient(135deg,#2b8cff,#38bdf8)",borderRadius:16,padding:"24px",color:"#fff",textAlign:"center"}}>
        <div style={{fontSize:32,marginBottom:8}}>🎉</div>
        <div style={{fontWeight:800,fontSize:18}}>모든 온보딩 항목을 완료했습니다!</div>
        <div style={{marginTop:10}}>
          {surveyDone
            ?<span style={{fontSize:14,color:"rgba(255,255,255,.85)"}}>✅ 만족도 설문 완료 — 소중한 의견 감사합니다!</span>
            :<button onClick={()=>setShowSurvey(true)} style={{marginTop:4,padding:"10px 24px",borderRadius:10,border:"2px solid rgba(255,255,255,.8)",background:"rgba(255,255,255,.15)",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit",transition:"background .15s"}} onMouseEnter={e=>e.currentTarget.style.background="rgba(255,255,255,.28)"} onMouseLeave={e=>e.currentTarget.style.background="rgba(255,255,255,.15)"}>📋 만족도 설문 참여하기</button>
          }
        </div>
      </div>)}
    </div>

    {showSurvey&&<SurveyModal type="on" initialData={prevSurvey} onClose={()=>setShowSurvey(false)} onSubmit={async(data)=>{
      await save(`survey_on_${employee.id}`,data,true);
      toast("설문 응답이 저장되었습니다. 감사합니다!","success");
      setTimeout(()=>onBack(),800);
    }}/>}

    {extModal&&(
      <Modal title="⏰ 기한 연장 요청" onClose={()=>{setExtModal(null);setExtDays("");setExtReason("");}} width={460}>
        <div style={{background:"#f8faff",borderRadius:10,padding:"12px 15px",marginBottom:16}}>
          <div style={{fontSize:12,color:"#66718c",marginBottom:4}}>대상 항목</div>
          <div style={{fontWeight:700,fontSize:14,color:"#151c2e"}}>{extModal.item.label}</div>
          <div style={{fontSize:12,color:"#66718c",marginTop:4}}>현재 기한: {fmtD(getEffDue(extModal.item.id,extModal.catDueDays,itemOverrides))}</div>
        </div>
        <Field label="연장 요청 일수">
          <FI type="number" value={extDays} onChange={e=>setExtDays(e.target.value)} placeholder="예: 3"/>
          {extDays&&!isNaN(parseInt(extDays))&&parseInt(extDays)>0&&(
            <div style={{fontSize:12,color:"#27AE60",marginTop:4}}>→ {fmtD(getEffDue(extModal.item.id,extModal.catDueDays,itemOverrides)+parseInt(extDays))} 로 연장 요청</div>
          )}
        </Field>
        <Field label="연장 사유 (필수)">
          <textarea value={extReason} onChange={e=>setExtReason(e.target.value)} placeholder="연장이 필요한 사유를 상세히 입력해주세요."
            style={{width:"100%",height:100,padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",boxSizing:"border-box",resize:"vertical",fontFamily:"inherit",lineHeight:1.6}}/>
        </Field>
        <div style={{background:"#f0f8ff",border:"1px solid #2b8cff30",borderRadius:8,padding:"9px 13px",fontSize:12,color:"#2b8cff",marginBottom:16}}>
          ℹ️ 요청 후 인사팀 검토를 거쳐 승인/반려 처리됩니다.
        </div>
        <div style={{display:"flex",gap:10}}>
          <PBtn onClick={submitExt} color="#2b8cff" style={{flex:1}}>요청 보내기</PBtn>
          <OBtn onClick={()=>{setExtModal(null);setExtDays("");setExtReason("");}} style={{flex:1}}>취소</OBtn>
        </div>
      </Modal>
    )}
  </div>);
}

// ─────────────────────────────────────────────────────────
// ADMIN LOGIN
// ─────────────────────────────────────────────────────────
function AdminLogin({onLogin,onBack}){
  const [pw,setPw]=useState(""); const [err,setErr]=useState("");
  function submit(){if(pw==="admin1234")onLogin();else setErr("비밀번호가 올바르지 않습니다. (힌트: admin1234)");}
  return(<div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Pretendard',sans-serif",position:"relative",padding:"16px"}}>
    {/* 홈화면과 동일한 배경 */}
    <div style={{position:"fixed",inset:0,background:"radial-gradient(1000px 480px at 85% -10%,#d5e8ff 0%,transparent 60%),radial-gradient(900px 420px at -10% 0%,#dbf1ff 0%,transparent 55%),#f2f5fb",zIndex:0}}>
      <div style={{position:"absolute",top:32,left:32,width:72,height:72,borderRadius:18,background:"rgba(130,100,255,.18)"}}/>
      <div style={{position:"absolute",top:28,right:36,width:60,height:60,borderRadius:16,background:"rgba(100,200,190,.18)"}}/>
      <div style={{position:"absolute",bottom:36,left:40,width:52,height:52,borderRadius:14,background:"rgba(255,120,120,.18)"}}/>
      <div style={{position:"absolute",bottom:30,right:32,width:64,height:64,borderRadius:18,background:"rgba(140,100,255,.18)"}}/>
    </div>
    <div style={{background:"#fff",borderRadius:28,boxShadow:"0 8px 48px rgba(37,99,235,.13)",padding:"44px 40px 36px",width:"100%",maxWidth:380,position:"relative",zIndex:1,boxSizing:"border-box"}}>
      <div style={{textAlign:"center",marginBottom:28}}>
        <div style={{width:56,height:56,background:"linear-gradient(135deg,#38bdf8,#38bdf8)",borderRadius:16,display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 14px",fontSize:24}}>🔐</div>
        <div style={{fontSize:11,fontWeight:700,letterSpacing:"3px",color:"#38bdf8",marginBottom:6}}>BI MATRIX</div>
        <h2 style={{fontWeight:800,fontSize:20,color:"#151c2e",margin:0}}>관리자 로그인</h2>
      </div>
      <FI type="password" value={pw} onChange={e=>setPw(e.target.value)} placeholder="비밀번호 입력" style={{marginBottom:10}} onKeyDown={e=>e.key==="Enter"&&submit()}/>
      {err&&<p style={{color:"#e5484d",fontSize:13,margin:"0 0 10px",background:"#fff0f0",padding:"8px 12px",borderRadius:8}}>{err}</p>}
      <button onClick={submit} style={{width:"100%",padding:"14px",borderRadius:14,border:"none",background:"linear-gradient(135deg,#2b8cff,#38bdf8)",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit",boxShadow:"0 4px 14px rgba(37,99,235,.25)",marginBottom:10}}>로그인</button>
      <button onClick={onBack} style={{width:"100%",padding:"13px",borderRadius:14,border:"1.5px solid #e2e4f0",background:"#fff",color:"#6b6b8a",fontSize:14,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}}>← 돌아가기</button>
    </div>
  </div>);
}

// ─────────────────────────────────────────────────────────
// SURVEY MODAL
// ─────────────────────────────────────────────────────────
function SurveyModal({onClose,onSubmit,type="on",initialData=null}){
  const [rating,setRating]=useState(initialData?.rating||0);
  const [hov,setHov]=useState(0);
  const [helpful,setHelpful]=useState(initialData?.helpful||"");
  const [improve,setImprove]=useState(initialData?.improve||"");
  const [other,setOther]=useState(initialData?.other||"");
  const labels=["","매우 불만족","불만족","보통","만족","매우 만족"];
  function submit(){
    if(!rating){toast("만족도 별점을 선택해주세요.","warning");return;}
    onSubmit({rating,helpful:helpful.trim(),improve:improve.trim(),other:other.trim(),submittedAt:new Date().toISOString()});
  }
  return(
    <Modal title={type==="on"?"📋 입사 온보딩 완료 설문":"📋 퇴사 체크리스트 완료 설문"} onClose={onClose} width={520}>
      <div style={{textAlign:"center",marginBottom:20}}>
        <div style={{fontSize:40,marginBottom:8}}>{type==="on"?"🎉":"✅"}</div>
        <div style={{fontSize:15,fontWeight:700,color:"#151c2e",marginBottom:4}}>모든 항목을 완료하셨습니다!</div>
        <div style={{fontSize:13,color:"#66718c",lineHeight:1.6}}>짧은 설문에 응해주시면 더 나은 {type==="on"?"온보딩":"퇴사 처리"} 경험을 만드는 데 도움이 됩니다.</div>
      </div>
      <Field label="전반적인 만족도 ★">
        <div style={{display:"flex",justifyContent:"center",gap:2,marginBottom:4}}>
          {[1,2,3,4,5].map(i=>(
            <span key={i} onMouseEnter={()=>setHov(i)} onMouseLeave={()=>setHov(0)} onClick={()=>setRating(i)}
              style={{fontSize:38,cursor:"pointer",color:i<=(hov||rating)?"#F5A623":"#ddd",transition:"color .1s",userSelect:"none",lineHeight:1}}>★</span>
          ))}
        </div>
        {(hov||rating)>0&&<div style={{textAlign:"center",fontSize:13,color:"#F5A623",fontWeight:700,marginTop:2}}>{labels[hov||rating]}</div>}
      </Field>
      <Field label="도움이 된 부분">
        <textarea value={helpful} onChange={e=>setHelpful(e.target.value)} placeholder="어떤 부분이 특히 도움이 되었나요?" rows={3}
          style={{width:"100%",padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",resize:"none",fontFamily:"inherit",boxSizing:"border-box",lineHeight:1.6}}/>
      </Field>
      <Field label="개선이 필요한 부분">
        <textarea value={improve} onChange={e=>setImprove(e.target.value)} placeholder="불편하거나 개선이 필요한 점을 알려주세요." rows={3}
          style={{width:"100%",padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",resize:"none",fontFamily:"inherit",boxSizing:"border-box",lineHeight:1.6}}/>
      </Field>
      <Field label="기타 의견">
        <textarea value={other} onChange={e=>setOther(e.target.value)} placeholder="자유롭게 의견을 남겨주세요." rows={2}
          style={{width:"100%",padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",resize:"none",fontFamily:"inherit",boxSizing:"border-box",lineHeight:1.6}}/>
      </Field>
      <div style={{marginTop:8}}>
        <button onClick={submit} style={{width:"100%",background:"linear-gradient(135deg,#2b8cff,#38bdf8)",color:"#fff",border:"none",borderRadius:10,padding:"12px 18px",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>설문 제출</button>
      </div>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────
// FILE ATTACH BUTTON
// ─────────────────────────────────────────────────────────
const ADMIN_PW = "admin1234";
function AttachBtn({itemId, empId, prefix}){
  const [att,setAtt]=useState(null);
  const [dlModal,setDlModal]=useState(false);
  const [dlPw,setDlPw]=useState("");
  const [dlErr,setDlErr]=useState("");
  const KEY=`file_${prefix}_${empId}_${itemId}`;

  useEffect(()=>{ load(KEY,true).then(v=>setAtt(v||null)); },[KEY]);

  function handleFile(e){
    const file=e.target.files[0]; if(!file)return;
    if(file.size>5*1024*1024){toast("5MB 이하 파일만 첨부 가능합니다.","warning");return;}
    const reader=new FileReader();
    reader.onload=async()=>{
      const data={name:file.name,type:file.type,size:file.size,data:reader.result,uploadedAt:new Date().toISOString()};
      await save(KEY,data,true); setAtt(data); toast("파일이 첨부되었습니다.","success");
    };
    reader.readAsDataURL(file);
    e.target.value="";
  }

  function download(){
    if(dlPw!==ADMIN_PW){setDlErr("비밀번호가 올바르지 않습니다.");return;}
    const a=document.createElement("a"); a.href=att.data; a.download=att.name; a.click();
    setDlModal(false); setDlPw(""); setDlErr(""); toast("다운로드가 시작되었습니다.","success");
  }

  async function delFile(e){
    e.stopPropagation();
    if(!window.confirm("첨부 파일을 삭제하시겠습니까?"))return;
    await save(KEY,null,true); setAtt(null); toast("파일이 삭제되었습니다.","info");
  }

  return(<div style={{display:"flex",gap:3,alignItems:"center",flexShrink:0}} onClick={e=>e.stopPropagation()}>
    {att?(
      <>
        <SBtn onClick={()=>setDlModal(true)} bg="#e8f5e9" color="#27AE60" style={{fontSize:11,padding:"3px 8px"}} title={`${att.name} (${(att.size/1024).toFixed(0)}KB)`}>📎</SBtn>
        <SBtn onClick={delFile} bg="#fff0f0" color="#e5484d" style={{fontSize:10,padding:"3px 5px"}}>✕</SBtn>
      </>
    ):(
      <label style={{cursor:"pointer",display:"inline-block"}}>
        <span style={{background:"#f0f4fa",color:"#aab4cc",borderRadius:7,padding:"3px 8px",fontSize:11,fontWeight:700,cursor:"pointer",display:"inline-block"}}>📎</span>
        <input type="file" onChange={handleFile} style={{display:"none"}}/>
      </label>
    )}
    {dlModal&&(
      <Modal title="🔒 파일 다운로드" onClose={()=>{setDlModal(false);setDlPw("");setDlErr("");}}>
        <div style={{background:"#f8faff",borderRadius:8,padding:"10px 14px",marginBottom:14}}>
          <div style={{fontSize:11,color:"#66718c",marginBottom:2}}>첨부 파일</div>
          <div style={{fontWeight:700,color:"#151c2e",fontSize:13}}>{att.name}</div>
          <div style={{fontSize:11,color:"#66718c",marginTop:2}}>{(att.size/1024).toFixed(0)} KB · {fmtDT(att.uploadedAt)}</div>
        </div>
        <Field label="관리자 비밀번호">
          <FI type="password" value={dlPw} onChange={e=>{setDlPw(e.target.value);setDlErr("");}} placeholder="비밀번호를 입력하세요" onKeyDown={e=>e.key==="Enter"&&download()}/>
        </Field>
        {dlErr&&<div style={{color:"#e5484d",fontSize:12,marginTop:4}}>{dlErr}</div>}
        <div style={{display:"flex",gap:10,marginTop:14}}>
          <PBtn onClick={download} style={{flex:1}}>⬇ 다운로드</PBtn>
          <OBtn onClick={()=>{setDlModal(false);setDlPw("");setDlErr("");}} style={{flex:1}}>취소</OBtn>
        </div>
      </Modal>
    )}
  </div>);
}

// ─────────────────────────────────────────────────────────
// ADMIN DETAIL
// ─────────────────────────────────────────────────────────
function AdminDetail({employee:initEmp,checks:initChecks,tpl:initTpl,quiz,quizDone,onBack}){
  const [emp,setEmp]=useState(initEmp);
  const [checks,setChecks]=useState(initChecks);
  const [tpl,setTpl]=useState(initTpl);
  const [itemOverrides,setItemOverrides]=useState({});
  const [notes,setNotes]=useState({});
  const [extReqs,setExtReqs]=useState([]);

  const [selectedItem,setSelectedItem]=useState(null);
  const picks=usePicks(tpl.flatMap(c=>c.items.map(i=>i.id)));   // 일괄 처리 대상 (네모 체크)
  const catFold=useCatFold(tpl,checks);                           // 전부 완료된 카테고리는 접어 둔다

  // modals / inline-edits
  const [editJoinDate,setEditJoinDate]=useState(false);
  const [newJoinDate,setNewJoinDate]=useState(initEmp.joinDate);
  const [catDueEdit,setCatDueEdit]=useState(null);
  const [itemDueModal,setItemDueModal]=useState(false);
  const [itemDueVal,setItemDueVal]=useState("");
  const [addItemCatId,setAddItemCatId]=useState(null);
  const [newItemLabel,setNewItemLabel]=useState("");
  const [addCatModal,setAddCatModal]=useState(false);
  const [newCat,setNewCat]=useState({category:"",dueDays:0,color:"#2b8cff"});
  const [editCatId,setEditCatId]=useState(null);
  const [editCatVal,setEditCatVal]=useState("");
  const [editItemId,setEditItemId]=useState(null);
  const [editItemVal,setEditItemVal]=useState("");
  const [bulkDueModal,setBulkDueModal]=useState(false);
  const [bulkDueMode,setBulkDueMode]=useState("delta");
  const [bulkDueDelta,setBulkDueDelta]=useState("");
  const [bulkDueValues,setBulkDueValues]=useState({});
  const [noteModal,setNoteModal]=useState(null);
  const [noteText,setNoteText]=useState("");
  const [deleteConfirm,setDeleteConfirm]=useState(null);
  const [bulkDelConfirm,setBulkDelConfirm]=useState(false);   // 고른 항목 한꺼번에 빼기 확인창
  const [bulkRenameOpen,setBulkRenameOpen]=useState(false);   // 고른 항목 이름 한꺼번에 고치기 창
  // ext panel: null | "all" | "pending" | "approved"
  const [extPanel,setExtPanel]=useState(null);
const [rejectModal,setRejectModal]=useState(null);
  const [resetConfirm,setResetConfirm]=useState(false);
  const [trash,setTrash]=useState([]);            // 이 사람 명단에서 뺀 항목 (되살릴 수 있게 보관)
const [rejectReason,setRejectReason]=useState("");
    useEffect(()=>{
    Promise.all([load(`emp_tpl_${emp.id}`,true),load(`item_overrides_${emp.id}`,true),load(`item_notes_${emp.id}`,true),load(`ext_requests_${emp.id}`,true),load(`emp_tpl_trash_${emp.id}`,true)])
      .then(([empTpl,ov,n,er,tr])=>{
        if(empTpl) setTpl(empTpl);
        setItemOverrides(ov||{});setNotes(n||{});setExtReqs(er||[]);setTrash(tr||[]);});
  }, [emp.id]);

  // Auto-save helpers — persist immediately on every change
  async function updTpl(next){
    setTpl(next);
    // 공용 명단과 똑같아지면 개인 칸을 비워 둔다 — 그래야 나중에 공용 명단이 바뀔 때 이 사람도 따라간다
    const 공용과같음 = JSON.stringify(next)===JSON.stringify(initTpl);
    await save(`emp_tpl_${emp.id}`,공용과같음?null:next,true);
    toast("자동 저장되었습니다.","success");
  }
  async function updOv(next){setItemOverrides(next);await save(`item_overrides_${emp.id}`,next,true);toast("자동 저장되었습니다.","success");}
  async function updNotes(next){setNotes(next);await save(`item_notes_${emp.id}`,next,true);}

  async function adminToggle(itemId){
    const next={...checks,[itemId]:!checks[itemId]};
    setChecks(next); await save(`checks_${emp.id}`,next,true);
    toast(next[itemId]?"✅ 완료 처리했습니다.":"↩️ 완료를 취소했습니다.",next[itemId]?"success":"info");
  }

  // 고른 항목만 한 번에 완료/미완료로
  async function bulkSet(val){
    if(!picks.ids.length)return;
    const {next,n,msg}=bulkChecks(checks,picks.ids,val);
    picks.clear();
    if(n){setChecks(next); await save(`checks_${emp.id}`,next,true);}
    toast(msg,n?"success":"info");
  }
  // 고른 항목을 한 번에 빼기 — 하나씩 지울 때와 똑같이 '뺀 항목' 보관함에 담는다 (2026-12-08)
  const pickedItems=tpl.flatMap(c=>c.items.filter(i=>picks.picked[i.id]).map(i=>({id:i.id,label:i.label,catName:c.category,catColor:c.color})));
  async function bulkDelete(){
    setBulkDelConfirm(false);
    const 고른것=new Set(picks.ids); if(!고른것.size)return;
    const 칸들=[];
    tpl.forEach(c=>c.items.forEach((it,i)=>{ if(고른것.has(it.id)) 칸들.push(보관칸(c,it,i)); }));
    await pushTrash(칸들);
    if(selectedItem&&고른것.has(selectedItem.itemId))setSelectedItem(null);
    picks.clear();
    await updTpl(tpl.map(c=>({...c,items:c.items.filter(i=>!고른것.has(i.id))})));
    toast(`${칸들.length}개 항목을 뺐습니다. 아래 ‘뺀 항목’ 에서 되살릴 수 있습니다.`,"info");
  }
  // 고른 항목 이름을 한 번에 고치기
  async function bulkRename(names){
    setBulkRenameOpen(false);
    const n=Object.keys(names).length; if(!n)return;
    if(selectedItem&&names[selectedItem.itemId]!==undefined)setSelectedItem(p=>p&&{...p,label:names[p.itemId]});
    picks.clear();
    await updTpl(tpl.map(c=>({...c,items:c.items.map(i=>names[i.id]!==undefined?{...i,label:names[i.id]}:i)})));
    toast(`${n}개 항목의 이름을 바꿨습니다.`,"success");
  }

  async function applyJoinDate(){
    const emps=(await load("employees",true))||[];
    await save("employees",emps.map(e=>e.id===emp.id?{...e,joinDate:newJoinDate}:e),true);
    setEmp(p=>({...p,joinDate:newJoinDate})); setEditJoinDate(false); toast("입사일이 변경되었습니다.","success");
  }

  function applyCatDue(){
    const v=parseInt(catDueEdit.val); if(isNaN(v)){toast("숫자를 입력하세요.","warning");return;}
    updTpl(tpl.map(c=>c.id===catDueEdit.catId?{...c,dueDays:v}:c)); setCatDueEdit(null);
  }

  function openItemDueModal(){
    if(!selectedItem){toast("항목을 먼저 선택해주세요.","warning");return;}
    setItemDueVal(String(getEffDue(selectedItem.itemId,selectedItem.catDueDays,itemOverrides))); setItemDueModal(true);
  }
  function applyItemDue(){
    const v=parseInt(itemDueVal); if(isNaN(v)){toast("숫자를 입력하세요.","warning");return;}
    updOv({...itemOverrides,[selectedItem.itemId]:v}); setItemDueModal(false); toast("개별 기한이 변경되었습니다.","success");
  }
  function clearItemDue(itemId){const next={...itemOverrides};delete next[itemId];updOv(next);toast("개별 기한이 초기화되었습니다.","info");}

  // ── Bulk due (applies only to THIS employee's overrides) ──
  function openBulkDue(){
    const init={}; tpl.forEach(c=>{init[c.id]=String(c.dueDays);}); setBulkDueValues(init); setBulkDueDelta(""); setBulkDueModal(true);
  }
  function applyBulkDueDelta(){
    const d=parseInt(bulkDueDelta); if(isNaN(d)){toast("숫자를 입력하세요.","warning");return;}
    // Build per-item overrides for all items of this employee
    const allItems=tpl.flatMap(c=>c.items.map(i=>({id:i.id,catDueDays:c.dueDays})));
    const next={...itemOverrides};
    allItems.forEach(({id,catDueDays})=>{
      const base=next[id]??catDueDays;
      next[id]=Math.max(0,base+d);
    });
    updOv(next); setBulkDueModal(false);
  }
  function applyBulkDueAbsolute(){
    // Set per-category overrides for all items of this employee
    const next={...itemOverrides};
    tpl.forEach(c=>{
      const v=parseInt(bulkDueValues[c.id]); if(isNaN(v))return;
      c.items.forEach(i=>{ next[i.id]=Math.max(0,v); });
    });
    updOv(next); setBulkDueModal(false);
  }

  function applyAddItem(){
    if(!newItemLabel.trim()){toast("항목명을 입력하세요.","warning");return;}
    updTpl(tpl.map(c=>c.id===addItemCatId?{...c,items:[...c.items,{id:uid(),label:newItemLabel.trim()}]}:c));
    setAddItemCatId(null); setNewItemLabel("");
  }
  function confirmDeleteItem(catId,itemId,label){setDeleteConfirm({type:"item",catId,itemId,label});}
  function confirmDeleteCat(catId,label){setDeleteConfirm({type:"cat",catId,label});}
  // 뺀 항목은 지우지 않고 보관함에 담는다 — 실수로 눌러도 되살릴 수 있게 (2026-10-02 검토)
  function 보관칸(cat,item,자리){
    return {catId:cat.id,catName:cat.category,catDueDays:cat.dueDays,catColor:cat.color,
            idx:자리,node:item,at:Date.now()};
  }
  async function pushTrash(칸들){
    if(!칸들.length)return;
    const next=[...칸들,...trash].slice(0,300);   // 한꺼번에 빼기가 생겨 50 → 300 (전체를 빼도 되살릴 수 있게, 2026-12-08)
    setTrash(next); await save(`emp_tpl_trash_${emp.id}`,next,true);
  }
  async function executeDelete(){
    const d=deleteConfirm; setDeleteConfirm(null);
    const cat=tpl.find(c=>c.id===d.catId); if(!cat)return;
    if(d.type==="item"){
      const 자리=cat.items.findIndex(i=>i.id===d.itemId); if(자리<0)return;
      await pushTrash([보관칸(cat,cat.items[자리],자리)]);
      updTpl(tpl.map(c=>c.id===d.catId?{...c,items:c.items.filter(i=>i.id!==d.itemId)}:c));
      if(selectedItem?.itemId===d.itemId)setSelectedItem(null);
    } else {
      await pushTrash(cat.items.map((it,i)=>보관칸(cat,it,i)));
      updTpl(tpl.filter(c=>c.id!==d.catId));
      if(selectedItem?.catId===d.catId)setSelectedItem(null);   // 지운 카테고리의 항목이 선택된 채 남지 않게
    }
  }
  async function restoreTrash(칸){
    let next=tpl;
    if(!next.find(c=>c.id===칸.catId))                     // 카테고리째 지웠으면 껍데기부터 되살린다
      next=[...next,{id:칸.catId,category:칸.catName,dueDays:칸.catDueDays,color:칸.catColor,items:[]}];
    next=next.map(c=>{
      if(c.id!==칸.catId||c.items.some(i=>i.id===칸.node.id))return c;
      const items=[...c.items]; items.splice(Math.min(칸.idx,items.length),0,칸.node);
      return {...c,items};
    });
    const 남은것=trash.filter(t=>t!==칸);
    setTrash(남은것); await save(`emp_tpl_trash_${emp.id}`,남은것,true);
    updTpl(next); toast("되살렸습니다 — 체크·메모·첨부도 그대로입니다.","success");
  }
  async function resetTpl(){
    setResetConfirm(false); setSelectedItem(null);
    const 공용 = new Set(initTpl.flatMap(c=>c.items.map(i=>i.id)));
    const 개인만=[];                                       // 이 사람에게만 더했던 항목은 보관함으로
    tpl.forEach(c=>c.items.forEach((it,i)=>{ if(!공용.has(it.id)) 개인만.push(보관칸(c,it,i)); }));
    await pushTrash(개인만);
    setTpl(initTpl);
    // 사본을 남기면 그 사람만 공용 명단과 영원히 갈라진다 — 칸을 비워 공용 명단을 다시 따라가게
    await save(`emp_tpl_${emp.id}`,null,true);
    toast("기본 명단으로 되돌렸습니다.","success");
  }
  function applyAddCat(){
    if(!newCat.category.trim()){toast("카테고리명을 입력하세요.","warning");return;}
    updTpl([...tpl,{id:uid(),category:newCat.category.trim(),dueDays:parseInt(newCat.dueDays)||0,color:newCat.color,items:[]}]);
    setAddCatModal(false); setNewCat({category:"",dueDays:0,color:"#2b8cff"});
  }
  function applyRenameCat(){updTpl(tpl.map(c=>c.id===editCatId?{...c,category:editCatVal}:c));setEditCatId(null);}
  function applyEditItemLabel(catId){
    if(!editItemVal.trim()){toast("항목명을 입력하세요.","warning");return;}
    updTpl(tpl.map(c=>c.id===catId?{...c,items:c.items.map(i=>i.id===editItemId?{...i,label:editItemVal.trim()}:i)}:c));
    setEditItemId(null); setEditItemVal("");
  }

  function openNoteFromToolbar(){
    if(!selectedItem){toast("항목을 먼저 선택해주세요.","warning");return;}
    setNoteModal({itemId:selectedItem.itemId,label:selectedItem.label});
    setNoteText(notes[selectedItem.itemId]?.text||"");
  }
  function saveNote(){
    const next={...notes};
    if(!noteText.trim()){delete next[noteModal.itemId];}
    else{next[noteModal.itemId]={text:noteText.trim(),updatedAt:new Date().toISOString()};}
    updNotes(next); setNoteModal(null); setNoteText(""); toast("메모가 저장되었습니다.","success");
  }
  function deleteNote(itemId){const next={...notes};delete next[itemId];updNotes(next);}

  function deleteFromToolbar(){if(!selectedItem){toast("항목을 먼저 선택해주세요.","warning");return;}confirmDeleteItem(selectedItem.catId,selectedItem.itemId,selectedItem.label);}

  function handleExtTabClick(key){setExtPanel(p=>p===key?null:key);}

  async function handleExtReq(reqId,action){
  if(action==="rejected"){
    setRejectModal({reqId}); return;
  }
  const up=extReqs.map(r=>r.id===reqId?{...r,status:action,reviewedAt:new Date().toISOString()}:r);
  setExtReqs(up); await save(`ext_requests_${emp.id}`,up,true);
  const gl=(await load("ext_requests_all",true))||[];
  await save("ext_requests_all",gl.map(r=>r.id===reqId?{...r,status:action}:r),true);
  if(action==="approved"){
    const req=extReqs.find(r=>r.id===reqId);
    if(req)updOv({...itemOverrides,[req.itemId]:req.currentDue+req.requestDays});
    toast("기한 연장이 승인되었습니다.","success");
  }
}

async function submitReject(){
  if(!rejectReason.trim()){toast("반려 사유를 입력해주세요.","warning");return;}
  const reqId=rejectModal.reqId;
  const up=extReqs.map(r=>r.id===reqId?{...r,status:"rejected",rejectReason:rejectReason.trim(),reviewedAt:new Date().toISOString()}:r);
  setExtReqs(up); await save(`ext_requests_${emp.id}`,up,true);
  const gl=(await load("ext_requests_all",true))||[];
  await save("ext_requests_all",gl.map(r=>r.id===reqId?{...r,status:"rejected",rejectReason:rejectReason.trim(),reviewedAt:new Date().toISOString()}:r),true);
  toast("기한 연장이 반려되었습니다.","warning");
  setRejectModal(null); setRejectReason("");
}

  const {done,total,pct}=calcProgress(checks,tpl);
  const elapsed=daysBetween(emp.joinDate);
  const toolbarActive=!!selectedItem;
  // 이 사람 명단이 공용 명단과 달라졌는지 (항목을 지웠거나 더했거나 이름을 고친 경우)
  const isCustomTpl=JSON.stringify(tpl)!==JSON.stringify(initTpl);

  const cntAllExt=extReqs.length, cntPendingExt=extReqs.filter(r=>r.status==="pending").length, cntApprovedExt=extReqs.filter(r=>r.status==="approved").length;

 const cntRejectedExt=extReqs.filter(r=>r.status==="rejected").length;
  const EXT_TABS_ADMIN=[
    {key:"all",    icon:"📬", label:"전체",  count:cntAllExt,      color:"#2b8cff", activeBg:"rgba(37,99,235,.15)"},
    {key:"pending",icon:"⏳", label:"검토중", count:cntPendingExt,  color:"#F5A623", activeBg:"rgba(245,166,35,.15)"},
    {key:"approved",icon:"✅",label:"승인됨", count:cntApprovedExt, color:"#27AE60", activeBg:"rgba(39,174,96,.15)"},
    {key:"rejected",icon:"❌",label:"반려됨", count:cntRejectedExt, color:"#e5484d", activeBg:"rgba(232,69,69,.15)"},
  ];
const filteredExtReqs=extReqs.slice().reverse().filter(r=>{
    if(extPanel==="all")return true;
    if(extPanel==="pending")return r.status==="pending";
    if(extPanel==="approved")return r.status==="approved";
    if(extPanel==="rejected")return r.status==="rejected";
    return false;
  });

  return(<div>
    <div className="nx-detail">
      {/* ── 왼쪽: 사람 정보 ── */}
      <div>
        <button className="nx-back" onClick={onBack}>← 입사자 현황</button>
        <div><span className="nx-chip">Onboarding · {emp.empId||"-"}</span></div>
        <h1 className="nx-h1">{emp.name}</h1>
        <div className="nx-ring">
          <ProgressRing pct={pct} size={104} stroke={9} color={pct===100?"#22b07d":"#2b8cff"} textColor="#2a2d33" trackColor="#e3e8ef"/>
          <div><div className="a">{done} / {total} 항목 완료</div><div className="b">입사 {elapsed}일차</div></div>
        </div>
        <div className="nx-meta">
          <div><span className="k">부서</span><b>{emp.department}</b></div>
          <div><span className="k">직급</span><b>{emp.position}</b></div>
          <div><span className="k">입사일</span>
            {editJoinDate?(
              <b>
                <input type="date" value={newJoinDate} onChange={e=>setNewJoinDate(e.target.value)}
                  style={{padding:"5px 10px",borderRadius:99,border:"1.5px solid #2b8cff",fontSize:12,outline:"none",background:"#fff",color:"#151c2e"}}/>
                <button className="nx-btn p" onClick={applyJoinDate}>저장</button>
                <button className="nx-btn d" onClick={()=>{setEditJoinDate(false);setNewJoinDate(emp.joinDate);}}>취소</button>
              </b>
            ):(
              <b>{emp.joinDate}<button className="nx-btn d" onClick={()=>setEditJoinDate(true)}>변경</button></b>
            )}
          </div>
          {/* 점수는 인사팀 관리자가 로그인했을 때만 (Quiz 탭에서 로그인). 아니면 냈는지만 */}
          <div><span className="k">OJT 퀴즈</span>
            {quiz?(
              <b title={`${fmtDay(quiz.taken_at)} 제출`+(quiz.tries>1?` · ${quiz.tries}번 제출 중 가장 최근 결과`:"")}>
                {Math.round(Number(quiz.score)*10)/10} / {Math.round(Number(quiz.total)*10)/10}점
                <span style={{fontSize:12,fontWeight:600,color:"#6b7383"}}>{quiz.percent}% · {fmtDay(quiz.taken_at)}{quiz.tries>1?` (${quiz.tries}회)`:""}</span>
              </b>
            ):quizDone?(<b style={{fontWeight:700}} title="점수는 인사팀 업무 포털에서 열면 보입니다">제출 완료
                <span style={{fontSize:12,fontWeight:600,color:"#6b7383"}}>점수는 포털에서 열면 보임</span></b>
            ):(<b style={{color:"#a9b0bc",fontWeight:600}}>미제출</b>)}
          </div>
        </div>
        <div className="nx-dacts">
          <button className="nx-pillbtn" onClick={openBulkDue}>기한 일괄 변경</button>
          {isCustomTpl&&<button className="nx-pillbtn" onClick={()=>setResetConfirm(true)}>기본 명단으로</button>}
        </div>
        {cntAllExt>0&&(<div style={{marginTop:18}}>
          <div className="nx-reqs-l">기한 연장 요청</div>
          <div className="nx-dacts" style={{marginTop:8}}>
            {EXT_TABS_ADMIN.map(tab=>(
              <button key={tab.key} className={"nx-pillbtn"+(extPanel===tab.key?" on":"")} onClick={()=>handleExtTabClick(tab.key)} title={`연장요청 ${tab.label}`}>{tab.label}<b>{tab.count}</b></button>
            ))}
          </div>
        </div>)}
        <div className="nx-cap" style={{marginTop:24}}><div className="t">Checklist</div>
          <p>항목을 눌러 고른 뒤 위쪽 도구로 기한·메모·이름을 바꿉니다.<br/>왼쪽 동그라미를 누르면 완료 표시가 바뀝니다.</p></div>
      </div>

      {/* ── 오른쪽: 체크리스트 ── */}
      <div>
        {/* 기한 연장 요청 */}
        {extPanel!==null&&(
          <div className="nx-glass">
            <div className="nx-ttl">
              <div className="nx-k"><b>기한 연장 요청</b>{filteredExtReqs.length}건</div>
              <button className="nx-pillbtn" onClick={()=>setExtPanel(null)}>✕ 닫기</button>
            </div>
            {filteredExtReqs.length===0&&<div className="nx-empty">해당 항목이 없습니다.</div>}
            {filteredExtReqs.map(r=>{
              const si={pending:["검토중","#F5A623"],approved:["승인됨","#27AE60"],rejected:["반려됨","#e5484d"]}[r.status];
              return(<div key={r.id} className="nx-panel-row">
                <Badge text={si[0]} color={si[1]}/>
                <div style={{flex:1,minWidth:180}}>
                  <div style={{fontWeight:700,fontSize:13,color:"#2a2d33",marginBottom:2}}>{r.itemLabel}</div>
                  <div style={{fontSize:12,color:"#6b7a99"}}>{fmtD(r.currentDue)} → {fmtD(r.currentDue+r.requestDays)} ({r.requestDays}일 연장 요청)</div>
                  <div style={{fontSize:12,color:"#66718c",marginTop:2,fontStyle:"italic"}}>사유: {r.reason}</div>
                  <div style={{fontSize:11,color:"#bbb",marginTop:2}}>{fmtDT(r.createdAt)}{r.reviewedAt&&` · 검토: ${fmtDT(r.reviewedAt)}`}</div>
                </div>
                {r.status==="pending"&&(
                  <div style={{display:"flex",gap:7}}>
                    <button className="nx-btn p" onClick={()=>handleExtReq(r.id,"approved")}>승인</button>
                    <button className="nx-btn d" onClick={()=>handleExtReq(r.id,"rejected")}>반려</button>
                  </div>
                )}
              </div>);
            })}
          </div>
        )}

        {/* 도구줄 (항목을 고르면 쓸 수 있다) */}
        <div className="nx-toolbar">
          <div style={{fontSize:12,color:"#8a919e",fontWeight:600,marginRight:6,flex:1,minWidth:140}}>
            {selectedItem?<span style={{color:"#2b8cff"}}><strong>{selectedItem.label.slice(0,26)}{selectedItem.label.length>26?"…":""}</strong> 선택됨</span>
              :<span>항목을 클릭하여 선택 후 아이콘을 눌러 기능을 수행하세요</span>}
          </div>
          <IBtn icon="📅" label="기한" onClick={openItemDueModal} active={toolbarActive&&itemDueModal} disabled={!toolbarActive} color="#9B59B6"/>
          <IBtn icon="💬" label="메모" onClick={openNoteFromToolbar} disabled={!toolbarActive} color="#F5A623"/>
          <IBtn icon="✏️" label="이름수정" onClick={()=>{if(!selectedItem){toast("항목을 먼저 선택해주세요.","warning");return;} setEditItemId(selectedItem.itemId); setEditItemVal(selectedItem.label);}} disabled={!toolbarActive} color="#2b8cff"/>
          <IBtn icon="🗑" label="삭제" onClick={deleteFromToolbar} disabled={!toolbarActive} color="#e5484d"/>
          {selectedItem&&itemOverrides[selectedItem.itemId]!==undefined&&(
            <SBtn onClick={()=>clearItemDue(selectedItem.itemId)} bg="#f3eeff" color="#9B59B6" style={{fontSize:10,marginLeft:4}}>↩️ 기한초기화</SBtn>
          )}
          {selectedItem&&(<SBtn onClick={()=>setSelectedItem(null)} bg="#eef0f3" color="#66718c" style={{fontSize:10,marginLeft:4}}>✕ 선택해제</SBtn>)}
        </div>

        <div className="nx-glass">
          <div className="nx-ttl">
            <div className="nx-k"><b>체크리스트</b>{total}개 항목</div>
            <button className="nx-plus" onClick={()=>setAddCatModal(true)}><i>+</i>카테고리 추가</button>
          </div>
          {isCustomTpl&&(
            <div className="nx-notice">
              <span style={{fontSize:12,color:"#8a6d1f",fontWeight:600,flex:1,minWidth:200,lineHeight:1.6}}>
                이 명단은 <strong>{emp.name}</strong> 님에게만 적용되는 개인 명단입니다. 다른 분들 명단은 그대로입니다.
              </span>
              <SBtn onClick={()=>setResetConfirm(true)} bg="#fff3cc" color="#c07800" style={{fontSize:11}}>↩️ 기본 명단으로 되돌리기</SBtn>
            </div>
          )}
          {total>0&&<NxPickHead picks={picks} total={total}/>}
          {tpl.length===0&&<div className="nx-empty">카테고리가 없습니다.</div>}
          {tpl.map((cat,ci)=>{
            const catDone=cat.items.filter(i=>checks[i.id]).length;
            const overCount=cat.items.filter(i=>!checks[i.id]&&isOverdue(emp.joinDate,getEffDue(i.id,cat.dueDays,itemOverrides),false)).length;
            const folded=catFold.folded(cat.id);
            return(<div key={cat.id}>
              <div className={"nx-cathead"+(ci===0?" first":"")}>
                <div style={{display:"flex",alignItems:"center",gap:9,flex:1,minWidth:200,flexWrap:"wrap"}}>
                  <div style={{width:4,height:20,background:cat.color,borderRadius:2,flexShrink:0}}/>
                  {editCatId===cat.id?(
                    <div style={{display:"flex",gap:5,alignItems:"center"}}>
                      <input value={editCatVal} onChange={e=>setEditCatVal(e.target.value)}
                        style={{padding:"4px 12px",borderRadius:99,border:"1.5px solid #2b8cff",fontSize:14,fontWeight:700,outline:"none",width:170}}/>
                      <SBtn onClick={applyRenameCat} bg="#2b8cff" color="#fff">저장</SBtn>
                      <SBtn onClick={()=>setEditCatId(null)} bg="#eef0f3" color="#66718c">취소</SBtn>
                    </div>
                  ):(
                    <div style={{display:"flex",alignItems:"center",gap:6}}>
                      <span style={{fontWeight:800,fontSize:15,color:"#2a2d33"}}>{cat.category}</span>
                      <NxFold folded={folded} onClick={()=>catFold.toggle(cat.id)}/>
                      <SBtn onClick={()=>{setEditCatId(cat.id);setEditCatVal(cat.category);}} bg="#eef0f3" color="#66718c" style={{fontSize:10}}>✏️</SBtn>
                    </div>
                  )}
                  {catDueEdit?.catId===cat.id?(
                    <div style={{display:"flex",gap:5,alignItems:"center"}}>
                      <span style={{fontSize:12,color:"#66718c"}}>{parseInt(catDueEdit.val)<0?"D":"D+"}</span>
                      <input type="number" value={catDueEdit.val} onChange={e=>setCatDueEdit(p=>({...p,val:e.target.value}))}
                        style={{width:68,padding:"4px 10px",borderRadius:99,border:"1.5px solid #F5A623",fontSize:12,outline:"none"}}/>
                      <SBtn onClick={applyCatDue} bg="#F5A623" color="#fff">저장</SBtn>
                      <SBtn onClick={()=>setCatDueEdit(null)} bg="#eef0f3" color="#66718c">취소</SBtn>
                    </div>
                  ):(
                    <div style={{display:"flex",alignItems:"center",gap:5}}>
                      <Badge text={cat.dueDays < 0 ? `D${cat.dueDays}` : `D+${cat.dueDays}`} color={cat.color}/>
                      <SBtn onClick={()=>setCatDueEdit({catId:cat.id,val:String(cat.dueDays)})} bg="#eef0f3" color="#66718c" style={{fontSize:10}}>✏️ 기한</SBtn>
                    </div>
                  )}
                </div>
                <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                  {overCount>0&&<Badge text={`기한초과 ${overCount}개`} color="#e5484d"/>}
                  <NxCatCount done={catDone} total={cat.items.length}/>
                  <SBtn onClick={()=>setAddItemCatId(cat.id)} bg="#eaf2ff" color="#1f6fe0">＋ 항목추가</SBtn>
                  <SBtn onClick={()=>confirmDeleteCat(cat.id,cat.category)} bg="#eef0f3" color="#7b8494">카테고리삭제</SBtn>
                </div>
              </div>

              {!folded&&cat.items.length===0&&<div style={{padding:"14px",textAlign:"center",color:"#b9bfc9",fontSize:13}}>항목이 없습니다.</div>}
              {!folded&&cat.items.map(item=>{
                const done=!!checks[item.id];
                const effDue=getEffDue(item.id,cat.dueDays,itemOverrides);
                const over=isOverdue(emp.joinDate,effDue,done);
                const hasOv=itemOverrides[item.id]!==undefined;
                const note=notes[item.id];
                const isSelected=selectedItem?.itemId===item.id;
                const pendingExt=extReqs.find(r=>r.itemId===item.id&&r.status==="pending");
                const isPicked=!!picks.picked[item.id];
                return(<div key={item.id} className="nx-pickrow">
                  <div className="nx-pickcell"><NxPick on={isPicked} onClick={()=>picks.toggle(item.id)} title="일괄 처리할 항목으로 선택"/></div>
                  <div className="nx-pickbody">
                  <div className={"nx-item"+(done?" done":"")+(isSelected?" sel":"")+(over&&!done?" over":"")+(isPicked?" picked":"")}
                    onClick={()=>setSelectedItem(isSelected?null:{itemId:item.id,catId:cat.id,label:item.label,catDueDays:cat.dueDays})}>
                    <span className="nx-ck" onClick={e=>{e.stopPropagation();adminToggle(item.id);}} title="완료 표시 — 누르면 완료/미완료가 바뀝니다"/>
                    {editItemId===item.id?(
                      <div style={{flex:1,display:"flex",gap:5,alignItems:"center"}} onClick={e=>e.stopPropagation()}>
                        <input value={editItemVal} onChange={e=>setEditItemVal(e.target.value)} autoFocus
                          onKeyDown={e=>e.key==="Enter"&&applyEditItemLabel(cat.id)}
                          style={{flex:1,padding:"5px 12px",borderRadius:99,border:"1.5px solid #2b8cff",fontSize:13,outline:"none"}}/>
                        <SBtn onClick={()=>applyEditItemLabel(cat.id)} bg="#2b8cff" color="#fff" style={{fontSize:11}}>저장</SBtn>
                        <SBtn onClick={()=>setEditItemId(null)} bg="#eef0f3" color="#66718c" style={{fontSize:11}}>취소</SBtn>
                      </div>
                    ):(
                      <span className="tx">{item.label}</span>
                    )}
                    {item.id===OJT_QUIZ_ITEM_ID&&<Badge text={quiz||quizDone?"퀴즈 제출 · 자동 체크":"퀴즈를 내면 자동 체크"} color="#2b8cff"/>}
                    {hasOv&&<Badge text={`${fmtD(effDue)} (개별)`} color="#9B59B6"/>}
                    {over&&!done&&<Badge text="기한초과" color="#e5484d"/>}
                    {pendingExt&&<Badge text="연장요청" color="#F5A623"/>}
                    {note&&<span title="메모 있음" style={{fontSize:14}}>💬</span>}
                    {isSelected&&<span style={{fontSize:10,color:"#2b8cff",fontWeight:700}}>선택됨</span>}
                    <AttachBtn itemId={item.id} empId={emp.id} prefix="on"/>
                    <SBtn onClick={e=>{e.stopPropagation();confirmDeleteItem(cat.id,item.id,item.label);}}
                      bg="#eef0f3" color="#8a94ab" style={{fontSize:11,padding:"5px 9px",marginLeft:6,minWidth:32}}
                      title={`${emp.name} 님 명단에서만 이 항목 빼기 (되살릴 수 있습니다)`}>🗑</SBtn>
                  </div>
                  {note&&(
                    <div className="nx-note">
                      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:3}}>
                        <span style={{fontSize:11,fontWeight:700,color:"#F5A623"}}>💬 인사팀 메모</span>
                        <div style={{display:"flex",gap:5,alignItems:"center"}}>
                          <span style={{fontSize:10,color:"#bbb"}}>{fmtDT(note.updatedAt)}</span>
                          <SBtn onClick={()=>{setNoteModal({itemId:item.id,label:item.label});setNoteText(note.text);}} bg="#fff3cc" color="#c07800" style={{fontSize:10,padding:"2px 8px"}}>수정</SBtn>
                          <SBtn onClick={()=>deleteNote(item.id)} bg="#fff0f0" color="#cc8888" style={{fontSize:10,padding:"2px 8px"}}>삭제</SBtn>
                        </div>
                      </div>
                      <div style={{fontSize:13,color:"#5a4a20",lineHeight:1.6,whiteSpace:"pre-wrap"}}>{note.text}</div>
                    </div>
                  )}
                  </div>
                </div>);
              })}
            </div>);
          })}
        </div>

        {trash.length>0&&(
          <div className="nx-glass">
            <div className="nx-ttl" style={{minHeight:0}}>
              <div className="nx-k"><b>뺀 항목</b>{trash.length}개 · 되살리면 체크·메모·첨부도 그대로 돌아옵니다</div>
            </div>
            {trash.map((t,i)=>(
              <div key={(t.node?.id||"")+"_"+i} className="nx-panel-row" style={{alignItems:"center"}}>
                <span style={{fontSize:13.5,color:"#4a4f58",flex:"1 1 140px"}}>{t.node?.label}</span>
                <Badge text={t.catName} color="#8a94ab"/>
                <button className="nx-btn e" onClick={()=>restoreTrash(t)}>되살리기</button>
              </div>
            ))}
          </div>
        )}
        <NxBulkBar count={picks.ids.length} onSet={bulkSet} onClear={picks.clear}
          onRename={()=>setBulkRenameOpen(true)} onDelete={()=>setBulkDelConfirm(true)}/>
      </div>
    </div>

    {/* ── MODALS ── */}
    {bulkDelConfirm&&<ConfirmDialog onYes={bulkDelete} onNo={()=>setBulkDelConfirm(false)} yesLabel={`${pickedItems.length}개 삭제`} noLabel="취소"
      message={<><strong>{emp.name}</strong> 님의 명단에서<br/>
        고른 <strong>{pickedItems.length}개 항목</strong>{picks.all?" (전체)":""}을 지웁니다.<br/>
        <span style={{fontSize:13,fontWeight:500,color:"#66718c"}}>다른 분들 명단에는 그대로 남고, 아래 ‘뺀 항목’ 에서 되살릴 수 있습니다.</span></>}/>}
    {bulkRenameOpen&&<NxBulkRename items={pickedItems} who={emp.name} onSave={bulkRename} onClose={()=>setBulkRenameOpen(false)}/>}
    {deleteConfirm&&<ConfirmDialog onYes={executeDelete} onNo={()=>setDeleteConfirm(null)} yesLabel="삭제" noLabel="취소"
      message={<><strong>{emp.name}</strong> 님의 명단에서<br/>
        <strong>“{deleteConfirm.label}”</strong> {deleteConfirm.type==="item"?"항목을":"카테고리와 그 안의 항목을 모두"} 지웁니다.<br/>
        <span style={{fontSize:13,fontWeight:500,color:"#66718c"}}>다른 분들 명단에는 그대로 남습니다.</span></>}/>}
    {resetConfirm&&<ConfirmDialog onYes={resetTpl} onNo={()=>setResetConfirm(false)}
      yesColor="#F5A623" yesLabel="되돌리기" noLabel="취소"
      message={<><strong>{emp.name}</strong> 님의 명단을 회사 기본 명단으로 되돌립니다.<br/>
        <span style={{fontSize:13,fontWeight:500,color:"#66718c"}}>이 분에게만 했던 항목·카테고리 추가·삭제·이름 수정과 카테고리 기한이 기본값으로 돌아갑니다. 이 분에게만 더했던 항목은 아래 ‘뺀 항목’ 에 담아 두니 다시 살릴 수 있습니다. 체크 기록·메모·첨부파일·항목별 개별 기한은 그대로 남습니다.</span></>}/>}

    {addItemCatId&&(
      <Modal title="항목 추가" onClose={()=>{setAddItemCatId(null);setNewItemLabel("");}}>
        <Field label="항목명"><FI value={newItemLabel} onChange={e=>setNewItemLabel(e.target.value)} placeholder="예: 사원증 수령 확인" onKeyDown={e=>e.key==="Enter"&&applyAddItem()}/></Field>
        <div style={{display:"flex",gap:10,marginTop:8}}><PBtn onClick={applyAddItem} style={{flex:1}}>추가</PBtn><OBtn onClick={()=>{setAddItemCatId(null);setNewItemLabel("");}} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}
    {addCatModal&&(
      <Modal title="카테고리 추가" onClose={()=>setAddCatModal(false)}>
        <Field label="카테고리명"><FI value={newCat.category} onChange={e=>setNewCat(p=>({...p,category:e.target.value}))} placeholder="예: 수습 3개월 이내"/></Field>
        <Field label="제출기한 (입사 후 일수)"><FI type="number" value={newCat.dueDays} onChange={e=>setNewCat(p=>({...p,dueDays:e.target.value}))} placeholder="예: 90"/></Field>
        <Field label="색상"><div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:4}}>{CAT_COLORS.map(c=><button key={c} onClick={()=>setNewCat(p=>({...p,color:c}))} style={{width:28,height:28,borderRadius:"50%",background:c,cursor:"pointer",border:newCat.color===c?"3px solid #151c2e":"2px solid transparent"}}/>)}</div></Field>
        <div style={{display:"flex",gap:10,marginTop:16}}><PBtn onClick={applyAddCat} style={{flex:1}}>추가</PBtn><OBtn onClick={()=>setAddCatModal(false)} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}

    {/* Bulk Due — applies ONLY to this employee via item-level overrides */}
    {bulkDueModal&&(
      <Modal title={`📅 제출기한 일괄 변경 — ${emp.name}`} onClose={()=>setBulkDueModal(false)} width={500}>
        <div style={{background:"#f0f8ff",border:"1px solid #2b8cff20",borderRadius:8,padding:"9px 13px",fontSize:12,color:"#2b8cff",marginBottom:14}}>
          ℹ️ 이 변경은 <strong>{emp.name}</strong> 에게만 적용됩니다. (항목별 개별 기한으로 저장)
        </div>
        <div style={{display:"flex",gap:0,marginBottom:18,borderRadius:10,overflow:"hidden",border:"1.5px solid #e3e9f2"}}>
          {[{l:"일수 증감",v:"delta"},{l:"직접 입력",v:"absolute"}].map(t=>(
            <button key={t.v} onClick={()=>setBulkDueMode(t.v)} style={{flex:1,padding:"10px",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,fontFamily:"inherit",background:bulkDueMode===t.v?"#9B59B6":"#f8faff",color:bulkDueMode===t.v?"#fff":"#66718c"}}>{t.l}</button>
          ))}
        </div>
        {bulkDueMode==="delta"?(
          <>
            <div style={{background:"#f4f7fb",borderRadius:10,padding:"12px 14px",marginBottom:14}}>
              {tpl.map(c=>{
                const preview=parseInt(bulkDueDelta);
                return(<div key={c.id} style={{display:"flex",justifyContent:"space-between",fontSize:13,padding:"5px 0",borderBottom:"1px solid #e8ecf0"}}>
                  <span style={{color:"#151c2e",fontWeight:600}}>{c.category}</span>
                  <div style={{display:"flex",gap:6,alignItems:"center"}}>
                    <Badge text={fmtD(c.dueDays)} color={c.color}/>
                    {!isNaN(preview)&&preview!==0&&<span style={{fontSize:11,color:"#66718c"}}>→ {fmtD(c.dueDays+preview)}</span>}
                  </div>
                </div>);
              })}
            </div>
            <Field label="증감 일수 (양수: 늘리기, 음수: 줄이기)"><FI type="number" value={bulkDueDelta} onChange={e=>setBulkDueDelta(e.target.value)} placeholder="예: +7 또는 -3"/></Field>
            <div style={{display:"flex",gap:10,marginTop:4}}><PBtn onClick={applyBulkDueDelta} color="#9B59B6" style={{flex:1}}>적용</PBtn><OBtn onClick={()=>setBulkDueModal(false)} style={{flex:1}}>취소</OBtn></div>
          </>
        ):(
          <>
            {tpl.map(c=><Field key={c.id} label={c.category}><div style={{display:"flex",alignItems:"center",gap:8}}><span style={{fontSize:13,color:"#66718c",minWidth:24}}>D+</span><FI type="number" value={bulkDueValues[c.id]||""} onChange={e=>setBulkDueValues(p=>({...p,[c.id]:e.target.value}))}/></div></Field>)}
            <div style={{display:"flex",gap:10,marginTop:4}}><PBtn onClick={applyBulkDueAbsolute} color="#9B59B6" style={{flex:1}}>적용</PBtn><OBtn onClick={()=>setBulkDueModal(false)} style={{flex:1}}>취소</OBtn></div>
          </>
        )}
      </Modal>
    )}

    {itemDueModal&&selectedItem&&(
      <Modal title={`📅 개별 기한 변경`} onClose={()=>setItemDueModal(false)} width={400}>
        <div style={{background:"#f8faff",borderRadius:10,padding:"11px 14px",marginBottom:14,fontSize:13}}>
          <div style={{fontWeight:700,color:"#151c2e",marginBottom:4}}>{selectedItem.label}</div>
          카테고리 기본: <strong>{fmtD(selectedItem.catDueDays)}</strong> · 현재 기한: <strong>{fmtD(getEffDue(selectedItem.itemId,selectedItem.catDueDays,itemOverrides))}</strong>
        </div>
        <Field label="변경할 기한 (입사 후 일수)">
          <div style={{display:"flex",alignItems:"center",gap:8}}><span style={{fontSize:14,color:"#66718c",fontWeight:600}}>D+</span><FI type="number" value={itemDueVal} onChange={e=>setItemDueVal(e.target.value)}/></div>
        </Field>
        <div style={{display:"flex",gap:10,marginTop:4}}><PBtn onClick={applyItemDue} color="#9B59B6" style={{flex:1}}>적용</PBtn><OBtn onClick={()=>setItemDueModal(false)} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}


    {noteModal&&(
      <Modal title={`💬 인사팀 메모`} onClose={()=>{setNoteModal(null);setNoteText("");}} titleColor="#c07800">
        <div style={{background:"#fffbf0",border:"1px solid #F5A62330",borderRadius:8,padding:"8px 12px",fontSize:12,color:"#9a7020",marginBottom:12}}>
          ℹ️ 이 메모는 직원 체크리스트 화면에도 즉시 표시됩니다.
        </div>
        <div style={{fontSize:13,fontWeight:600,color:"#151c2e",marginBottom:10}}>{noteModal.label}</div>
        <Field label="메모 내용"><textarea value={noteText} onChange={e=>setNoteText(e.target.value)} placeholder="안내사항, 주의사항 등을 입력하세요." style={{width:"100%",height:120,padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",boxSizing:"border-box",resize:"vertical",fontFamily:"inherit",lineHeight:1.6}}/></Field>
        <div style={{display:"flex",gap:10,marginTop:4}}><PBtn onClick={saveNote} color="#F5A623" style={{flex:1}}>💬 저장</PBtn><OBtn onClick={()=>{setNoteModal(null);setNoteText("");}} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}
    {rejectModal&&(
  <Modal title="❌ 반려 사유 입력" onClose={()=>{setRejectModal(null);setRejectReason("");}} titleColor="#e5484d">
    <div style={{background:"#fff0f0",border:"1px solid #e5484d30",borderRadius:8,padding:"9px 13px",fontSize:12,color:"#e5484d",marginBottom:14}}>
      ⚠️ 반려 사유는 입사자 화면에 즉시 표시됩니다.
    </div>
    <Field label="반려 사유 (필수)">
      <textarea value={rejectReason} onChange={e=>setRejectReason(e.target.value)} placeholder="반려 사유를 상세히 입력해주세요." autoFocus
        style={{width:"100%",height:110,padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",boxSizing:"border-box",resize:"vertical",fontFamily:"inherit",lineHeight:1.6}}/>
    </Field>
    <div style={{display:"flex",gap:10,marginTop:4}}>
      <PBtn onClick={submitReject} color="#e5484d" style={{flex:1}}>❌ 반려 확정</PBtn>
      <OBtn onClick={()=>{setRejectModal(null);setRejectReason("");}} style={{flex:1}}>취소</OBtn>
    </div>
  </Modal>
)}
  </div>);
}

// ─────────────────────────────────────────────────────────
// OFFBOARDING DETAIL
// ─────────────────────────────────────────────────────────
function OffboardingDetail({employee, checks:initChecks, tpl:initTpl, onBack, isAdmin=false}){
  const [checks,setChecks]=useState(initChecks);
  const [tpl,setTpl]=useState(initTpl);
  const [itemOverrides,setItemOverrides]=useState({});
  const [notes,setNotes]=useState({});
  const [extReqs,setExtReqs]=useState([]);
  const [extPanel,setExtPanel]=useState(null);
  const [extModal,setExtModal]=useState(null);
  const [extDays,setExtDays]=useState("");
  const [extReason,setExtReason]=useState("");
  const [editDueId,setEditDueId]=useState(null);
  const [editDueVal,setEditDueVal]=useState("");
  const [addItemModal,setAddItemModal]=useState(false);
  const [newItemLabel,setNewItemLabel]=useState("");
  const [deleteConfirm,setDeleteConfirm]=useState(null);
  const [noteModal,setNoteModal]=useState(null);
  const [noteText,setNoteText]=useState("");
  const [showSurvey,setShowSurvey]=useState(false);
  const [surveyDone,setSurveyDone]=useState(false);
  const [survey,setSurvey]=useState(null);
  const picks=usePicks(tpl.flatMap(c=>c.items.map(i=>i.id)));   // 일괄 처리 대상 (네모 체크, 관리자 화면 전용)
  const [bulkDelConfirm,setBulkDelConfirm]=useState(false);
  const [bulkRenameOpen,setBulkRenameOpen]=useState(false);
  const catFold=useCatFold(tpl,checks);                           // 전부 완료된 카테고리는 접어 둔다

  useEffect(()=>{
    Promise.all([
      load(`off_item_overrides_${employee.id}`,true),
      load(`off_notes_${employee.id}`,true),
      load(`off_ext_requests_${employee.id}`,true),
      load(`survey_off_${employee.id}`,true),
      isAdmin ? load(`off_emp_tpl_${employee.id}`,true) : Promise.resolve(null),
    ]).then(([ov,n,er,sv,empTpl])=>{
      setItemOverrides(ov||{}); setNotes(n||{}); setExtReqs(er||[]);
      if(sv){if(!sv.reloginApproved)setSurveyDone(true);setSurvey(sv);}
      if(empTpl) setTpl(empTpl);
    });
  },[employee.id,isAdmin]);

  async function toggle(id){
    const next={...checks,[id]:!checks[id]};
    setChecks(next); await save(`off_checks_${employee.id}`,next,true);
    if(next[id])toast("✅ 항목 완료!","success");
  }
  // 고른 항목만 한 번에 완료/미완료로
  async function bulkSet(val){
    if(!picks.ids.length)return;
    const {next,n,msg}=bulkChecks(checks,picks.ids,val);
    picks.clear();
    if(n){setChecks(next); await save(`off_checks_${employee.id}`,next,true);}
    toast(msg,n?"success":"info");
  }
  async function updOv(next){setItemOverrides(next); await save(`off_item_overrides_${employee.id}`,next,true);}
  async function updTpl(next){setTpl(next); await save(isAdmin?`off_emp_tpl_${employee.id}`:"offboarding_template",next,true);}
  async function updNotes(next){setNotes(next); await save(`off_notes_${employee.id}`,next,true);}

  async function submitExt(){
    const d=parseInt(extDays);
    if(!d||d<=0){toast("연장 일수를 올바르게 입력하세요.","warning");return;}
    if(!extReason.trim()){toast("사유를 입력해주세요.","warning");return;}
    const effDue=itemOverrides[extModal.item.id]??extModal.catDueDays;
    const req={id:uid(),itemId:extModal.item.id,itemLabel:extModal.item.label,empId:employee.id,
      empName:employee.name,department:employee.department,currentDue:effDue,requestDays:d,
      reason:extReason.trim(),status:"pending",createdAt:new Date().toISOString()};
    const next=[...extReqs,req]; setExtReqs(next);
    await save(`off_ext_requests_${employee.id}`,next,true);
    const gl=(await load("off_ext_requests_all",true))||[];
    await save("off_ext_requests_all",[...gl,req],true);
    toast("기한 연장 요청이 인사팀에 전달되었습니다.","success");
    setExtModal(null); setExtDays(""); setExtReason("");
  }

  function applyDue(){
    const v=parseInt(editDueVal); if(isNaN(v)||v<0){toast("0 이상의 숫자를 입력하세요.","warning");return;}
    updOv({...itemOverrides,[editDueId]:v===0?0:-v}); setEditDueId(null); toast("기한이 저장되었습니다.","success");
  }

  function addItem(){
    if(!newItemLabel.trim()){toast("항목명을 입력하세요.","warning");return;}
    const firstCat=tpl[0]; if(!firstCat){toast("카테고리가 없습니다.","warning");return;}
    updTpl(tpl.map((c,i)=>i===0?{...c,items:[...c.items,{id:uid(),label:newItemLabel.trim()}]}:c));
    setNewItemLabel(""); setAddItemModal(false); toast("항목이 추가되었습니다.","success");
  }

  function deleteItem(catId,itemId){
    updTpl(tpl.map(c=>c.id===catId?{...c,items:c.items.filter(i=>i.id!==itemId)}:c));
    const nextOv={...itemOverrides}; delete nextOv[itemId]; updOv(nextOv);
    const nextN={...notes}; delete nextN[itemId]; updNotes(nextN);
    setDeleteConfirm(null); toast("항목이 삭제되었습니다.","info");
  }
  // 고른 항목을 한 번에 삭제 — 하나씩 지울 때와 같이 개별 기한·메모도 함께 지운다 (퇴사자 쪽은 보관함이 없다, 2026-12-08)
  async function bulkDelete(){
    setBulkDelConfirm(false);
    const 고른것=new Set(picks.ids); if(!고른것.size)return;
    const nextOv={...itemOverrides}, nextN={...notes};
    고른것.forEach(id=>{delete nextOv[id]; delete nextN[id];});
    picks.clear();
    await updTpl(tpl.map(c=>({...c,items:c.items.filter(i=>!고른것.has(i.id))})));
    await updOv(nextOv); await updNotes(nextN);
    toast(`${고른것.size}개 항목이 삭제되었습니다.`,"info");
  }
  // 고른 항목 이름을 한 번에 고치기
  async function bulkRename(names){
    setBulkRenameOpen(false);
    const n=Object.keys(names).length; if(!n)return;
    picks.clear();
    await updTpl(tpl.map(c=>({...c,items:c.items.map(i=>names[i.id]!==undefined?{...i,label:names[i.id]}:i)})));
    toast(`${n}개 항목의 이름을 바꿨습니다.`,"success");
  }


  async function saveNote(){
    if(!noteText.trim()){toast("메모 내용을 입력하세요.","warning");return;}
    await updNotes({...notes,[noteModal.id]:{text:noteText.trim(),updatedAt:new Date().toISOString()}});
    setNoteModal(null); setNoteText(""); toast("메모가 저장되었습니다.","success");
  }

  async function deleteNote(itemId){
    const next={...notes}; delete next[itemId]; await updNotes(next); toast("메모가 삭제되었습니다.","info");
  }

  const allItems=tpl.flatMap(cat=>cat.items.map(item=>({...item,catDueDays:cat.dueDays,catColor:cat.color,catId:cat.id})));
  const firstCatId=tpl.find(c=>c.items.length>0)?.id;
  const elapsed=daysBetween(employee.leaveDate);
  const {done,total,pct}=calcProgress(checks,tpl);
  const cntAll=extReqs.length, cntPending=extReqs.filter(r=>r.status==="pending").length;
  const cntApproved=extReqs.filter(r=>r.status==="approved").length, cntRejected=extReqs.filter(r=>r.status==="rejected").length;
  const EXT_TABS=[
    {key:"all",    icon:"📬",label:"전체",  count:cntAll,      color:"#fff",activeBg:"rgba(255,255,255,.25)"},
    {key:"pending",icon:"⏳",label:"검토중", count:cntPending,  color:"#F5A623",activeBg:"rgba(245,166,35,.22)"},
    {key:"approved",icon:"✅",label:"승인됨",count:cntApproved, color:"#27AE60",activeBg:"rgba(39,174,96,.22)"},
    {key:"rejected",icon:"❌",label:"반려됨",count:cntRejected, color:"#e5484d",activeBg:"rgba(232,69,69,.22)"},
  ];
  const filteredReqs=extReqs.slice().reverse().filter(r=>extPanel==="all"||r.status===extPanel);

  return(<div>
    <div className="nx-detail">
      {/* ── 왼쪽: 사람 정보 ── */}
      <div>
        <button className="nx-back" onClick={onBack}>{isAdmin?"← 퇴사자 현황":"← 돌아가기"}</button>
        <div><span className="nx-chip">Offboarding · {employee.empId||"-"}</span></div>
        <h1 className="nx-h1">{employee.name}</h1>
        <div className="nx-ring">
          <ProgressRing pct={pct} size={104} stroke={9} color={pct===100?"#22b07d":"#2b8cff"} textColor="#2a2d33" trackColor="#e3e8ef"/>
          <div><div className="a">{done} / {total} 항목 완료</div><div className="b">퇴사일 기준 {fmtD(elapsed)}</div></div>
        </div>
        <div className="nx-meta">
          <div><span className="k">부서</span><b>{employee.department}</b></div>
          <div><span className="k">직급</span><b>{employee.position}</b></div>
          <div><span className="k">퇴사일</span><b>{employee.leaveDate}</b></div>
        </div>
        {!isAdmin&&cntAll>0&&(<div style={{marginTop:18}}>
          <div className="nx-reqs-l">기한 연장 요청 현황</div>
          <div className="nx-dacts" style={{marginTop:8}}>
            {EXT_TABS.map(tab=>(
              <button key={tab.key} className={"nx-pillbtn"+(extPanel===tab.key?" on":"")} onClick={()=>setExtPanel(p=>p===tab.key?null:tab.key)} title={`${tab.label} (${tab.count}건)`}>{tab.label}<b>{tab.count}</b></button>
            ))}
          </div>
        </div>)}
        <div className="nx-cap" style={{marginTop:24}}><div className="t">Checklist</div>
          <p>항목을 누르면 완료 표시가 바뀝니다.<br/>기한·메모·첨부는 각 줄 오른쪽에서 관리합니다.</p></div>
      </div>

      {/* ── 오른쪽: 체크리스트 ── */}
      <div>
        {!isAdmin&&extPanel!==null&&cntAll>0&&(
          <div className="nx-glass">
            <div className="nx-ttl">
              <div className="nx-k"><b>기한 연장 요청</b>{filteredReqs.length}건</div>
              <button className="nx-pillbtn" onClick={()=>setExtPanel(null)}>✕ 닫기</button>
            </div>
            {filteredReqs.length===0&&<div className="nx-empty">해당 항목이 없습니다.</div>}
            {filteredReqs.map(r=>{
              const si={pending:["검토중","#F5A623"],approved:["승인됨","#27AE60"],rejected:["반려됨","#e5484d"]}[r.status];
              return(<div key={r.id} className="nx-panel-row" style={{display:"block"}}>
                <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                  <Badge text={si[0]} color={si[1]}/>
                  <span style={{fontWeight:700,fontSize:13,color:"#2a2d33",flex:1}}>{r.itemLabel}</span>
                  {r.status==="approved"&&<Badge text={`${fmtD(r.currentDue+r.requestDays)} (연장 확정)`} color="#27AE60"/>}
                </div>
                <div style={{fontSize:12,color:"#66718c",marginTop:5}}>{fmtD(r.currentDue)} → {fmtD(r.currentDue+r.requestDays)} ({r.requestDays}일 연장)</div>
                <div style={{fontSize:12,color:"#6b7a99",marginTop:2,fontStyle:"italic"}}>사유: {r.reason}</div>
                {r.status==="rejected"&&r.rejectReason&&<div style={{fontSize:12,color:"#e5484d",marginTop:4,background:"#fff0f0",borderRadius:12,padding:"5px 11px"}}>💬 반려 사유: {r.rejectReason}</div>}
                <div style={{fontSize:11,color:"#bbb",marginTop:3}}>{fmtDT(r.createdAt)}</div>
              </div>);
            })}
          </div>
        )}

        <div className="nx-glass">
          <div className="nx-ttl">
            <div className="nx-k"><b>체크리스트</b>{total}개 항목</div>
            <button className="nx-plus" onClick={()=>setAddItemModal(true)}><i>+</i>항목 추가</button>
          </div>
          {isAdmin&&allItems.length>0&&<NxPickHead picks={picks} total={allItems.length}/>}
          {allItems.length===0&&<div className="nx-empty">항목이 없습니다.</div>}
          {tpl.map(cat=>{
            // 카테고리 제목 줄 + 자동 접힘 (2026-12-09, 입사자 화면과 같은 방식). 항목이 없는 카테고리는 전처럼 보이지 않는다
            const catItems=allItems.filter(i=>i.catId===cat.id);
            if(!catItems.length)return null;
            const folded=catFold.folded(cat.id);
            const catDone=catItems.filter(i=>checks[i.id]).length;
            const overCount=catItems.filter(i=>isOverdue(employee.leaveDate,itemOverrides[i.id]??cat.dueDays,!!checks[i.id])).length;
            return(<div key={cat.id}>
              <div className={"nx-cathead"+(cat.id===firstCatId?" first":"")}>
                <div style={{display:"flex",alignItems:"center",gap:6,flex:1,minWidth:200}}>
                  <div style={{width:4,height:20,background:cat.color,borderRadius:2,flexShrink:0,marginRight:3}}/>
                  <span style={{fontWeight:800,fontSize:15,color:"#2a2d33"}}>{cat.category}</span>
                  <NxFold folded={folded} onClick={()=>catFold.toggle(cat.id)}/>
                </div>
                <div style={{display:"flex",alignItems:"center",gap:6}}>
                  {overCount>0&&<Badge text={`기한초과 ${overCount}개`} color="#e5484d"/>}
                  <NxCatCount done={catDone} total={catItems.length}/>
                </div>
              </div>
          {!folded&&catItems.map(item=>{
            const isDone=!!checks[item.id];
            const effDue=itemOverrides[item.id]??item.catDueDays;
            const over=isOverdue(employee.leaveDate,effDue,isDone);
            const isEditing=editDueId===item.id;
            const note=notes[item.id];
            const isPicked=isAdmin&&!!picks.picked[item.id];
            return(<div key={item.id} className={isAdmin?"nx-pickrow":undefined}>
              {isAdmin&&<div className="nx-pickcell"><NxPick on={isPicked} onClick={()=>picks.toggle(item.id)} title="일괄 처리할 항목으로 선택"/></div>}
              <div className="nx-pickbody">
              <div className={"nx-item"+(isDone?" done":"")+(over&&!isDone?" over":"")+(isPicked?" picked":"")} onClick={()=>toggle(item.id)}>
                <span className="nx-ck" title="완료 표시 — 줄을 누르면 완료/미완료가 바뀝니다"/>
                <span className="tx">{item.label}</span>
                {over&&!isDone&&<Badge text="기한초과" color="#e5484d"/>}
                {note&&<span title="메모 있음" style={{fontSize:13}}>💬</span>}
                {!isAdmin&&(()=>{
                  const pendingReq=extReqs.find(r=>r.itemId===item.id&&r.status==="pending");
                  const approvedReq=extReqs.find(r=>r.itemId===item.id&&r.status==="approved");
                  return(<>
                    {approvedReq&&<Badge text={`✅ 연장: ${fmtD(approvedReq.currentDue+approvedReq.requestDays)}`} color="#27AE60"/>}
                    {pendingReq&&<Badge text="연장요청중" color="#F5A623"/>}
                    {!isDone&&!pendingReq&&(
                      <SBtn onClick={e=>{e.stopPropagation();setExtModal({item,catDueDays:item.catDueDays});}}
                        bg={over?"#FFF3CD":"#eef0f3"} hoverBg={over?"#ffe8a0":"#e4eaf8"} color={over?"#9a7020":"#66718c"} style={{fontSize:11}}>⏰ 기한연장요청</SBtn>
                    )}
                  </>);
                })()}
                {isAdmin&&(isEditing?(
                  <div style={{display:"flex",gap:5,alignItems:"center"}} onClick={e=>e.stopPropagation()}>
                    <span style={{fontSize:11,color:"#66718c"}}>D-</span>
                    <input type="number" min={0} value={editDueVal} autoFocus onChange={e=>setEditDueVal(e.target.value)}
                      onKeyDown={e=>e.key==="Enter"&&applyDue()}
                      style={{width:60,padding:"4px 9px",borderRadius:99,border:"1.5px solid #2b8cff",fontSize:12,outline:"none"}}/>
                    <SBtn onClick={applyDue} bg="#2b8cff" color="#fff" style={{fontSize:10}}>저장</SBtn>
                    <SBtn onClick={()=>setEditDueId(null)} bg="#eef0f3" color="#66718c" style={{fontSize:10}}>취소</SBtn>
                  </div>
                ):(
                  <div onClick={e=>{e.stopPropagation();setEditDueId(item.id);setEditDueVal(String(Math.abs(effDue)));}}
                    style={{cursor:"pointer",display:"flex",alignItems:"center",gap:3}} title="기한 바꾸기">
                    <Badge text={effDue===0?"D+0":`D-${Math.abs(effDue)}`} color={itemOverrides[item.id]!==undefined?"#9B59B6":item.catColor}/>
                    <span style={{fontSize:10,color:"#b0c0d8"}}>✏️</span>
                  </div>
                ))}
                {!isAdmin&&<Badge text={effDue===0?"D+0":`D-${Math.abs(effDue)}`} color={itemOverrides[item.id]!==undefined?"#9B59B6":item.catColor}/>}
                {isAdmin&&(
                  <div style={{display:"flex",gap:4,marginLeft:4}} onClick={e=>e.stopPropagation()}>
                    <SBtn onClick={()=>{setNoteModal(item);setNoteText(note?.text||"");}} bg="#fffbf0" color="#c07800" style={{fontSize:11,padding:"4px 9px"}}>💬</SBtn>
                    <SBtn onClick={()=>setDeleteConfirm({catId:item.catId,itemId:item.id,label:item.label})} bg="#eef0f3" color="#8a94ab" style={{fontSize:11,padding:"4px 9px"}}>🗑</SBtn>
                  </div>
                )}
                <AttachBtn itemId={item.id} empId={employee.id} prefix="off"/>
              </div>
              {note&&(
                <div className="nx-note">
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:3}}>
                    <span style={{fontSize:11,fontWeight:700,color:"#F5A623"}}>💬 인사팀 메모</span>
                    <div style={{display:"flex",gap:5,alignItems:"center"}}>
                      <span style={{fontSize:10,color:"#bbb"}}>{fmtDT(note.updatedAt)}</span>
                      <SBtn onClick={()=>{setNoteModal(item);setNoteText(note.text);}} bg="#fff3cc" color="#c07800" style={{fontSize:10,padding:"2px 8px"}}>수정</SBtn>
                      <SBtn onClick={()=>deleteNote(item.id)} bg="#fff0f0" color="#cc8888" style={{fontSize:10,padding:"2px 8px"}}>삭제</SBtn>
                    </div>
                  </div>
                  <div style={{fontSize:13,color:"#5a4a20",lineHeight:1.6,whiteSpace:"pre-wrap"}}>{note.text}</div>
                </div>
              )}
              </div>
            </div>);
          })}
            </div>);
          })}
          {pct===100&&(<div className="nx-donebox">
            <div style={{fontWeight:800,fontSize:18}}>모든 퇴사 처리 항목이 완료되었습니다!</div>
            {!isAdmin&&<div style={{marginTop:10}}>
              {surveyDone
                ?<span style={{fontSize:14,color:"rgba(255,255,255,.9)"}}>만족도 설문 완료 — 소중한 의견 감사합니다!</span>
                :<button onClick={()=>setShowSurvey(true)} style={{marginTop:4,padding:"10px 24px",borderRadius:99,border:"2px solid rgba(255,255,255,.8)",background:"rgba(255,255,255,.15)",color:"#fff",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>만족도 설문 참여하기</button>
              }
            </div>}
          </div>)}
        </div>
        {isAdmin&&<NxBulkBar count={picks.ids.length} onSet={bulkSet} onClear={picks.clear}
          onRename={()=>setBulkRenameOpen(true)} onDelete={()=>setBulkDelConfirm(true)}/>}
      </div>
    </div>

    {bulkDelConfirm&&<ConfirmDialog onYes={bulkDelete} onNo={()=>setBulkDelConfirm(false)} yesLabel={`${picks.ids.length}개 삭제`} noLabel="취소"
      message={<><strong>{employee.name}</strong> 님의 명단에서<br/>
        고른 <strong>{picks.ids.length}개 항목</strong>{picks.all?" (전체)":""}을 삭제합니다.<br/>
        <span style={{fontSize:13,fontWeight:500,color:"#e5484d"}}>퇴사자 명단은 보관함이 없어 되살릴 수 없습니다. 항목의 메모·개별 기한도 함께 지워집니다.</span></>}/>}
    {bulkRenameOpen&&<NxBulkRename items={allItems.filter(i=>picks.picked[i.id])} who={employee.name} onSave={bulkRename} onClose={()=>setBulkRenameOpen(false)}/>}

    {/* MODALS */}
    {showSurvey&&<SurveyModal type="off" initialData={survey} onClose={()=>setShowSurvey(false)} onSubmit={async(data)=>{
      await save(`survey_off_${employee.id}`,data,true);
      toast("설문 응답이 저장되었습니다. 감사합니다!","success");
      setTimeout(()=>onBack(),800);
    }}/>}
    {extModal&&(
      <Modal title="⏰ 기한 연장 요청" onClose={()=>{setExtModal(null);setExtDays("");setExtReason("");}} width={460}>
        <div style={{background:"#f8faff",borderRadius:10,padding:"12px 15px",marginBottom:16}}>
          <div style={{fontSize:12,color:"#66718c",marginBottom:4}}>대상 항목</div>
          <div style={{fontWeight:700,fontSize:14,color:"#151c2e"}}>{extModal.item.label}</div>
          <div style={{fontSize:12,color:"#66718c",marginTop:4}}>현재 기한: {fmtD(itemOverrides[extModal.item.id]??extModal.catDueDays)}</div>
        </div>
        <Field label="연장 요청 일수">
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <FI type="number" value={extDays} onChange={e=>setExtDays(e.target.value)} placeholder="예: 3" style={{flex:1}}/>
            <span style={{fontSize:13,color:"#66718c",whiteSpace:"nowrap"}}>일 연장</span>
          </div>
        </Field>
        <Field label="연장 사유"><textarea value={extReason} onChange={e=>setExtReason(e.target.value)} placeholder="연장이 필요한 사유를 입력해주세요." rows={3}
          style={{width:"100%",padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",resize:"none",fontFamily:"inherit",boxSizing:"border-box"}}/></Field>
        <div style={{display:"flex",gap:10,marginTop:8}}>
          <PBtn onClick={submitExt} style={{flex:1}}>요청 제출</PBtn>
          <OBtn onClick={()=>{setExtModal(null);setExtDays("");setExtReason("");}} style={{flex:1}}>취소</OBtn>
        </div>
      </Modal>
    )}
    {deleteConfirm&&<ConfirmDialog message={`"${deleteConfirm.label}" 항목을 삭제하시겠습니까?`} onYes={()=>deleteItem(deleteConfirm.catId,deleteConfirm.itemId)} onNo={()=>setDeleteConfirm(null)} yesLabel="삭제" noLabel="취소"/>}

    {addItemModal&&(
      <Modal title="항목 추가" onClose={()=>{setAddItemModal(false);setNewItemLabel("");}}>
        <Field label="항목명"><FI value={newItemLabel} onChange={e=>setNewItemLabel(e.target.value)} placeholder="예: 사내 메신저 계정 반납" onKeyDown={e=>e.key==="Enter"&&addItem()}/></Field>
        <div style={{display:"flex",gap:10,marginTop:8}}><PBtn onClick={addItem} style={{flex:1}}>추가</PBtn><OBtn onClick={()=>{setAddItemModal(false);setNewItemLabel("");}} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}

    {noteModal&&(
      <Modal title="💬 인사팀 메모" onClose={()=>{setNoteModal(null);setNoteText("");}} titleColor="#c07800">
        <div style={{background:"#fffbf0",border:"1px solid #F5A62330",borderRadius:8,padding:"8px 12px",fontSize:12,color:"#9a7020",marginBottom:12}}>
          ℹ️ 이 메모는 직원 체크리스트 화면에도 즉시 표시됩니다.
        </div>
        <Field label="대상 항목"><div style={{fontSize:13,fontWeight:700,color:"#151c2e",padding:"4px 0"}}>{noteModal.label}</div></Field>
        <Field label="메모 내용"><textarea value={noteText} onChange={e=>setNoteText(e.target.value)} rows={4}
          style={{width:"100%",padding:"10px 13px",borderRadius:9,border:"1.5px solid #e3e9f2",fontSize:13,outline:"none",resize:"vertical",fontFamily:"inherit",boxSizing:"border-box"}}/></Field>
        <div style={{display:"flex",gap:10,marginTop:8}}><PBtn onClick={saveNote} style={{flex:1}}>저장</PBtn><OBtn onClick={()=>{setNoteModal(null);setNoteText("");}} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}

  </div>);
}

// ─────────────────────────────────────────────────────────
// SURVEY STAT CARD (double-click to open dashboard)
// ─────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────
// ADMIN DASHBOARD
// ─────────────────────────────────────────────────────────
// 직급 서열 (낮은 순): 사원 < 대리·선임 < 과장·책임 < 차장·부장·수석 < 이사 < 전문위원 < 상무 < 전무 < 부사장 < 사장
const POSITION_RANK={"인턴":0,"사원":1,"대리":2,"선임":2,"과장":3,"책임":3,"차장":4,"부장":4,"수석":4,"이사":5,"전문위원":6,"상무":7,"전무":8,"부사장":9,"사장":10};
const rankOfPos=p=>{
  const s=(p||"").trim();
  if(POSITION_RANK[s]!==undefined)return POSITION_RANK[s];
  for(const k of Object.keys(POSITION_RANK))if(s.startsWith(k))return POSITION_RANK[k]; // '책임연구원' 같은 변형 표기
  return 99; // 서열 미정 (미정·공란 등)
};
const empIdNum=s=>{const m=String(s||"").match(/\d+/);return m?parseInt(m[0],10):Number.MAX_SAFE_INTEGER;};

// 통계 탭 — 꺾은선 그래프·순위 막대
// 통계용 조직 묶음 (2026-12-02 요청): 하위 조직을 상위 조직 이름으로 합쳐서 센다.
// 저장된 부서명은 바꾸지 않고 통계 집계·표시에서만 쓴다. 띄어쓰기·영문 대소문자는 무시하고 견준다
// (예: "AX 컨설팅팀" = "AX컨설팅팀"). 여기 없는 조직은 원래 이름 그대로 센다.
const ORG_GROUPS={
  "AX사업부문":["엔터영업팀","KA 영업 2팀","금융영업팀","금융사업부","엔터영업본부","엔터사업부","공공사업부","엔터영업 1팀","엔터영업 2팀"],
  "컨설팅사업부":["솔루션컨설팅그룹","AX 컨설팅팀","솔루션 교육","솔루션 교육팀"],
  "전략사업본부":["SCM사업부"],
  "DX컨설팅본부":["DX컨설팅 1팀","DX컨설팅 2팀"],
};
const orgNorm=v=>String(v||"").replace(/\s+/g,"").toUpperCase();
const ORG_PARENT=(()=>{
  const m={};
  Object.entries(ORG_GROUPS).forEach(([parent,kids])=>{m[orgNorm(parent)]=parent;kids.forEach(k=>{m[orgNorm(k)]=parent;});});
  return m;
})();
const orgGroupOf=dept=>{const raw=String(dept||"").trim()||"미정";return ORG_PARENT[orgNorm(raw)]||raw;};
// 통계용 직급 묶음 (2026-12-02 요청): 옛 직급명과 새 직급명을 한 줄로 합쳐 센다. 화면에는 "새 이름 (옛 이름)" 으로 보인다.
// 저장된 직급은 바꾸지 않고 통계 집계·표시에서만 쓴다. 여기 없는 직급은 원래 이름 그대로 센다.
const POS_GROUPS=[
  {label:"선임 (대리)",members:["선임","대리"]},
  {label:"책임 (과장)",members:["책임","과장"]},
  {label:"수석 (차장, 부장)",members:["수석","차장","부장"]},
];
const POS_LABEL=(()=>{const m={};POS_GROUPS.forEach(g=>g.members.forEach(k=>{m[orgNorm(k)]=g.label;}));return m;})();
const posGroupOf=pos=>{const raw=String(pos||"").trim()||"미정";return POS_LABEL[orgNorm(raw)]||raw;};
// 묶어서 세기 (조직·직급 공용). 한 사람은 값 하나 → 묶음 하나에만 들어가므로 빠지거나 겹쳐 세지 않는다.
// tip 은 묶음 안 원래 이름별 인원 (줄 이름에 마우스를 올리면 보임)
const groupStat=(list,field,groupOf)=>{
  const m={};
  list.forEach(e=>{
    const raw=String(e[field]||"").trim()||"미정", key=groupOf(raw);
    if(!m[key])m[key]={name:key,n:0,parts:{}};
    m[key].n+=1; m[key].parts[raw]=(m[key].parts[raw]||0)+1;
  });
  return Object.values(m).map(g=>({name:g.name,n:g.n,
    tip:Object.entries(g.parts).sort((a,b)=>b[1]-a[1]).map(([nm,c])=>`${nm} ${c}명`).join(" · ")}));
};
const groupByOrg=list=>groupStat(list,"department",orgGroupOf);
const groupByPos=list=>groupStat(list,"position",posGroupOf);

// 순위 막대 (채용 대시보드 '순위표' 스타일: 번호·이름·막대·인원·% 배지)
function RankRows({rows,bar,badgeColor,badgeBg,badgeLine,base}){
  const max=Math.max(...rows.map(r=>r.n),1);
  if(!rows.length)return <div style={{padding:"18px 0",textAlign:"center",color:"#66718c",fontSize:12.5}}>데이터가 없습니다.</div>;
  return(<div style={{display:"flex",flexDirection:"column",gap:4}}>
    {rows.map((r,idx)=>(
      <div key={r.name} style={{display:"grid",gridTemplateColumns:"20px minmax(56px,118px) 1fr 40px 52px",gap:9,alignItems:"center",padding:"6px 4px",borderRadius:9,fontSize:13,minHeight:30}}>
        <span style={{fontWeight:800,color:"#151c2e",textAlign:"center",fontSize:12}}>{idx+1}</span>
        <span style={{whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}} title={r.tip||r.name}>{r.name}</span>
        <span style={{minWidth:0}}><span style={{display:"block",height:9,borderRadius:20,background:"#e6eaf0",overflow:"hidden"}}><span style={{display:"block",height:"100%",borderRadius:20,width:`${Math.max(r.n/max*100,4)}%`,background:bar}}/></span></span>
        <span style={{fontWeight:700,textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{r.n}</span>
        <span style={{fontSize:11,fontWeight:700,color:badgeColor,textAlign:"center",border:`1px solid ${badgeLine}`,borderRadius:8,padding:"3px 0",background:badgeBg,fontVariantNumeric:"tabular-nums"}}>
          {base>0?((r.n/base)*100).toFixed(1)+"%":"—"}
        </span>
      </div>))}
  </div>);
}
function LineChartSvg({labels,series,height=230,width=620,onMonthDbl}){
  const [tip,setTip]=useState(null); // 마우스가 올라간 달의 순번
  const L=46,R=14,T=16,B=40,iw=width-L-R,ih=height-T-B;
  const max=Math.max(1,...series.flatMap(s=>s.values));
  const rawStep=max/4,mag=Math.pow(10,Math.floor(Math.log10(rawStep)));
  const tickStep=[1,2,2.5,5,10].map(m=>m*mag).find(s=>s*4>=max)||10*mag;
  const nice=tickStep*4;
  const x=i=>L+(labels.length===1?iw/2:iw*i/(labels.length-1));
  const y=v=>T+ih-(ih*v/nice);
  const bandW=labels.length>1?iw/(labels.length-1):iw;
  return(<div>
    <div style={{display:"flex",gap:12,flexWrap:"wrap",fontSize:11.5,color:"#66718c",marginBottom:4}}>
      {series.map(s=>(<span key={s.name}>
        <i style={{display:"inline-block",width:10,height:10,borderRadius:3,marginRight:4,verticalAlign:-1,background:s.color}}/>{s.name}
      </span>))}
    </div>
    <div style={{position:"relative"}}>
      <svg viewBox={`0 0 ${width} ${height}`} style={{width:"100%",height:"auto",display:"block"}} role="img"
        onMouseLeave={()=>setTip(null)}>
        {[0,1,2,3,4].map(k=>{const v=nice*k/4,yy=y(v);return(<g key={k}>
          <line x1={L} y1={yy} x2={width-R} y2={yy} stroke="#eceff6"/>
          <text x={L-8} y={yy+4} textAnchor="end" fontSize="10" fill="#8b93a7">{Number.isInteger(v)?v:Math.round(v*10)/10}</text>
        </g>);})}
        {labels.map((lb,i)=>(<text key={lb} x={x(i)} y={height-B+16} textAnchor="middle" fontSize="10" fill="#69718c">{lb}</text>))}
        <line x1={L} y1={T} x2={L} y2={height-B} stroke="#dfe3ee"/>
        <line x1={L} y1={height-B} x2={width-R} y2={height-B} stroke="#dfe3ee"/>
        {tip!=null&&<line x1={x(tip)} y1={T} x2={x(tip)} y2={height-B} stroke="#2b8cff" strokeDasharray="3 3" opacity=".5"/>}
        {series.map(s=>(<g key={s.name}>
          <polyline points={s.values.map((v,i)=>`${x(i)},${y(v)}`).join(" ")} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"/>
          {s.values.map((v,i)=>(<circle key={i} cx={x(i)} cy={y(v)} r={tip===i?4.6:3.6} fill="#fff" stroke={s.color} strokeWidth="2"/>))}
        </g>))}
        {/* 고른 달 강조 — 보기용이라 마우스는 받지 않는다 (모양은 예전 그대로) */}
        {tip!=null&&(()=>{const bx=Math.max(L,x(tip)-bandW/2);
          return(<rect x={bx} y={T} width={Math.min(x(tip)+bandW/2,width-R)-bx} height={ih}
            fill="rgba(37,99,235,.06)" style={{pointerEvents:"none"}}/>);})()}
        {/* 마우스 감지 영역 — 달 단위 세로 띠.
            좌우 끝과 달 이름 줄까지 덮는다. 그래프 안쪽까지만 자르면 맨 끝 달 동그라미의
            바깥쪽 절반, 0명인 달 동그라미의 아래쪽 절반, 달 이름이 안 눌린다 (2026-10-02 검토) */}
        {labels.map((lb,i)=>{
          const bx=Math.max(0,x(i)-bandW/2);
          return(<rect key={"h"+i} x={bx} y={T} width={Math.min(x(i)+bandW/2,width)-bx} height={height-T}
            fill="transparent"
            style={{cursor:onMonthDbl?"pointer":"crosshair",userSelect:"none"}}
            onMouseEnter={()=>setTip(i)}
            onDoubleClick={onMonthDbl?()=>onMonthDbl(i):undefined}/>);
        })}
      </svg>
      {tip!=null&&(
        <div style={{position:"absolute",left:`${x(tip)/width*100}%`,top:"4%",pointerEvents:"none",zIndex:5,
          transform:tip<=1?"translateX(6px)":tip>=labels.length-2?"translateX(calc(-100% - 6px))":"translateX(-50%)",
          background:"rgba(17,20,35,.93)",color:"#fff",borderRadius:10,padding:"8px 11px",
          fontSize:12,lineHeight:1.7,whiteSpace:"nowrap",boxShadow:"0 10px 26px -8px rgba(0,0,0,.5)"}}>
          <b>{labels[tip]}</b>
          {series.map(s=>(<div key={s.name}>
            <i style={{display:"inline-block",width:8,height:8,borderRadius:2,marginRight:5,verticalAlign:-1,background:s.color}}/>
            {s.name} <b>{s.values[tip]}명</b>{s.rates&&s.rates[tip]&&s.rates[tip]!=="—"?` · ${s.rates[tip]}`:""}
          </div>))}
          {onMonthDbl&&<div style={{marginTop:3,fontSize:11,color:"#aab2c8"}}>두 번 누르면 명단이 보입니다</div>}
        </div>
      )}
    </div>
  </div>);
}
function AdminDashboard({onBack}){
  const [employees,setEmployees]=useState([]);
  const [checksMap,setChecksMap]=useState({});
  const [tpl,setTpl]=useState([]);
  // 개인별 템플릿(항목 추가/삭제 반영) — 완료율을 상세 화면과 같은 기준으로 계산하기 위함
  const [tplMap,setTplMap]=useState({});
  const [offTplMap,setOffTplMap]=useState({});
  const tplOf=e=>tplMap[e.id]||tplFor(e,tpl);
  const offTplOf=e=>offTplMap[e.id]||offTpl;
  const [selected,setSelected]=useState(null);
  const [showAdd,setShowAdd]=useState(false);
  const [form,setForm]=useState({name:"",empId:"",department:"",position:"",joinDate:"",email:""});
  const [loading,setLoading]=useState(true);
  const [quizMap,setQuizMap]=useState({});   // 입사자 id → OJT 퀴즈 최근 점수 (관리자 로그인 때만, quiz_scores_for_checklist)
  const [quizDone,setQuizDone]=useState({}); // 입사자 id → 퀴즈 냈음 (누구나, quiz_done_for_checklist)
  const quizSession=useQuizSession();
  const quizGuard=useRef(null);              // Quiz 문제 관리에서 저장 안 한 변경이 있으면 다른 탭으로 가기 전에 묻는다
  const dragEndAt=useRef(0);                 // 순서 끌기를 막 끝낸 클릭은 상세 열기로 치지 않는다
  const [filterDept,setFilterDept]=useState("전체");
  const [filterStatus,setFilterStatus]=useState("전체");

  // 입사자 정보 수정 modal
  const [joinModal,setJoinModal]=useState(false);
  const [editTarget,setEditTarget]=useState(null);
  const [editEmpForm,setEditEmpForm]=useState({});

  // Global ext requests panel — null | "all" | "pending" | "approved"
  const [extPanel,setExtPanel]=useState(null);
  const [allExtReqs,setAllExtReqs]=useState([]);

  // Relogin requests
  const [reloginReqs,setReloginReqs]=useState([]);
  const [reloginPanel,setReloginPanel]=useState(false);

  // 정렬 (머리글을 클릭할 때마다 오름차순 ↔ 내림차순)
  // 명단을 처음 열면 날짜가 가장 최근인 사람이 맨 위에 오게 한다 (2026-10-02 요청)
  const [sortOn,setSortOn]=useState({key:"joinDate",dir:-1});
  const [sortOff,setSortOff]=useState({key:"leaveDate",dir:-1});
  // 입사자 명단 '내 순서' (2026-12-02 요청): 사번 왼쪽 손잡이를 끌어 놓으면 그 순서를 kv `employees_order`(사람 id 배열)에 따로 저장한다.
  // employees 명단 자체는 건드리지 않는다 — 채용 보드도 그 명단에 쓰기 때문.
  const [empOrder,setEmpOrder]=useState([]);
  const [offOrder,setOffOrder]=useState([]); // 퇴사자 명단 '내 순서' — kv `offboarding_employees_order`
  const orderInit=useRef(false);   // 퇴사자: 저장된 순서가 있으면 처음 열 때 한 번만 '내 순서'로 보여 준다. 입사자는 항상 입사일·사번 기준으로 연다 (2026-12-24 요청)
  const dragIdRef=useRef(null);
  const dropRef=useRef(null);
  const moveEmpRef=useRef(null);
  const [dragId,setDragId]=useState(null);
  const [dropAt,setDropAt]=useState(null); // {id, pos:"before"|"after"}
  // 완료/진행 중 카드 더블클릭 상세
  const [statusModal,setStatusModal]=useState(null); // 완료/진행 중 카드 클릭 명단 {tab:"on"|"off", status:"완료"|"진행중"}
  const [kpiModal,setKpiModal]=useState(null); // 통계 '한눈에 보기' 더블클릭 상세: "join"|"leave"|"net"
  const [monthModal,setMonthModal]=useState(null); // 월간 추이 그래프 더블클릭 상세: "2026-10" 같은 달
  // 통계 탭: 입퇴사율 계산 기준 인원 (kv_store에 저장)
  const [headcount,setHeadcount]=useState("");
  useEffect(()=>{load("stats_headcount",true).then(v=>{if(v!=null)setHeadcount(String(v));});},[]);

  // 퇴사자 탭
  const [activeTab,setActiveTab]=useState("onboarding");
  const [offEmps,setOffEmps]=useState([]);
  const [offChecksMap,setOffChecksMap]=useState({});
  const [offTpl,setOffTpl]=useState([]);
  const [selectedOff,setSelectedOff]=useState(null);
  const [showAddOff,setShowAddOff]=useState(false);
  const [offForm,setOffForm]=useState({name:"",empId:"",department:"",position:"",leaveDate:"",email:""});
  const [filterOffDept,setFilterOffDept]=useState("전체");
  const [filterOffStatus,setFilterOffStatus]=useState("전체");
  // 이름·사번 검색 (부서·상태 고르기와 함께 쓴다)
  const [qOn,setQOn]=useState("");
  const [qOff,setQOff]=useState("");
  // 입사일자 기간 (입사자 현황 전용). ""=안 고름 → 전체
  const [joinFrom,setJoinFrom]=useState("");
  const [joinTo,setJoinTo]=useState("");

  const reload=useCallback(async()=>{
    const [emps,t,er,offEmpsRaw,offTplRaw,rlReqs,ord,offOrd]=await Promise.all([
      load("employees",true),load("checklist_template",true),load("ext_requests_all",true),
      load("offboarding_employees",true),load("offboarding_template",true),
      load("relogin_requests",true),load("employees_order",true),load("offboarding_employees_order",true),
    ]);
    const ordList=Array.isArray(ord)?ord:[]; setEmpOrder(ordList);
    const offOrdList=Array.isArray(offOrd)?offOrd:[]; setOffOrder(offOrdList);
    if(!orderInit.current){orderInit.current=true;
      if(offOrdList.length)setSortOff({key:"manual",dir:1});
    }
    const empList=emps||[]; setEmployees(empList); setTpl(t||DEFAULT_TEMPLATE); setAllExtReqs(er||[]); setReloginReqs(rlReqs||[]);
    const map={},tplM={}; await Promise.all(empList.map(async e=>{
      const [c,pt]=await Promise.all([load(`checks_${e.id}`,true),load(`emp_tpl_${e.id}`,true)]);
      map[e.id]=c||{}; if(pt)tplM[e.id]=pt;
    }));
    // OJT 퀴즈를 낸 입사자는 'OJT 퀴즈 완료'를 자동 체크해서 저장한다 (그 항목이 명단에 있는 사람만)
    const qs=await loadQuizDone(); setQuizDone(qs);
    await Promise.all(empList.map(async e=>{
      if(!qs[e.id]||map[e.id][OJT_QUIZ_ITEM_ID])return;
      if(!hasItem(tplM[e.id]||tplFor(e,t||DEFAULT_TEMPLATE),OJT_QUIZ_ITEM_ID))return;
      map[e.id]={...map[e.id],[OJT_QUIZ_ITEM_ID]:true};
      await save(`checks_${e.id}`,map[e.id],true);
    }));
    setChecksMap(map); setTplMap(tplM);
    const offList=offEmpsRaw||[]; setOffEmps(offList); setOffTpl(offTplRaw||DEFAULT_OFFBOARDING_TEMPLATE);
    const offMap={},offTplM={}; await Promise.all(offList.map(async e=>{
      const [c,pt]=await Promise.all([load(`off_checks_${e.id}`,true),load(`off_emp_tpl_${e.id}`,true)]);
      offMap[e.id]=c||{}; if(pt)offTplM[e.id]=pt;
    }));
    setOffChecksMap(offMap); setOffTplMap(offTplM);
    setLoading(false);
  },[]);

  useEffect(()=>{reload();}, [reload]);
  // 상세 화면 점수: 관리자 로그인이 바뀔 때마다 다시 받는다 (로그아웃하면 지운다)
  useEffect(()=>{ if(!quizSession){setQuizMap({});return;} loadQuizScores().then(setQuizMap); },[quizSession]);
  const isQuizTarget=useCallback(e=>hasItem(tplMap[e.id]||tplFor(e,tpl),OJT_QUIZ_ITEM_ID),[tplMap,tpl]);
  // 탭 옮기기·로그아웃 전에 Quiz 문제 관리의 저장 안 한 변경을 확인
  const guarded=go=>{ if(!quizGuard.current||quizGuard.current(go))go(); };
  const goTab=k=>{ if(k===activeTab)return; guarded(()=>setActiveTab(k)); };

  async function addEmployee(){
    if(!form.name||!form.empId||!form.department||!form.position||!form.joinDate){toast("모든 필수 항목을 입력해주세요.","warning");return;}
    const emp={...form,id:uid(),createdAt:new Date().toISOString()};
    await save("employees",[...employees,emp],true);
    setForm({name:"",empId:"",department:"",position:"",joinDate:"",email:""}); setShowAdd(false);
    toast(`${emp.name}님이 등록되었습니다.`,"success"); reload();
  }

  async function deleteEmployee(id){
    if(!window.confirm("삭제하시겠습니까?"))return;
    await save("employees",employees.filter(e=>e.id!==id),true); toast("삭제되었습니다.","info"); reload();
  }

  function selectEditTarget(emp){setEditTarget(emp);setEditEmpForm({name:emp.name,empId:emp.empId||"",department:emp.department,position:emp.position,joinDate:emp.joinDate,email:emp.email||""});}
  async function saveEditEmp(){
    if(!editEmpForm.name||!editEmpForm.empId||!editEmpForm.department||!editEmpForm.position||!editEmpForm.joinDate){toast("필수 항목을 모두 입력해주세요.","warning");return;}
    const next=employees.map(e=>e.id===editTarget.id?{...e,...editEmpForm}:e);
    await save("employees",next,true); setJoinModal(false); setEditTarget(null);
    toast(`${editEmpForm.name}님 정보가 수정되었습니다.`,"success"); reload();
  }

  // 퇴사자 정보 변경 (행의 ✏️ 버튼으로 열림)
  const [offEditTarget,setOffEditTarget]=useState(null);
  const [offEditForm,setOffEditForm]=useState({});
  function openOffEdit(emp){setOffEditTarget(emp);setOffEditForm({name:emp.name,empId:emp.empId||"",department:emp.department,position:emp.position,leaveDate:emp.leaveDate,email:emp.email||""});}
  async function saveEditOffEmp(){
    if(!offEditForm.name||!offEditForm.empId||!offEditForm.department||!offEditForm.position||!offEditForm.leaveDate){toast("필수 항목을 모두 입력해주세요.","warning");return;}
    const next=offEmps.map(e=>e.id===offEditTarget.id?{...e,...offEditForm}:e);
    await save("offboarding_employees",next,true); setOffEditTarget(null);
    toast(`${offEditForm.name}님 정보가 수정되었습니다.`,"success"); reload();
  }


  // 명단 줄을 한 번 누르면 상세가 열린다 (2026-12-18 요청, 전에는 더블클릭)
  function handleRowClick(emp){
    if(Date.now()-dragEndAt.current<400)return;
    setSelected(emp);
  }

  async function addOffboardingEmployee(){
    if(!offForm.name||!offForm.empId||!offForm.department||!offForm.position||!offForm.leaveDate){toast("모든 필수 항목을 입력해주세요.","warning");return;}
    const emp={...offForm,id:uid(),createdAt:new Date().toISOString()};
    await save("offboarding_employees",[...offEmps,emp],true);
    setOffForm({name:"",empId:"",department:"",position:"",leaveDate:"",email:""});
    setShowAddOff(false); toast(`${emp.name}님이 등록되었습니다.`,"success"); reload();
  }

  async function deleteOffboardingEmployee(id){
    if(!window.confirm("삭제하시겠습니까?"))return;
    await save("offboarding_employees",offEmps.filter(e=>e.id!==id),true);
    toast("삭제되었습니다.","info"); reload();
  }

  function handleOffRowClick(emp){
    if(Date.now()-dragEndAt.current<400)return;
    setSelectedOff(emp);
  }

  function handleExtTabClick(key){setExtPanel(p=>p===key?null:key);}

  async function approveRelogin(req){
    // mark survey as reloginApproved so user can log in again but previous answers are preserved
    const prev=await load(req.surveyKey,true);
    await save(req.surveyKey,prev?{...prev,reloginApproved:true}:{reloginApproved:true},true);
    const next=reloginReqs.map(r=>r.id===req.id?{...r,status:"approved",resolvedAt:new Date().toISOString()}:r);
    await save("relogin_requests",next,true); setReloginReqs(next);
    toast(`${req.empName}님 재로그인 승인 완료`,"success");
  }

  async function rejectRelogin(req){
    const next=reloginReqs.map(r=>r.id===req.id?{...r,status:"rejected",resolvedAt:new Date().toISOString()}:r);
    await save("relogin_requests",next,true); setReloginReqs(next);
    toast(`${req.empName}님 재로그인 요청 반려`,"info");
  }

  // 상세 화면에서 사이드바를 누르면 목록으로 돌아가며 그 탭을 연다
  const navFromDetail=k=>{setSelected(null);setSelectedOff(null);setActiveTab(k);reload();};
  if(selectedOff)return <Shell active="offboarding" onNav={navFromDetail}><OffboardingDetail employee={selectedOff} checks={offChecksMap[selectedOff.id]||{}} tpl={offTpl} onBack={()=>{setSelectedOff(null);reload();}} isAdmin={true}/></Shell>;
  if(selected)return <Shell active="onboarding" onNav={navFromDetail}><AdminDetail employee={selected} checks={checksMap[selected.id]||{}} tpl={tplFor(selected,tpl)} quiz={quizMap[selected.id]} quizDone={!!quizDone[selected.id]} onBack={()=>{setSelected(null);reload();}}/></Shell>;


  // 열 정렬: 클릭=오름차순, 더블클릭=내림차순
  function sortVal(e,key,isOff){
    switch(key){
      case "manual":return (isOff?offOrder:empOrder).indexOf(e.id); // 순서에 아직 없는 새 사람은 -1 → 맨 위
      case "empId":return empIdNum(e.empId);
      case "name":return e.name||"";
      case "department":return e.department||"";
      case "position":return rankOfPos(e.position);
      case "joinDate":return new Date(e.joinDate).getTime()||0;
      case "leaveDate":return new Date(e.leaveDate).getTime()||0;
      case "elapsed":return -(new Date(isOff?e.leaveDate:e.joinDate).getTime()||0);
      case "pct":case "status":return calcProgress((isOff?offChecksMap:checksMap)[e.id]||{},isOff?offTplOf(e):tplOf(e)).pct;
      default:return 0;
    }
  }
  // 입사자 순서 기준 (2026-12-24 요청): 입사일이 최근인 사람이 위, 같은 날이면 사번이 큰 사람이 위. 사번에 숫자가 없으면 그 날짜의 맨 뒤
  function byJoinThenId(a,b){
    const t=e=>new Date(e.joinDate).getTime()||0, n=e=>/\d/.test(String(e.empId||""))?empIdNum(e.empId):-1;
    return (t(b)-t(a))||(n(b)-n(a));
  }
  function cmpEmp(a,b,sort,isOff){
    if(!isOff){
      if(sort.key==="joinDate")return -sort.dir*byJoinThenId(a,b);   // 머리글을 눌러 오름차순이면 사번까지 통째로 뒤집는다
      if(sort.key==="elapsed")return sort.dir*byJoinThenId(a,b);
    }
    return cmpKey(a,b,sort,isOff)||(isOff?0:byJoinThenId(a,b));   // 다른 칸으로 정렬했을 때 값이 같은 사람끼리도 같은 기준
  }
  function cmpKey(a,b,sort,isOff){
    const va=sortVal(a,sort.key,isOff),vb=sortVal(b,sort.key,isOff);
    if(sort.key==="position"){
      const ua=va>=99,ub=vb>=99;
      if(ua!==ub)return ua?1:-1; // 서열 미정 직급은 오름/내림 무관 항상 맨 뒤
    }
    if(typeof va==="string")return sort.dir*va.localeCompare(vb,"ko");
    if(sort.key==="manual"&&va===vb&&isOff)return (new Date(b.leaveDate).getTime()||0)-(new Date(a.leaveDate).getTime()||0);
    return sort.dir*(va-vb);
  }

  // ── 입사자 순서 끌어 옮기기 (손잡이를 누른 채 움직이는 마우스를 직접 따라간다) ──
  async function moveEmp(from,drop,isOff){
    if(!from||!drop||from===drop.id)return;
    // 지금 보이는 순서(필터로 가려졌거나 완료돼 빠진 사람 포함)를 그대로 '내 순서'로 삼고, 끌어온 사람만 자리를 옮긴다
    const key=isOff?"offboarding_employees_order":"employees_order";
    const ids=(isOff?offEmps:employees).slice().sort((a,b)=>cmpEmp(a,b,isOff?sortOff:sortOn,isOff)).map(x=>x.id).filter(id=>id!==from);
    const at=ids.indexOf(drop.id); if(at<0)return;
    ids.splice(drop.pos==="before"?at:at+1,0,from);
    if(isOff){setOffOrder(ids); setSortOff({key:"manual",dir:1});}
    else{setEmpOrder(ids); setSortOn({key:"manual",dir:1});}
    await save(key,ids,true);
    const back=await load(key,true);
    if(!Array.isArray(back)||back.join()!==ids.join())toast("순서 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.","error");
  }
  moveEmpRef.current=moveEmp;
  function onHandleDown(e,emp,isOff){
    if(e.button!=null&&e.button!==0)return;
    e.preventDefault(); e.stopPropagation();
    dragIdRef.current=emp.id; dropRef.current=null; setDragId(emp.id); setDropAt(null);
    const body=document.body, prevSel=body.style.userSelect, prevCur=body.style.cursor;
    body.style.userSelect="none"; body.style.cursor="grabbing";
    const onMove=ev=>{
      // 화면 위아래 끝에 가까우면 목록을 따라 내려가거나 올라간다
      if(ev.clientY<70)window.scrollBy(0,-14); else if(ev.clientY>window.innerHeight-70)window.scrollBy(0,14);
      const el=document.elementFromPoint(ev.clientX,ev.clientY);
      const tr=el&&el.closest?el.closest("[data-emp-id]"):null;
      if(!tr)return; // 표 밖으로 나가면 마지막 자리를 유지
      const r=tr.getBoundingClientRect();
      const next={id:tr.getAttribute("data-emp-id"),pos:ev.clientY<r.top+r.height/2?"before":"after"};
      const cur=dropRef.current;
      if(!cur||cur.id!==next.id||cur.pos!==next.pos){dropRef.current=next; setDropAt(next);}
    };
    const finish=commit=>{
      window.removeEventListener("pointermove",onMove); window.removeEventListener("pointerup",onUp);
      window.removeEventListener("pointercancel",onCancel); window.removeEventListener("keydown",onKey);
      body.style.userSelect=prevSel; body.style.cursor=prevCur;
      dragEndAt.current=Date.now();
      const from=dragIdRef.current, drop=dropRef.current;
      dragIdRef.current=null; dropRef.current=null; setDragId(null); setDropAt(null);
      if(commit)moveEmpRef.current(from,drop,isOff);
    };
    const onUp=()=>finish(true), onCancel=()=>finish(false);
    const onKey=ev=>{if(ev.key==="Escape")finish(false);}; // Esc = 취소
    window.addEventListener("pointermove",onMove); window.addEventListener("pointerup",onUp);
    window.addEventListener("pointercancel",onCancel); window.addEventListener("keydown",onKey);
  }
  const orderTh=(sort,setSort,order)=>(
    <span className={"srt"+(sort.key==="manual"?" act":"")} onClick={()=>setSort({key:"manual",dir:1})}
      title={order.length?"직접 정한 순서로 보기":"손잡이(⠿)를 끌어 순서를 바꿀 수 있습니다"}>순서</span>
  );
  const handleEl=(emp,isOff)=>(
    <span className="emp-handle" title="끌어서 순서 바꾸기" aria-label="끌어서 순서 바꾸기"
      onClick={e=>e.stopPropagation()}
      onPointerDown={e=>onHandleDown(e,emp,isOff)}>⠿</span>
  );
  const rowCls=emp=>"emp-row"+(dragId===emp.id?" emp-dragging":"")
    +(dropAt&&dropAt.id===emp.id&&dragId&&dragId!==emp.id?(dropAt.pos==="before"?" emp-drop-before":" emp-drop-after"):"");
  const sortableTh=(cols,sort,setSort)=>cols.map(c=>(
    <span key={c.h} className={(c.k?"srt":"")+(sort.key===c.k?" act":"")}
      onClick={c.k?()=>setSort(s=>s.key===c.k?{key:c.k,dir:-s.dir}:{key:c.k,dir:1}):undefined}
      title={c.k?"클릭할 때마다 오름차순 ↔ 내림차순":undefined}>
      {c.h}{sort.key===c.k?(sort.dir===1?" ▲":" ▼"):""}
    </span>
  ));

  // ext req stats
  const extAll=allExtReqs.length, extPending=allExtReqs.filter(r=>r.status==="pending").length, extApproved=allExtReqs.filter(r=>r.status==="approved").length;

  // ext panel filtered list — group by employee
const filteredExt=allExtReqs.filter(r=>{
    if(extPanel==="all")return true;
    if(extPanel==="pending")return r.status==="pending";
    if(extPanel==="approved")return r.status==="approved";
    if(extPanel==="rejected")return r.status==="rejected";
    return false;
  });
  // group by empName for display
  const extByEmp={};
  filteredExt.forEach(r=>{
    if(!extByEmp[r.empId])extByEmp[r.empId]={empName:r.empName,department:r.department,reqs:[]};
    extByEmp[r.empId].reqs.push(r);
  });
  const extGroups=Object.values(extByEmp);

  const pctOn=e=>calcProgress(checksMap[e.id]||{},tplOf(e)).pct;
  const pctOff=e=>calcProgress(offChecksMap[e.id]||{},offTplOf(e)).pct;

  // ── 현황 화면 (입사자·퇴사자 공용 틀) ──
  const listPage=isOff=>{
    const src=isOff?offEmps:employees, pctOf=isOff?pctOff:pctOn;
    const q=(isOff?qOff:qOn).trim().toLowerCase(), setQ=isOff?setQOff:setQOn;
    const fd=isOff?filterOffDept:filterDept, setFd=isOff?setFilterOffDept:setFilterDept;
    const fs=isOff?filterOffStatus:filterStatus, setFs=isOff?setFilterOffStatus:setFilterStatus;
    const jf=isOff?"":joinFrom, jt=isOff?"":joinTo;   // 입사일자 기간은 입사자 현황에만 적용
    const sort=isOff?sortOff:sortOn, setSort=isOff?setSortOff:setSortOn;
    const doneN=src.filter(e=>pctOf(e)===100).length;
    const runN=src.filter(e=>{const p=pctOf(e);return p>0&&p<100;}).length;
    const noN=src.filter(e=>pctOf(e)===0).length;
    // 완료된 사람은 목록에서 빼고 위 '완료' 카드에서 본다 (자료는 그대로 보존)
    // 단 상태를 '완료'로 고르면 완료된 사람만 목록에 보여 준다 (2026-12-15 요청: 수습기간 선물 완료자 확인)
    const doneView=fs==="완료";
    const active=src.filter(e=>pctOf(e)<100);
    const base=doneView?src.filter(e=>pctOf(e)===100):active;
    const rows=base.filter(e=>{
      const p=pctOf(e);
      const okS=fs==="전체"||doneView||(fs==="진행중"&&p>0)||(fs==="미시작"&&p===0);
      const okQ=!q||String(e.name||"").toLowerCase().includes(q)||String(e.empId||"").toLowerCase().includes(q);
      const jd=String(e.joinDate||"").slice(0,10);
      const okD=(!jf&&!jt)||(!!jd&&(!jf||jd>=jf)&&(!jt||jd<=jt));   // 기간을 골랐는데 입사일이 비어 있으면 뺀다
      return (fd==="전체"||e.department===fd)&&okS&&okQ&&okD;
    }).sort((a,b)=>cmpEmp(a,b,sort,isOff));
    const deptList=[...new Set(src.map(e=>e.department))];
    const filtering=!!q||fd!=="전체"||fs!=="전체"||!!jf||!!jt;
    const who=isOff?"퇴사자":"입사자", doneLabel=isOff?"처리 완료":"완료";
    return(<div className="nx-page" key={isOff?"off":"on"}>
      <NxHead chip={isOff?"Offboarding":"Onboarding"} title={`${who} 현황`} capT={isOff?"Leaver Checklist":"New Hire Checklist"}
        cap={<>{isOff?"퇴사":"입사"} 절차가 진행 중인 인원을 관리합니다.<br/>{isOff?"처리가 끝난":"완료된"} 인원은 '{doneLabel}' 카드나 상태 '{doneLabel}'에서 확인합니다.</>}>
        <div className="nx-cards">
          <NxCard icon={NXI.users} bg="#eaf2ff" n={src.length} l={`전체 ${who}`}/>
          <NxCard icon={NXI.check} bg="#dff6ec" n={doneN} l={doneLabel} hint="클릭 → 명단 보기" onClick={()=>setStatusModal({tab:isOff?"off":"on",status:"완료"})}/>
          <NxCard icon={NXI.run} bg="#fff4dc" n={runN} l="진행 중" hint="클릭 → 명단 보기" onClick={()=>setStatusModal({tab:isOff?"off":"on",status:"진행중"})}/>
          <NxCard icon={NXI.wait} bg="#ffe8e6" n={noN} l="미시작" color="#ef5350"/>
        </div>
      </NxHead>
      <div className="nx-glass">
        <div className="nx-ttl">
          <div className="nx-k"><b>{who} 목록</b>{loading?"불러오는 중"
            :doneView?(rows.length===base.length?`${base.length}명 ${doneLabel}`:`${doneLabel} ${base.length}명 중 ${rows.length}명 표시`)
            :filtering?`${active.length}명 중 ${rows.length}명 표시`:`${active.length}명 진행 중`}</div>
          <div className="nx-tools">
            <label className="nx-search">
              {NXI.search}
              <input value={isOff?qOff:qOn} onChange={e=>setQ(e.target.value)} placeholder="이름·사번 검색" autoComplete="off"/>
              {q&&<button className="clr" title="지우기" onClick={e=>{e.preventDefault();setQ("");}}>✕</button>}
            </label>
            <span className="nx-selw"><select className="nx-sel" value={fd} onChange={e=>setFd(e.target.value)}>
              <option value="전체">부서 전체</option>{deptList.map(d=><option key={d} value={d}>{d}</option>)}
            </select></span>
            <span className="nx-selw"><select className="nx-sel" value={fs} onChange={e=>setFs(e.target.value)}>
              <option value="전체">상태 전체</option><option value="진행중">진행중</option><option value="미시작">미시작</option><option value="완료">{doneLabel}</option>
            </select></span>
            {!isOff&&<NxDateRange label="입사일자" from={joinFrom} to={joinTo} onChange={(f,t)=>{setJoinFrom(f);setJoinTo(t);}}/>}
            <button className="nx-plus" onClick={()=>isOff?setShowAddOff(true):setShowAdd(true)}><i>+</i>{who} 등록</button>
          </div>
        </div>
        {loading?(
          <div className="nx-empty">불러오는 중...</div>
        ):src.length===0?(
          <div className="nx-empty"><b>등록된 {who}가 없습니다</b>오른쪽 위 [{who} 등록] 버튼을 눌러 추가하세요</div>
        ):(
          <div className="nx-scroll">
            <div className="nx-thead nx-grid">
              {orderTh(sort,setSort,isOff?offOrder:empOrder)}
              {sortableTh([{h:"사번",k:"empId"},{h:"성명",k:"name"},{h:"부서",k:"department"},{h:"직급",k:"position"},
                {h:isOff?"퇴사일":"입사일",k:isOff?"leaveDate":"joinDate"},{h:"경과일",k:"elapsed"},{h:"완료율",k:"pct"},{h:"상태",k:"status"},{h:"액션",k:null}],sort,setSort)}
            </div>
            {rows.map(emp=>{
              const pct=pctOf(emp);
              const elapsed=daysBetween(isOff?emp.leaveDate:emp.joinDate);
              const sc=pct===100?"#22b07d":pct===0?"#ef5350":"#f5a623";
              const extPendingN=isOff?0:allExtReqs.filter(r=>r.empId===emp.id&&r.status==="pending").length;
              return(<div key={emp.id} className={"nx-row nx-grid "+rowCls(emp)} data-emp-id={emp.id} title="누르면 상세보기"
                onClick={()=>isOff?handleOffRowClick(emp):handleRowClick(emp)}>
                <div>{handleEl(emp,isOff)}</div>
                <div className="id">{emp.empId||"-"}</div>
                <div className="nm">{emp.name}{extPendingN>0&&<Badge text={`연장요청 ${extPendingN}`} color="#F5A623"/>}</div>
                <div>{emp.department}</div>
                <div>{emp.position}</div>
                <div>{isOff?emp.leaveDate:emp.joinDate}</div>
                <div>{elapsed}일</div>
                <div className="nx-prog"><div className="tr"><i style={{width:`${pct}%`,background:sc}}/></div><b style={{color:sc}}>{pct}%</b></div>
                <div><span className={"nx-badge "+(pct===100?"ok":pct===0?"no":"run")}>{pct===100?doneLabel:pct===0?"미시작":"진행중"}</span></div>
                <div className="nx-acts">
                  <button className="nx-btn e" onClick={e=>{e.stopPropagation();if(isOff)openOffEdit(emp);else{selectEditTarget(emp);setJoinModal(true);}}}>수정</button>
                  <button className="nx-btn d" onClick={e=>{e.stopPropagation();if(isOff)deleteOffboardingEmployee(emp.id);else deleteEmployee(emp.id);}}>삭제</button>
                </div>
              </div>);
            })}
            {rows.length===0&&<div className="nx-empty">{doneView&&base.length===0?`아직 ${doneLabel}된 ${who}가 없습니다.`:filtering?"조건에 맞는 인원이 없습니다.":`진행 중인 ${who}가 없습니다. 완료된 인원은 위 '${doneLabel}' 카드를 눌러 확인하세요.`}</div>}
          </div>
        )}
      </div>
    </div>);
  };

  const DASH_EXT_TABS=[
    {key:"all",    icon:"📬", label:"전체",  count:extAll,     color:"#2b8cff"},
    {key:"pending",icon:"⏳", label:"검토중", count:extPending, color:"#F5A623"},
    {key:"approved",icon:"✅",label:"승인됨", count:extApproved,color:"#27AE60"},
  ];

  return(<Shell active={activeTab} onNav={goTab} right={<>
      {quizSession&&(<>
        <span className="nx-admin" title={quizSession.email}><i/>인사팀 관리자</span>
        <button className="nx-pillbtn" onClick={()=>guarded(quizLogout)}>로그아웃</button>
      </>)}
      {extAll>0&&(<div className="nx-reqs">
        <span className="nx-reqs-l">기한 연장 요청</span>
        {DASH_EXT_TABS.map(tab=>(
          <button key={tab.key} className={"nx-pillbtn"+(extPanel===tab.key?" on":"")} onClick={()=>handleExtTabClick(tab.key)} title={`${tab.label} (${tab.count}건)`}>{tab.label}<b>{tab.count}</b></button>
        ))}
      </div>)}
      {reloginReqs.some(r=>r.status==="pending")&&(
        <button className={"nx-pillbtn"+(reloginPanel?" on":"")} onClick={()=>setReloginPanel(p=>!p)} title="재로그인 요청">재로그인 요청<b>{reloginReqs.filter(r=>r.status==="pending").length}</b></button>
      )}
      {onBack&&<button className="nx-pillbtn" onClick={onBack}>로그아웃</button>}
    </>}>

    {/* ── 기한 연장 요청 현황 ── */}
    {extPanel!==null&&(
      <div className="nx-glass">
        <div className="nx-ttl">
          <div className="nx-k"><b>기한 연장 요청</b>전체 대상자</div>
          <div className="nx-tools">
            {DASH_EXT_TABS.map(tab=>(
              <button key={tab.key} className={"nx-pillbtn"+(extPanel===tab.key?" on":"")} onClick={()=>handleExtTabClick(tab.key)}>{tab.label}<b>{tab.count}</b></button>
            ))}
            <button className="nx-pillbtn" onClick={()=>setExtPanel(null)}>✕ 닫기</button>
          </div>
        </div>
        {extGroups.length===0&&<div className="nx-empty">해당 항목이 없습니다.</div>}
        {extGroups.map(g=>(
          <div key={g.empName+g.department} style={{marginBottom:14}}>
            <div style={{display:"flex",alignItems:"center",gap:10,margin:"0 6px 8px"}}>
              <span style={{fontWeight:800,fontSize:14,color:"#2a2d33"}}>{g.empName}</span>
              <span style={{fontSize:12,color:"#8a919e"}}>{g.department}</span>
              <Badge text={`${g.reqs.length}건`} color="#2b8cff"/>
            </div>
            {g.reqs.map(r=>{
              const si={pending:["검토중","#F5A623"],approved:["승인됨","#27AE60"],rejected:["반려됨","#e5484d"]}[r.status];
              return(<div key={r.id} className="nx-panel-row">
                <Badge text={si[0]} color={si[1]}/>
                <div style={{flex:1,minWidth:160}}>
                  <div style={{fontWeight:700,fontSize:13,color:"#2a2d33",marginBottom:2}}>{r.itemLabel}</div>
                  <div style={{fontSize:12,color:"#6b7a99"}}>{fmtD(r.currentDue)} → {fmtD(r.currentDue+r.requestDays)} ({r.requestDays}일 연장)</div>
                  <div style={{fontSize:12,color:"#66718c",fontStyle:"italic",marginTop:2}}>사유: {r.reason}</div>
                  <div style={{fontSize:11,color:"#bbb",marginTop:1}}>{fmtDT(r.createdAt)}</div>
                </div>
              </div>);
            })}
          </div>
        ))}
      </div>
    )}

    {/* ── 재로그인 승인 요청 ── */}
    {reloginPanel&&(
      <div className="nx-glass">
        <div className="nx-ttl">
          <div className="nx-k"><b>재로그인 승인 요청</b>{reloginReqs.length}건</div>
          <button className="nx-pillbtn" onClick={()=>setReloginPanel(false)}>✕ 닫기</button>
        </div>
        {reloginReqs.length===0&&<div className="nx-empty">요청이 없습니다.</div>}
        {reloginReqs.map(r=>{
          const si={pending:["검토중","#F5A623"],approved:["승인됨","#27AE60"],rejected:["반려됨","#e5484d"]}[r.status];
          return(
            <div key={r.id} className="nx-panel-row">
              <Badge text={si[0]} color={si[1]}/>
              <div style={{flex:1,minWidth:160}}>
                <div style={{fontWeight:700,fontSize:14,color:"#2a2d33"}}>{r.empName} <span style={{fontWeight:400,fontSize:12,color:"#66718c"}}>{r.department} · {r.position}</span></div>
                <div style={{fontSize:12,color:"#2b8cff",marginTop:2}}>{r.type==="on"?"입사자 온보딩":"퇴사자 오프보딩"}</div>
                <div style={{fontSize:13,color:"#4a5568",marginTop:4,fontStyle:"italic"}}>"{r.reason}"</div>
                <div style={{fontSize:11,color:"#bbb",marginTop:3}}>{fmtDT(r.createdAt)}</div>
              </div>
              {r.status==="pending"&&(
                <div style={{display:"flex",gap:6,alignSelf:"center"}}>
                  <button className="nx-btn p" onClick={()=>approveRelogin(r)}>승인</button>
                  <button className="nx-btn d" onClick={()=>rejectRelogin(r)}>반려</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    )}

    {activeTab==="onboarding"&&listPage(false)}
    {activeTab==="offboarding"&&listPage(true)}

    {/* ── OJT 퀴즈: 응시 결과 · 문항별 통계 · 문제 관리 (QuizAdmin.js, 인사팀 관리자 전용) ── */}
    {activeTab==="quiz"&&<QuizAdmin employees={employees} isTarget={isQuizTarget} rankOfPos={rankOfPos}
      Head={NxHead} Card={NxCard} DateRange={NxDateRange} toast={toast} navGuard={quizGuard}/>}

    {/* ── 자리배치도: 실제 배치도 기준 평면도 (SeatMap.js) ── */}
    {activeTab==="seats"&&<SeatMap employees={employees} loadStrict={loadStrict} save={save} toast={toast} Head={NxHead} Card={NxCard}/>}

    {/* ── 통계: 요약 카드 + 꺾은선 그래프 + 순위 막대 + 연간 표 ── */}
    {activeTab==="stats"&&(()=>{
      const ym=d=>String(d||"").slice(0,7), yy=d=>String(d||"").slice(0,4);
      const now=new Date();
      const months=[];
      for(let i=11;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);months.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`);}
      const joinM=months.map(m=>employees.filter(e=>ym(e.joinDate)===m).length);
      const leaveM=months.map(m=>offEmps.filter(e=>ym(e.leaveDate)===m).length);
      const years=[...new Set([...employees.map(e=>yy(e.joinDate)),...offEmps.map(e=>yy(e.leaveDate))])].filter(Boolean).sort();
      const base=parseInt(headcount,10)||0;
      const rate=n=>base>0?((n/base)*100).toFixed(1)+"%":"—";
      const thisYear=String(now.getFullYear());
      const joinY=employees.filter(e=>yy(e.joinDate)===thisYear).length;
      const leaveY=offEmps.filter(e=>yy(e.leaveDate)===thisYear).length;
      const deptJoin=groupByOrg(employees).sort((a,b)=>b.n-a.n);     // 하위 조직은 상위 조직으로 합산
      const deptLeave=groupByOrg(offEmps).sort((a,b)=>b.n-a.n);
      const posSort=(a,b)=>rankOfPos(a.name)-rankOfPos(b.name)||b.n-a.n;
      const posJoin=groupByPos(employees).sort(posSort);    // 대리→선임, 과장→책임, 차장·부장→수석 으로 합산
      const posLeave=groupByPos(offEmps).sort(posSort);
      const JOIN_BAR="linear-gradient(90deg,#6bb1ff,#2b8cff)", LEAVE_BAR="linear-gradient(90deg,#f7a3c4,#e84c8b)";
      const joinBadge={badgeColor:"#1f6fe0",badgeBg:"#eaf2ff",badgeLine:"#cfe1fb"};
      const leaveBadge={badgeColor:"#c2366f",badgeBg:"#fdf0f6",badgeLine:"#f7cfe0"};
      const net=joinY-leaveY;
      return(<div className="nx-page" key="stats">
        <NxHead chip="Insight" title="통계" capT="Join &amp; Leave Trend"
          cap={<>{thisYear}년 입사·퇴사 흐름을 한눈에 봅니다.<br/>카드를 누르거나 그래프의 달을 두 번 누르면 명단이 열립니다.</>}>
          <div className="nx-cards">
            <NxCard icon={NXI.users} bg="#eaf2ff" n={joinY} l={`${thisYear}년 입사`} hint={`입사율 ${rate(joinY)} · 클릭 → 명단`} onClick={()=>setKpiModal("join")}/>
            <NxCard icon={NXI.leave} bg="#ffe9f1" n={leaveY} l={`${thisYear}년 퇴사`} hint="클릭 → 명단 보기" onClick={()=>setKpiModal("leave")}/>
            <NxCard icon={NXI.updown} bg="#eef3f8" n={`${net>=0?"+":""}${net}`} l="순증감" color={net>=0?"#2b8cff":"#ef5350"} hint="클릭 → 명단 보기" onClick={()=>setKpiModal("net")}/>
            <NxCard icon={NXI.pct} bg="#efeaff" n={rate(leaveY)} l="퇴사율" hint="클릭 → 명단 보기" onClick={()=>setKpiModal("leave")}/>
          </div>
        </NxHead>
        <div className="nx-two">
          <div className="nx-glass">
            <p className="nx-sub-t">월간 입·퇴사 추이</p>
            <p className="nx-sub-d">최근 12개월 — 마우스를 올리면 그 달의 인원수와 비율이, <b>두 번 누르면 그 달의 명단</b>이 보입니다</p>
            <LineChartSvg labels={months.map(m=>m.slice(2))}
              onMonthDbl={i=>setMonthModal(months[i])}
              series={[
                {name:"입사",color:"#2b8cff",values:joinM,rates:base>0?joinM.map(rate):null},
                {name:"퇴사",color:"#e84c8b",values:leaveM,rates:base>0?leaveM.map(rate):null},
              ]}/>
          </div>
          <div className="nx-glass">
            <p className="nx-sub-t">부서별 입사</p>
            <p className="nx-sub-d">전체 기간 기준 · 하위 조직은 상위 조직으로 합산 · % = 기준 인원 대비</p>
            <RankRows rows={deptJoin} bar={JOIN_BAR} base={base} {...joinBadge}/>
          </div>
        </div>
        <div className="nx-three">
          <div className="nx-glass">
            <p className="nx-sub-t">부서별 퇴사</p>
            <p className="nx-sub-d">전체 기간 기준 · 하위 조직은 상위 조직으로 합산 · % = 기준 인원 대비</p>
            <RankRows rows={deptLeave} bar={LEAVE_BAR} base={base} {...leaveBadge}/>
          </div>
          <div className="nx-glass">
            <p className="nx-sub-t">직급별 입사</p>
            <p className="nx-sub-d">낮은 직급부터 · 전체 기간 기준 · 옛 직급명은 새 직급명에 합산</p>
            <RankRows rows={posJoin} bar={JOIN_BAR} base={base} {...joinBadge}/>
          </div>
          <div className="nx-glass">
            <p className="nx-sub-t">직급별 퇴사</p>
            <p className="nx-sub-d">낮은 직급부터 · 전체 기간 기준 · 옛 직급명은 새 직급명에 합산</p>
            <RankRows rows={posLeave} bar={LEAVE_BAR} base={base} {...leaveBadge}/>
          </div>
        </div>
        <div className="nx-glass">
          <div className="nx-ttl">
            <div className="nx-k"><b>연간 입·퇴사율</b>비율 = 인원수 ÷ 기준 인원</div>
            <div className="nx-tools">
              <span className="nx-hint">기준 인원</span>
              <input className="nx-num" type="number" value={headcount} onChange={e=>setHeadcount(e.target.value)} placeholder="예: 233"/>
              <span className="nx-hint">명</span>
              <button className="nx-plus" style={{padding:"0 20px"}} onClick={async()=>{await save("stats_headcount",parseInt(headcount,10)||0,true);toast("기준 인원을 저장했습니다.","success");}}>저장</button>
            </div>
          </div>
          <div className="nx-thead nx-ygrid" style={{padding:"8px 26px"}}>
            {["연도","입사","입사율","퇴사","퇴사율","순증감"].map(h=><span key={h}>{h}</span>)}
          </div>
          {years.map(y=>{
            const j=employees.filter(e=>yy(e.joinDate)===y).length;
            const l=offEmps.filter(e=>yy(e.leaveDate)===y).length;
            return(<div key={y} className="nx-row flat nx-ygrid" style={{padding:"0 26px"}}>
              <div className="nm">{y}년</div>
              <div style={{color:"#2b8cff",fontWeight:700}}>{j}명</div>
              <div style={{color:"#2b8cff"}}>{rate(j)}</div>
              <div style={{color:"#e84c8b",fontWeight:700}}>{l}명</div>
              <div style={{color:"#e84c8b"}}>{rate(l)}</div>
              <div style={{fontWeight:800,color:j-l>=0?"#22b07d":"#ef5350"}}>{j-l>=0?"+":""}{j-l}명</div>
            </div>);
          })}
          {years.length===0&&<div className="nx-empty">데이터가 없습니다.</div>}
        </div>
      </div>);
    })()}

    {/* ── 통계 카드 클릭 상세 ── */}
    {kpiModal&&(()=>{
      const yy=d=>String(d||"").slice(0,4);
      const thisYear=String(new Date().getFullYear());
      const joins=employees.filter(e=>yy(e.joinDate)===thisYear).sort((a,b)=>String(a.joinDate).localeCompare(String(b.joinDate)));
      const leaves=offEmps.filter(e=>yy(e.leaveDate)===thisYear).sort((a,b)=>String(a.leaveDate).localeCompare(String(b.leaveDate)));
      const sections=kpiModal==="join"?[["입사",joins,false]]:kpiModal==="leave"?[["퇴사",leaves,true]]:[["입사",joins,false],["퇴사",leaves,true]];
      const title=kpiModal==="join"?`${thisYear}년 입사 (${joins.length}명)`
        :kpiModal==="leave"?`${thisYear}년 퇴사 (${leaves.length}명)`
        :`${thisYear}년 순증감 — 입사 ${joins.length} · 퇴사 ${leaves.length}`;
      return(
        <Modal title={title} onClose={()=>setKpiModal(null)} width={680}>
          <p style={{fontSize:12.5,color:"#8a919e",margin:"0 0 12px"}}>행을 클릭하면 그 사람의 체크리스트 상세로 이동합니다.</p>
          <div className="nx-app" style={{minHeight:0}}>
            {sections.map(([label,rows,isOff])=>(
              <div key={label} style={{marginBottom:10}}>
                {sections.length>1&&<div style={{fontWeight:800,fontSize:13,color:isOff?"#e84c8b":"#2b8cff",margin:"4px 6px 6px"}}>{label} {rows.length}명</div>}
                <NxPeople rows={rows} isOff={isOff} onOpen={e=>{setKpiModal(null);if(isOff)setSelectedOff(e);else setSelected(e);}}/>
              </div>))}
          </div>
        </Modal>
      );
    })()}

    {/* ── 월간 추이 그래프 더블클릭 상세 (그 달의 명단) ── */}
    {monthModal&&(()=>{
      const ym=d=>String(d||"").slice(0,7);
      const joins=employees.filter(e=>ym(e.joinDate)===monthModal)
        .sort((a,b)=>String(a.joinDate).localeCompare(String(b.joinDate))||(a.name||"").localeCompare(b.name||"","ko"));
      const leaves=offEmps.filter(e=>ym(e.leaveDate)===monthModal)
        .sort((a,b)=>String(a.leaveDate).localeCompare(String(b.leaveDate))||(a.name||"").localeCompare(b.name||"","ko"));
      const [연,월]=monthModal.split("-");
      const sections=[["입사",joins,false],["퇴사",leaves,true]];
      return(
        <Modal title={`${연}년 ${parseInt(월,10)}월 — 입사 ${joins.length}명 · 퇴사 ${leaves.length}명`}
          onClose={()=>setMonthModal(null)} width={680}>
          <p style={{fontSize:12.5,color:"#8a919e",margin:"0 0 12px"}}>행을 클릭하면 그 사람의 체크리스트 상세로 이동합니다.</p>
          <div className="nx-app" style={{minHeight:0}}>
            {sections.map(([label,rows,isOff])=>(
              <div key={label} style={{marginBottom:10}}>
                <div style={{fontWeight:800,fontSize:13,color:isOff?"#e84c8b":"#2b8cff",margin:"4px 6px 6px"}}>{label} {rows.length}명</div>
                <NxPeople rows={rows} isOff={isOff} empty="이 달에는 없습니다." onOpen={e=>{setMonthModal(null);if(isOff)setSelectedOff(e);else setSelected(e);}}/>
              </div>))}
          </div>
        </Modal>
      );
    })()}

    {/* ── 완료/진행 중 카드 클릭 명단 ── */}
    {statusModal&&(()=>{
      const isOff=statusModal.tab==="off", isDone=statusModal.status==="완료";
      const pctOf=isOff?pctOff:pctOn;
      // 완료 명단은 입사일(퇴사자는 퇴사일) 빠른 순 (2026-12-15 요청), 날짜가 비었거나 '미정'이면 맨 뒤. 진행 중 명단은 이름순 그대로
      const dk=isOff?"leaveDate":"joinDate";
      const tOf=e=>{const t=new Date(e[dk]).getTime();return Number.isFinite(t)?t:Infinity;};
      const byName=(a,b)=>(a.name||"").localeCompare(b.name||"","ko");
      const rows=(isOff?offEmps:employees).filter(e=>{const p=pctOf(e);return isDone?p===100:(p>0&&p<100);})
        .sort(isDone?((a,b)=>(tOf(a)-tOf(b))||byName(a,b)):byName);
      return(
        <Modal title={`${isOff?"퇴사자":"입사자"} ${isDone?(isOff?"처리 완료":"완료"):"진행 중"} (${rows.length}명)`}
          onClose={()=>setStatusModal(null)} width={680}>
          <p style={{fontSize:12.5,color:"#8a919e",margin:"0 0 12px",lineHeight:1.6}}>행을 누르면 그 사람의 체크리스트 상세로 이동합니다.{isDone?` ${isOff?"퇴사일":"입사일"}이 빠른 순으로 보여 줍니다. 현황 목록에서도 상태를 '${isOff?"처리 완료":"완료"}'로 고르면 볼 수 있습니다.`:""}</p>
          <div className="nx-app" style={{minHeight:0}}>
            <NxPeople rows={rows} isOff={isOff} pctOf={pctOf} onOpen={e=>{setStatusModal(null);if(isOff)setSelectedOff(e);else setSelected(e);}}/>
          </div>
        </Modal>
      );
    })()}

    {/* ── 퇴사자 정보 변경 (행의 ✏️ 버튼) ── */}
    {offEditTarget&&(
      <Modal title={`✏️ ${offEditTarget.name} 정보 변경`} onClose={()=>setOffEditTarget(null)}>
        {[{k:"name",l:"성명 *",t:"text",p:"홍길동"},{k:"empId",l:"사번 *",t:"text",p:"EMP001"},
          {k:"department",l:"부서 *",t:"text",p:"개발팀"},{k:"position",l:"직급 *",t:"text",p:"사원"},
          {k:"leaveDate",l:"퇴사일 *",t:"date",p:""},{k:"email",l:"이메일",t:"email",p:"hong@company.com"}].map(f=>(
          <Field key={f.k} label={f.l}>
            <FI type={f.t} value={offEditForm[f.k]||""} onChange={e=>setOffEditForm(p=>({...p,[f.k]:e.target.value}))} placeholder={f.p}/>
          </Field>
        ))}
        <div style={{display:"flex",gap:10,marginTop:14}}>
          <PBtn onClick={saveEditOffEmp} style={{flex:1}}>저장</PBtn>
          <OBtn onClick={()=>setOffEditTarget(null)} style={{flex:1}}>취소</OBtn>
        </div>
      </Modal>
    )}

    {showAddOff&&(
      <Modal title="퇴사자 등록" onClose={()=>setShowAddOff(false)}>
        {[{k:"name",l:"성명 *",p:"홍길동",t:"text"},{k:"empId",l:"사번 *",p:"EMP001",t:"text"},
          {k:"department",l:"부서 *",p:"개발팀",t:"text"},{k:"position",l:"직급 *",p:"사원",t:"text"},
          {k:"leaveDate",l:"퇴사일 *",p:"",t:"date"},{k:"email",l:"이메일",p:"hong@company.com",t:"email"}].map(f=>(
          <Field key={f.k} label={f.l}><FI type={f.t} value={offForm[f.k]} onChange={e=>setOffForm(p=>({...p,[f.k]:e.target.value}))} placeholder={f.p}/></Field>
        ))}
        <div style={{display:"flex",gap:10,marginTop:14}}><PBtn onClick={addOffboardingEmployee} style={{flex:1}}>등록</PBtn><OBtn onClick={()=>setShowAddOff(false)} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}

    {showAdd&&(
      <Modal title="입사자 등록" onClose={()=>setShowAdd(false)}>
        {[{k:"name",l:"성명 *",p:"홍길동",t:"text"},{k:"empId",l:"사번 *",p:"EMP001",t:"text"},
          {k:"department",l:"부서 *",p:"개발팀",t:"text"},{k:"position",l:"직급 *",p:"사원",t:"text"},
          {k:"joinDate",l:"입사일 *",p:"",t:"date"},{k:"email",l:"이메일",p:"hong@company.com",t:"email"}].map(f=>(
          <Field key={f.k} label={f.l}><FI type={f.t} value={form[f.k]} onChange={e=>setForm(p=>({...p,[f.k]:e.target.value}))} placeholder={f.p}/></Field>
        ))}
        <div style={{display:"flex",gap:10,marginTop:14}}><PBtn onClick={addEmployee} style={{flex:1}}>등록</PBtn><OBtn onClick={()=>setShowAdd(false)} style={{flex:1}}>취소</OBtn></div>
      </Modal>
    )}

    {joinModal&&(
      <Modal title="✏️ 입사자 정보 변경" onClose={()=>{setJoinModal(false);setEditTarget(null);}} width={500}>
        {!editTarget?(
          <>
            <p style={{fontSize:13,color:"#66718c",margin:"0 0 12px"}}>수정할 입사자를 선택하세요</p>
            <div style={{maxHeight:320,overflowY:"auto",border:"1.5px solid #e3e9f2",borderRadius:10,padding:"4px 0"}}>
              {employees.map(e=>(
                <div key={e.id} onClick={()=>selectEditTarget(e)}
                  style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",cursor:"pointer",borderBottom:"1px solid #f4f7fa",transition:"background .15s"}}
                  onMouseEnter={ev=>ev.currentTarget.style.background="#f0f5ff"}
                  onMouseLeave={ev=>ev.currentTarget.style.background="transparent"}>
                  <div style={{width:34,height:34,borderRadius:10,background:"linear-gradient(135deg,#2b8cff,#38bdf8)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                    <span style={{color:"#fff",fontWeight:800,fontSize:13}}>{e.name[0]}</span>
                  </div>
                  <div style={{flex:1}}>
                    <div style={{fontWeight:700,fontSize:14,color:"#151c2e"}}>{e.name}</div>
                    <div style={{fontSize:12,color:"#66718c"}}>{e.empId||"-"} · {e.department} · {e.position}</div>
                  </div>
                  <span style={{fontSize:12,color:"#b0b8c8"}}>{e.joinDate}</span>
                  <span style={{color:"#2b8cff",fontSize:13}}>→</span>
                </div>
              ))}
              {employees.length===0&&<div style={{padding:"24px",textAlign:"center",color:"#b0b8c8",fontSize:13}}>등록된 입사자가 없습니다.</div>}
            </div>
          </>
        ):(
          <>
            <button onClick={()=>setEditTarget(null)} style={{background:"none",border:"none",color:"#66718c",fontSize:13,cursor:"pointer",fontFamily:"inherit",fontWeight:600,padding:0,marginBottom:14}}>← 목록으로</button>
            <div style={{background:"#f0f4ff",borderRadius:10,padding:"10px 14px",marginBottom:16,display:"flex",alignItems:"center",gap:10}}>
              <div style={{width:32,height:32,borderRadius:9,background:"linear-gradient(135deg,#2b8cff,#38bdf8)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                <span style={{color:"#fff",fontWeight:800,fontSize:12}}>{editTarget.name[0]}</span>
              </div>
              <span style={{fontWeight:700,fontSize:14,color:"#151c2e"}}>{editTarget.name} 정보 수정</span>
            </div>
            {[{k:"name",l:"성명 *",t:"text",p:"홍길동"},{k:"empId",l:"사번 *",t:"text",p:"EMP001"},
              {k:"department",l:"부서 *",t:"text",p:"개발팀"},{k:"position",l:"직급 *",t:"text",p:"사원"},
              {k:"joinDate",l:"입사일 *",t:"date",p:""},{k:"email",l:"이메일",t:"email",p:"hong@company.com"}
            ].map(f=>(
              <Field key={f.k} label={f.l}>
                <FI type={f.t} value={editEmpForm[f.k]||""} onChange={e=>setEditEmpForm(p=>({...p,[f.k]:e.target.value}))} placeholder={f.p}/>
              </Field>
            ))}
            <div style={{display:"flex",gap:10,marginTop:6}}>
              <PBtn onClick={saveEditEmp} color="#2b8cff" style={{flex:1}}>저장</PBtn>
              <OBtn onClick={()=>{setJoinModal(false);setEditTarget(null);}} style={{flex:1}}>취소</OBtn>
            </div>
          </>
        )}
      </Modal>
    )}

  </Shell>);
}

// ─────────────────────────────────────────────────────────
// APP ROOT
// ─────────────────────────────────────────────────────────
function UserOffboardingChecklist({employee,onBack}){
  const [checks,setChecks]=useState({});
  const [tpl,setTpl]=useState([]);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    Promise.all([load(`off_checks_${employee.id}`,true),load("offboarding_template",true)])
      .then(([c,t])=>{setChecks(c||{});setTpl(t||DEFAULT_OFFBOARDING_TEMPLATE);setLoading(false);});
  },[employee.id]);
  if(loading)return <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Pretendard',sans-serif"}}>불러오는 중...</div>;
  return <Shell bare><OffboardingDetail employee={employee} checks={checks} tpl={tpl} onBack={onBack}/></Shell>;
}

export default function App(){
  // 2026-09-30: 로그인 화면 제거 — 관리자만 사용하므로 바로 관리자 체크리스트로 시작.
  // (입사자/퇴사자 로그인·관리자 비밀번호 화면 코드는 남겨둠 — "home"으로 되돌리면 복구)
  const [view,setView]=useState("adminDash");
  const [currentUser,setCurrentUser]=useState(null);
  useEffect(()=>{
    const l=document.createElement("link");
    l.href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css";
    l.rel="stylesheet"; document.head.appendChild(l);
  },[]);
  function handleLogin(emp){
    if(emp.adminMode){setView("adminLogin");return;}
    setCurrentUser(emp);
    setView(emp.offboarding?"userOffboarding":"userChecklist");
  }
  if(view==="home")return <UserHome onLogin={handleLogin}/>;
  if(view==="userChecklist")return <UserChecklist employee={currentUser} onBack={()=>setView("home")}/>;
  if(view==="userOffboarding")return <UserOffboardingChecklist employee={currentUser} onBack={()=>setView("home")}/>;
  if(view==="adminLogin")return <AdminLogin onLogin={()=>setView("adminDash")} onBack={()=>setView("home")}/>;
  if(view==="adminDash")return <AdminDashboard onBack={null}/>;
  return null;
}

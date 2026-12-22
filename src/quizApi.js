// ─────────────────────────────────────────────────────────
// Quiz 관리 (2026-12-18) — Supabase 로그인 · 관리자 전용 함수 · '적용하기' 서버 함수
// DB 쪽은 HR\온보딩 퀴즈\Supabase_Quiz관리.sql, 서버 함수는 supabase/functions/quiz-publish/index.ts
//
// · 관리자 로그인은 Supabase Authentication 계정 + quiz_admins 명단(DB)으로 확인한다. 화면만 숨기는 게 아니라
//   결과·문제를 주는 DB 함수가 매번 다시 확인한다.
// · 로그인 창은 없다 — 인사팀 업무 포털에서 열면 포털이 로그인을 이어 준다 (2026-12-22).
// · 로그인 정보는 이 탭(sessionStorage)에만 둔다 — 브라우저를 닫으면 로그아웃된다.
// · GitHub 토큰은 여기 없다. '적용하기'는 서버 함수(quiz-publish)가 GitHub 에 올린다.
// ─────────────────────────────────────────────────────────
import { useSyncExternalStore } from "react";

export const SB_URL = "https://hontxxomiezpikjgwayv.supabase.co";
const SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhvbnR4eG9taWV6cGlramd3YXl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgwODkzODgsImV4cCI6MjA5MzY2NTM4OH0.l6oiw0zbWvpQ7DeJZLAm1gjNWaojfhPYQKuc1sdo5Rg";
const KEY = "bim_quiz_admin";

// 개발용 가짜 자료 (npm start 에서 주소 끝에 ?quizmock 를 붙였을 때만). 사이트에 올리는 빌드에는 들어가지 않는다.
let mock = null;
if (process.env.NODE_ENV !== "production") {
  try {
    const want = new URLSearchParams(window.location.search).has("quizmock") || window.sessionStorage.getItem("quizmock") === "1";
    if (want) { window.sessionStorage.setItem("quizmock", "1"); mock = require("./quizMock").default; }
  } catch { mock = null; }
}
export const IS_MOCK = !!mock;
export const mockEmployees = () => (mock ? mock.employees : null);

// ── 로그인 상태 ──
const read = () => { try { return JSON.parse(window.sessionStorage.getItem(KEY)) || null; } catch { return null; } };
let session = read();
const subs = new Set();
function write(s) {
  session = s || null;
  try { if (session) window.sessionStorage.setItem(KEY, JSON.stringify(session)); else window.sessionStorage.removeItem(KEY); } catch {}
  subs.forEach(f => f());
}
export function useQuizSession() {
  return useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => session);
}
export const getSession = () => session;

const toSession = d => ({
  access_token: d.access_token, refresh_token: d.refresh_token,
  expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
  email: d.user?.email || session?.email || "",
});
const authError = msg => Object.assign(new Error(msg || "로그인이 끝났습니다. 인사팀 업무 포털에서 다시 열어 주세요."), { auth: true });

async function rawRpc(fn, args, token) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SB_ANON, Authorization: `Bearer ${token || SB_ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify(args || {}),
  });
  const t = await r.text();
  let d = null; try { d = t ? JSON.parse(t) : null; } catch {}
  if (!r.ok) throw Object.assign(new Error(d?.message || `서버 오류 ${r.status}`), { status: r.status, code: d?.code });
  return d;
}

// 만료 1분 전이면 새 열쇠로 바꾼다 (동시에 여러 번 불려도 한 번만)
let refreshing = null;
async function token() {
  if (!session) throw authError();
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  if (!refreshing) {
    refreshing = (async () => {
      const r = await fetch(`${SB_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST", headers: { apikey: SB_ANON, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      });
      if (!r.ok) { write(null); throw authError(); }
      write({ ...toSession(await r.json()), admin: true });
    })().finally(() => { refreshing = null; });
  }
  await refreshing;
  return session.access_token;
}

async function adminRpc(fn, args) {
  const tok = await token();
  try { return await rawRpc(fn, args, tok); }
  catch (e) {
    if (e.status === 401) { write(null); throw authError(); }
    if (e.code === "42501") { write(null); throw authError("이 계정은 Quiz 관리 권한이 없습니다."); }
    throw e;
  }
}

// ── 포털에서 이어받는 로그인 (2026-12-22) ──
// 이 사이트에는 로그인 창이 없다. 인사팀 업무 포털이 이 창을 열었을 때, 포털이 건네는 로그인표를 받는다.
// 받은 표는 DB(quiz_is_admin)로 확인한 뒤에만 쓴다. 상태: "wait"(확인 중) | "none"(포털에서 열지 않음) | 오류 글
let portal = "none";
const setPortal = v => { portal = v; subs.forEach(f => f()); };
export function usePortalState() {
  return useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => portal);
}
function askPortal() {
  const opener = window.opener;
  if (mock || session || !opener) return;
  portal = "wait";
  const timer = setTimeout(() => setPortal("포털에서 답이 없습니다."), 20000);
  window.addEventListener("message", async function onMsg(e) {
    if (e.source !== opener || e.data?.type !== "bim-quiz-session") return;
    window.removeEventListener("message", onMsg);
    clearTimeout(timer);
    if (!e.data.ok || !e.data.session?.access_token) { setPortal(String(e.data.error || "포털 로그인을 이어받지 못했습니다.")); return; }
    const s = { ...toSession(e.data.session), email: String(e.data.session.email || "") };
    try {
      if (await rawRpc("quiz_is_admin", {}, s.access_token) !== true) { setPortal("이 계정은 Quiz 관리 권한이 없습니다. 관리자 명단(quiz_admins)을 확인해 주세요."); return; }
    } catch { setPortal("Supabase 에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요."); return; }
    portal = "none";
    write({ ...s, admin: true });
  });
  opener.postMessage({ type: "bim-quiz-ready" }, "*");   // 비밀 내용 없음 — '준비됐다'는 신호만
}
askPortal();
export async function mockLogin() { if (mock) write(await mock.login("mock@example.com", "mock")); }

export async function logout() {
  const s = session;
  write(null);
  if (mock || !s) return;
  fetch(`${SB_URL}/auth/v1/logout`, { method: "POST", headers: { apikey: SB_ANON, Authorization: `Bearer ${s.access_token}` } }).catch(() => {});
}

// ── 관리자 자료 ──
export const loadAdminData = () => (mock ? mock.loadAdminData() : adminRpc("quiz_admin_data"));
export const saveDraft = (questions, base) => (mock ? mock.saveDraft(questions, base) : adminRpc("quiz_admin_draft_save", { p_questions: questions, p_base: base }));
export const clearDraft = () => (mock ? mock.clearDraft() : adminRpc("quiz_admin_draft_clear"));
export const markSeenLive = v => (mock ? Promise.resolve() : adminRpc("quiz_version_seen_live", { p_version: v }).catch(() => {}));

// 입사자 화면이 지금 받는 문제 버전 (사이트의 quiz/questions.json — 캐시를 피해 매번 새로)
export async function fetchLiveVersion() {
  if (mock) return mock.liveVersion();
  try {
    const r = await fetch(`${process.env.PUBLIC_URL || ""}/quiz/questions.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const d = await r.json();
    return Number.isInteger(d?.version) ? d.version : null;
  } catch { return null; }
}

// '적용하기' — 서버 함수가 새 버전을 저장하고 GitHub 에 올린다
export async function publish(questions, note, base) {
  if (mock) return mock.publish(questions, note, base);
  const tok = await token();
  let r;
  try {
    r = await fetch(`${SB_URL}/functions/v1/quiz-publish`, {
      method: "POST",
      headers: { apikey: SB_ANON, Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
      body: JSON.stringify({ questions, note, base_version: base }),
    });
  } catch {
    throw Object.assign(new Error("서버 함수(quiz-publish)에 연결하지 못했습니다. 인터넷 연결이나 Supabase 설정을 확인해 주세요."), { step: "network" });
  }
  const d = await r.json().catch(() => null);
  if (r.status === 404) throw Object.assign(new Error("서버 함수 quiz-publish 가 아직 설치되지 않았습니다."), { step: "config" });
  if (r.status === 401) { write(null); throw Object.assign(authError(), { step: "auth" }); }
  if (!r.ok || !d?.ok) throw Object.assign(new Error(d?.error || `서버 오류 ${r.status}`), { step: d?.step || "server", status: r.status });
  return d;
}

// ── 체크리스트용 ──
// 'OJT 퀴즈 완료' 자동 체크: 누가 냈는지만 (누구나)
export async function loadQuizDone() {
  if (mock) return {};
  try {
    const rows = await rawRpc("quiz_done_for_checklist", {});
    return Object.fromEntries((Array.isArray(rows) ? rows : []).map(r => [r.emp_id, true]));
  } catch { return {}; }
}
// 상세 화면 점수: 관리자 로그인 때만
export async function loadQuizScores() {
  if (mock || !session) return {};
  try {
    const rows = await adminRpc("quiz_scores_for_checklist");
    return Object.fromEntries((Array.isArray(rows) ? rows : []).map(r => [r.emp_id, r]));
  } catch { return {}; }
}

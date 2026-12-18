// 개발용 가짜 자료 — npm start 화면 주소 끝에 ?quizmock 를 붙였을 때만 쓰인다 (사이트에 올리는 빌드에는 안 들어감).
// 이름·부서는 모두 지어낸 예시다. 실제 Supabase·GitHub 에는 아무것도 보내지 않는다.
const wait = ms => new Promise(r => setTimeout(r, ms));
const iso = (d, h = 10, m = 0) => new Date(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+09:00`).toISOString();

const employees = [
  ["홍길동", "개발팀", "사원", "2026-12-14"], ["김철수", "영업팀", "선임", "2026-12-14"], ["이영희", "기획팀", "사원", "2026-12-14"],
  ["박민수", "DX컨설팅1팀", "사원", "2026-12-07"], ["윤서준", "금융사업부", "사원", "2026-12-07"], ["최지우", "경영기획실", "책임", "2026-11-30"],
  ["정하늘", "개발팀", "사원", "2026-11-30"], ["강다은", "영업팀", "사원", "2026-11-16"], ["조민호", "DX컨설팅1팀", "선임", "2026-11-16"],
  ["한지민", "기획팀", "사원", "2026-11-02"], ["서지훈", "개발팀", "책임", "2026-10-19"], ["임수아", "금융사업부", "사원", "2026-10-19"],
  ["신도윤", "경영기획실", "사원", "2026-10-05"], ["권나연", "개발팀", "사원", "2026-09-21"], ["황예준", "영업팀", "수석", "2026-09-07"],
  ["송하린", "DX컨설팅1팀", "사원", "2026-08-24"],
].map(([name, department, position, joinDate], i) => ({ id: "mock" + (i + 1), empId: String(26001 + i), name, department, position, joinDate }));

let versions = null, results = null, draft = null, live = 2, nextId = 1000;
const clone = x => JSON.parse(JSON.stringify(x));

function grade(v, picks) {
  const qs = versions.find(x => x.version === v).questions;
  let score = 0;
  qs.forEach((q, i) => { if (picks[i] === q.answer) score += q.points; });
  score = Math.round(score * 10) / 10;
  return { score, total: 10, percent: Math.round(score * 10), answers: qs.map((q, i) => (picks[i] == null ? "미응답" : q.options[picks[i]])) };
}
// 정답 배열에서 몇 개만 틀리게 바꾼 답
const picksFor = (v, wrongAt) => versions.find(x => x.version === v).questions.map((q, i) => (wrongAt.includes(i) ? (q.answer + 1) % q.options.length : q.answer));

async function init() {
  if (versions) return;
  const r = await fetch(`/quiz/questions.json?t=${Date.now()}`);
  const v1 = (await r.json()).questions;
  const v2 = clone(v1);
  v2[1].text = "[증명서] 재직증명서·경력증명서를 발급하는 방법은?";
  v2[9].answer = 2;
  v2[8].points = 0.5; v2[9].points = 0.5;
  v2.push({ id: "q11", text: "[보안] 사내 메신저 비밀번호를 잊었을 때 올바른 대처는?", options: ["옆자리 동료 계정을 빌려 쓴다", "SWAT팀에 초기화를 요청한다", "새 계정을 직접 만든다", "그냥 메신저를 쓰지 않는다"], answer: 1, points: 1, explain: "비밀번호는 SWAT팀에 초기화를 요청합니다." });
  versions = [
    { version: 1, questions: v1, total: 10, note: "구글 설문과 같은 10문제 (처음 등록)", created_by: "처음 등록", created_at: iso("2026-12-18", 14, 20), status: "live", commit_sha: null, live_at: iso("2026-12-18", 14, 20) },
    { version: 2, questions: v2, total: 10, note: "경력증명서 안내 추가, 보안 문제 1개 추가", created_by: "hr.admin@bimatrix.co.kr", created_at: iso("2026-12-19", 10, 2), status: "live", commit_sha: "abc1234", live_at: iso("2026-12-19", 10, 6) },
  ];
  const add = (name, dept, join, date, h, v, wrong, source = "quiz") => {
    const picks = picksFor(v, wrong);
    results.push({ id: nextId++, created_at: iso(date, h, 10 + (nextId % 40)), name, department: dept, join_date: join, quiz_version: v, picks, source, ...grade(v, picks) });
  };
  results = [];
  const E = n => employees.find(e => e.name === n);
  const A = (n, date, h, v, wrong) => add(n, E(n).department, E(n).joinDate, date, h, v, wrong);
  A("송하린", "2026-08-25", 9, 1, [6]);
  A("황예준", "2026-09-08", 11, 1, [1, 6]);
  A("권나연", "2026-09-22", 10, 1, []);
  A("신도윤", "2026-10-06", 15, 1, [4, 6, 7]);
  A("임수아", "2026-10-20", 10, 1, [6, 9]);
  A("서지훈", "2026-10-20", 13, 1, [2]);
  A("한지민", "2026-11-03", 10, 1, [0, 1, 4, 6, 7, 8]);
  A("한지민", "2026-11-04", 9, 1, [6, 7]);
  A("조민호", "2026-11-17", 16, 1, [6]);
  A("강다은", "2026-11-17", 11, 1, [1, 6, 9]);
  A("정하늘", "2026-12-01", 10, 1, [3, 6]);
  A("박민수", "2026-12-08", 10, 2, [1, 9]);
  A("박민수", "2026-12-09", 14, 2, []);
  A("윤서준", "2026-12-09", 9, 2, [6, 10]);
  A("김철수", "2026-12-19", 11, 2, [0, 1, 4, 6, 7, 9]);
  add("홍길똥", "개발팀", "2026-12-14", "2026-12-19", 15, 2, [6]);       // 이름 오타 — 명단에 없는 응시자
}

const quizMock = {
  employees,
  async login(email, password) {
    await wait(400);
    if (password === "x") throw new Error("이메일 또는 비밀번호가 맞지 않습니다.");
    if (/^no/.test(email)) throw new Error("이 계정은 Quiz 관리 권한이 없습니다. 관리자 명단(quiz_admins)에 이메일을 등록해 주세요.");
    return { access_token: "mock", refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, email: email || "hr.admin@bimatrix.co.kr", admin: true };
  },
  async loadAdminData() {
    await init(); await wait(300);
    return { results: clone(results), versions: clone(versions), draft: draft && clone(draft), me: "hr.admin@bimatrix.co.kr" };
  },
  async saveDraft(questions, base) {
    await wait(300);
    draft = { questions: clone(questions), base_version: base, saved_by: "hr.admin@bimatrix.co.kr", saved_at: new Date().toISOString() };
    return draft.saved_at;
  },
  async clearDraft() { await wait(200); draft = null; },
  async liveVersion() { await init(); return live; },
  async publish(questions, note, base) {
    await init(); await wait(1200);
    const latest = Math.max(...versions.filter(v => v.status !== "pending").map(v => v.version));
    if (base !== latest) throw Object.assign(new Error(`그 사이에 다른 관리자가 문제를 적용했습니다 (지금 v${latest}).`), { step: "save" });
    if (/실패/.test(note || "")) throw Object.assign(new Error("GitHub 토큰이 만료되었거나 맞지 않습니다. 토큰을 새로 발급해 Secrets 의 GITHUB_TOKEN 을 바꿔 주세요."), { step: "github" });
    const v = latest + 1;
    versions.push({ version: v, questions: clone(questions), total: 10, note: note || null, created_by: "hr.admin@bimatrix.co.kr", created_at: new Date().toISOString(), status: "committed", commit_sha: "f00d" + v, live_at: null });
    setTimeout(() => { live = v; const x = versions.find(y => y.version === v); if (x) { x.status = "live"; x.live_at = new Date().toISOString(); } }, 9000);
    return { ok: true, version: v, commit: "f00d" + v };
  },
};
export default quizMock;

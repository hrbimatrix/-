// ════════════════════════════════════════════════════════════════════
// Supabase Edge Function: quiz-publish (2026-12-18)
// 입퇴사 체크리스트 Quiz 탭의 '적용하기' → 문제를 새 버전으로 저장하고,
// GitHub 저장소의 public/quiz/questions.json 을 바꿔 입사자 퀴즈 화면에 반영한다 (자동 배포 3~5분).
//
// 설치: Supabase → Edge Functions → Deploy a new function → Via Editor
//       이름 quiz-publish → 이 파일 내용을 통째로 붙여 넣고 Deploy
// 비밀값: Edge Functions → Secrets
//       GITHUB_TOKEN  = hrbimatrix/- 저장소에만, Contents 읽기·쓰기만 허용한 fine-grained 토큰 (필수)
//       GITHUB_REPO   = hrbimatrix/-   (선택, 기본값 같음)
//       GITHUB_BRANCH = main           (선택, 기본값 같음)
//
// 지키는 것
//   · GitHub 토큰은 이 서버 함수에만 있다. 체크리스트 화면 코드에는 없다.
//   · 로그인한 인사팀 관리자(quiz_admins 명단)만 쓸 수 있다 — DB 함수가 다시 확인한다.
//   · GitHub 에는 문제 파일만 올린다. 이름·결과·관리자 이메일 같은 개인정보는 파일에도 기록 메모에도 넣지 않는다.
// ════════════════════════════════════════════════════════════════════

const ORIGINS = ["https://onboarding.bimatrix.co.kr", "http://localhost:3123"];
const FILE_PATH = "public/quiz/questions.json";

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// UTF-8 글자 → base64 (GitHub 파일 내용 형식)
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function githubMessage(status: number, body: string): string {
  if (status === 401) return "GitHub 토큰이 만료되었거나 맞지 않습니다. 토큰을 새로 발급해 Secrets 의 GITHUB_TOKEN 을 바꿔 주세요.";
  if (status === 403) return "GitHub 토큰에 이 저장소의 파일 쓰기 권한(Contents: Read and write)이 없거나, 조직 승인이 아직 안 됐습니다.";
  if (status === 404) return "GitHub 저장소나 브랜치를 찾지 못했습니다. 토큰이 hrbimatrix/- 저장소에 접근할 수 있는지 확인해 주세요.";
  if (status === 409) return "GitHub 저장소가 그 사이에 바뀌었습니다. 잠시 후 다시 시도해 주세요.";
  if (status === 422) return "GitHub 가 파일을 받지 않았습니다 (" + body.slice(0, 120) + ")";
  return `GitHub 오류 ${status}`;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  const cors = corsHeaders(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
  if (req.method !== "POST") return reply(405, { error: "POST 만 받습니다" });

  const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
  const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const TOKEN = Deno.env.get("GITHUB_TOKEN") ?? "";
  const REPO = Deno.env.get("GITHUB_REPO") || "hrbimatrix/-";
  const BRANCH = Deno.env.get("GITHUB_BRANCH") || "main";
  if (!TOKEN) return reply(500, { step: "config", error: "서버에 GitHub 토큰(GITHUB_TOKEN)이 아직 설정되지 않았습니다." });

  // DB 함수 부르기 — 로그인한 관리자 권한 그대로 (DB 가 관리자 명단을 다시 확인한다)
  const auth = req.headers.get("Authorization") ?? "";
  const rpc = async (fn: string, args: unknown) => {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: SB_ANON, Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify(args ?? {}),
    });
    const text = await r.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* 글자 그대로 */ }
    if (!r.ok) {
      const err = new Error(data?.message || text || `DB 오류 ${r.status}`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    return data;
  };

  let body: any;
  try { body = await req.json(); } catch { return reply(400, { step: "input", error: "요청 형식이 맞지 않습니다." }); }

  // 1) 관리자 확인
  let isAdmin = false;
  try { isAdmin = (await rpc("quiz_is_admin", {})) === true; } catch { isAdmin = false; }
  if (!isAdmin) return reply(403, { step: "auth", error: "인사팀 관리자만 적용할 수 있습니다. 다시 로그인해 주세요." });

  // 2) 새 버전 저장 — DB 함수가 문제를 검사하고(빈 문제·정답 없음·중복 선택지·총점 10점) 깔끔하게 정리해 돌려준다
  let ver: { version: number; total: number; questions: unknown[] };
  try {
    ver = await rpc("quiz_version_create", {
      p_questions: body?.questions,
      p_note: String(body?.note ?? "").slice(0, 300),
      p_base: body?.base_version ?? null,
    });
  } catch (e) {
    const status = (e as { status?: number }).status === 409 ? 409 : 400;
    return reply(status, { step: "save", error: (e as Error).message });
  }

  // 3) GitHub 의 questions.json 바꾸기 (개인정보 없음: 문제·보기·정답·배점·해설·버전만)
  const file = { version: ver.version, total: ver.total, updated_at: new Date().toISOString().slice(0, 10), questions: ver.questions };
  const content = toBase64(JSON.stringify(file, null, 2) + "\n");
  const path = FILE_PATH.split("/").map(encodeURIComponent).join("/");
  const gh = (url: string, init: RequestInit = {}) =>
    fetch(`https://api.github.com/repos/${REPO}/${url}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "bimatrix-quiz-publish",
        ...(init.headers ?? {}),
      },
    });

  try {
    let commit = "";
    for (let attempt = 1; attempt <= 2; attempt++) {     // 그 사이 파일이 바뀌었으면(409) 한 번 더
      let sha: string | undefined;
      const cur = await gh(`contents/${path}?ref=${encodeURIComponent(BRANCH)}`);
      if (cur.ok) sha = (await cur.json())?.sha;
      else if (cur.status !== 404) throw new Error(githubMessage(cur.status, await cur.text()));
      const put = await gh(`contents/${path}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: `OJT 퀴즈 문제 v${ver.version} 적용`, content, branch: BRANCH, ...(sha ? { sha } : {}) }),
      });
      if (put.ok) { commit = (await put.json())?.commit?.sha ?? ""; break; }
      const text = await put.text();
      if (put.status === 409 && attempt === 1) continue;
      throw new Error(githubMessage(put.status, text));
    }
    await rpc("quiz_version_mark", { p_version: ver.version, p_ok: true, p_commit: commit }).catch(() => {});
    return reply(200, { ok: true, version: ver.version, commit });
  } catch (e) {
    // 실패하면 방금 만든 버전 기록을 지운다 (입사자 화면은 그대로)
    await rpc("quiz_version_mark", { p_version: ver.version, p_ok: false, p_commit: null }).catch(() => {});
    return reply(502, { step: "github", error: (e as Error).message || "GitHub 연결에 실패했습니다." });
  }
});

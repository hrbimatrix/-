// 입퇴사 체크리스트 알림 메일 발송 창구 (Supabase Edge Function: checklist-notify)
// 2026-11-30 — 개인 Gmail(EmailJS) 대신 회사 메일(insa@)로 보내도록 교체.
//
// 안전장치
//  - 받는 사람은 insa@bimatrix.co.kr 로 고정 (화면에서 바꿀 수 없음)
//  - 체크리스트 주소에서 온 요청만 받음
//  - 제목 200자·본문 1만 자까지, 이 창구 하나당 10분에 30통까지
// 필요한 비밀값(Edge Functions → Secrets): SMTP_USER, SMTP_PASS — 임시사원증 창구(tempid-notify)와 같은 값을 함께 씀

import nodemailer from "npm:nodemailer@6.9.16";

const ALLOWED_ORIGINS = [
  "https://onboarding.bimatrix.co.kr",
  "https://hrbimatrix.github.io",
  "https://onboarding-sigma-tawny.vercel.app", // 옮기는 동안만 — 옛 Vercel 정리 후 지워도 됨
];
const TO = "insa@bimatrix.co.kr";
const FROM_NAME = "비아이매트릭스 인사기획팀";
const LIMIT = 30, WINDOW_MS = 10 * 60 * 1000;
const sentAt: number[] = [];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function corsHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const headers = corsHeaders(origin);
  const reply = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405, { ok: false, text: "POST 요청만 받습니다." });
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { ok: false, text: "허용되지 않은 곳에서 온 요청입니다." });

  let p: Record<string, unknown>;
  try { p = await req.json(); } catch { return reply(400, { ok: false, text: "요청 내용을 읽을 수 없습니다." }); }
  const subject = String(p.subject ?? "").replace(/[\r\n]/g, " ").trim().slice(0, 200);
  const body = String(p.body ?? "").slice(0, 10000);
  if (!subject || !body.trim()) return reply(400, { ok: false, text: "제목과 본문이 필요합니다." });

  const now = Date.now();
  while (sentAt.length && now - sentAt[0] > WINDOW_MS) sentAt.shift();
  if (sentAt.length >= LIMIT) return reply(429, { ok: false, text: "잠시 후 다시 시도해 주세요(10분당 발송 한도)." });

  const user = Deno.env.get("SMTP_USER"), pass = Deno.env.get("SMTP_PASS");
  if (!user || !pass) return reply(500, { ok: false, text: "발송 계정 설정(SMTP_USER/SMTP_PASS)이 비어 있습니다." });

  const html = `<div style="font-family:'NanumGothic','나눔고딕',sans-serif; font-size:11pt; line-height:1.8; color:#111;">${
    esc(body).replace(/\n/g, "<br>")
  }</div>`;

  try {
    const transporter = nodemailer.createTransport({
      host: "smtp.mailplug.co.kr", port: 465, secure: true, auth: { user, pass },
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    });
    await transporter.sendMail({ from: { name: FROM_NAME, address: user }, to: TO, subject, html, text: body });
    sentAt.push(now);
    return reply(200, { ok: true, text: "발송 완료" });
  } catch (e) {
    return reply(502, { ok: false, text: "SMTP: " + (e instanceof Error ? e.message : String(e)) });
  }
});

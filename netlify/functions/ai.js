import { getStore } from "@netlify/blobs";
const DAY = 864e5;
const fail = (message, status) => Response.json({ message }, { status });

export default async (req, context) => {
  if (req.method !== "POST") return fail("POST only", 405);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail("خدمة الذكاء الاصطناعي غير مفعّلة بعد", 503);

  let body;
  try {
    const raw = await req.text();
    if (raw.length > 60000) return fail("النص طويل جداً، حدد جزءاً أصغر", 413);
    body = JSON.parse(raw);
  } catch { return fail("طلب غير صالح", 400); }

  const id = String(body?.device || "");
  const list = body?.contents;
  if (!/^[\w-]{12,64}$/.test(id) || !Array.isArray(list) || !list.length || list.length > 20)
    return fail("طلب غير صالح", 400);
  // Only plain text is forwarded to Gemini.
  const contents = list.map((m) => ({
    role: m?.role === "model" ? "model" : "user",
    parts: [{ text: String(m?.parts?.[0]?.text || "") }],
  }));

  const store = getStore({ name: "mutamayizun", consistency: "strong" });
  const user = await store.get("u_" + id, { type: "json" });
  if (!user || !(user.owner || (user.until || 0) > Date.now() || user.start + 7 * DAY > Date.now()))
    return fail("انتهى اشتراكك، جدّده لتتابع", 403);

  // Daily caps protect your Gemini bill. The owner is exempt.
  if (!user.owner) {
    const today = new Date().toISOString().slice(0, 10);
    const caps = [
      [`n_${today}_d_${id}`, Number(process.env.DEVICE_DAILY_LIMIT || 150)],
      [`n_${today}_ip_${context?.ip || "unknown"}`, Number(process.env.IP_DAILY_LIMIT || 600)],
      [`n_${today}_all`, Number(process.env.GLOBAL_DAILY_LIMIT || 3000)],
    ];
    const used = await Promise.all(caps.map(async ([k]) => (await store.get(k, { type: "json" })) || 0));
    if (used.some((n, i) => n >= caps[i][1])) return fail("وصلت للحد اليومي، حاول غداً", 429);
    await Promise.all(caps.map(([k], i) => store.setJSON(k, used[i] + 1)));
  }

  const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
  const upstream = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents,
        generationConfig: { maxOutputTokens: 8192, ...(body.json ? { responseMimeType: "application/json" } : {}) },
      }),
    }
  );
  if (!upstream.ok) return fail("تعذر الاتصال بخدمة الذكاء الاصطناعي", 502);
  return new Response(upstream.body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
};

import { getStore } from "@netlify/blobs";
const DAY = 864e5;
const reply = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export default async (req) => {
  if (req.method !== "POST") return reply({ message: "POST only" }, 405);
  let body;
  try { body = await req.json(); } catch { return reply({ message: "bad request" }, 400); }
  const id = String(body?.device || "");
  if (!/^[\w-]{12,64}$/.test(id)) return reply({ message: "bad device" }, 400);

  const store = getStore({ name: "mutamayizun", consistency: "strong" });
  let user = await store.get("u_" + id, { type: "json" });
  if (!user) { user = { start: Date.now() }; await store.setJSON("u_" + id, user); }

  if (body.code) {
    const code = String(body.code).trim().toUpperCase();
    if (code === (process.env.OWNER_CODE || "OWNER-99X88Z").toUpperCase()) {
      user.owner = true;
      await store.setJSON("u_" + id, user);
    }
    if (user.owner) return reply({ ok: true, owner: true, active: true });
    const codes = (process.env.ACTIVATION_CODES || "MT-8W2C3,GZ-8TYA7,JW-945ZQ,MD-J4CY9,VIP-WUU2Z")
      .split(",").map((c) => c.trim().toUpperCase());
    if (!codes.includes(code)) return reply({ ok: false, message: "الكود غير صحيح" });
    const used = await store.get("c_" + code, { type: "json" });
    if (used && used.id !== id) return reply({ ok: false, message: "هذا الكود مستخدم على جهاز آخر" });
    if (!used) {
      user.until = Math.max(user.until || 0, Date.now()) + 30 * DAY;
      await store.setJSON("c_" + code, { id, at: Date.now() });
      await store.setJSON("u_" + id, user);
    }
  }

  if (user.owner) return reply({ ok: true, owner: true, active: true });

  const paid = (user.until || 0) > Date.now();
  const end = paid ? user.until : user.start + 7 * DAY;
  const days = Math.max(0, Math.ceil((end - Date.now()) / DAY));
  return reply({ ok: true, paid, days, active: end > Date.now() });
};

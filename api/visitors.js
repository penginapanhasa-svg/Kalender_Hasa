function sendJson(response, status, payload) {
  response.status(status).setHeader("Cache-Control", "no-store");
  response.json(payload);
}

function getSingkawangDateKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Pontianak",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export default async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, { error: "Metode tidak diizinkan." });
    return;
  }

  const redisUrl =
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.UPSTASH_REDIS_KV_REST_API_URL;
  const redisToken =
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.UPSTASH_REDIS_KV_REST_API_TOKEN;
  if (!redisUrl || !redisToken) {
    sendJson(response, 503, { error: "Penghitung pengunjung belum dikonfigurasi." });
    return;
  }

  const dateKey = getSingkawangDateKey();
  const counterKey = `penginapan-hasa:visits:${dateKey}`;
  let upstream;
  try {
    upstream = await fetch(`${redisUrl.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", counterKey],
        ["EXPIRE", counterKey, 172800],
      ]),
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    console.error("Gagal menghubungi penyimpanan penghitung pengunjung:", error);
    sendJson(response, 502, { error: "Penghitung pengunjung tidak dapat dihubungi." });
    return;
  }

  if (!upstream.ok) {
    console.error(`Penyimpanan penghitung pengunjung merespons ${upstream.status}.`);
    sendJson(response, 502, { error: "Penghitung pengunjung gagal diperbarui." });
    return;
  }

  let results;
  try {
    results = await upstream.json();
  } catch (error) {
    console.error("Respons penyimpanan penghitung pengunjung bukan JSON yang valid:", error);
    sendJson(response, 502, { error: "Respons penghitung pengunjung tidak valid." });
    return;
  }

  if (!Array.isArray(results) || results.length !== 2) {
    console.error("Penyimpanan penghitung pengunjung mengembalikan format yang tidak valid.");
    sendJson(response, 502, { error: "Penghitung pengunjung mengembalikan hasil tidak valid." });
    return;
  }

  const count = results[0] && results[0].result;
  const expirySet = results[1] && results[1].result;
  if (!Number.isSafeInteger(count) || count < 1 || expirySet !== 1) {
    console.error("Penyimpanan penghitung pengunjung mengembalikan hasil yang tidak valid.");
    sendJson(response, 502, { error: "Penghitung pengunjung mengembalikan hasil tidak valid." });
    return;
  }

  sendJson(response, 200, { count });
}

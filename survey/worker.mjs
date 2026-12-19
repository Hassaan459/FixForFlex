const choices = ["yes", "no", "prefer-not-to-say"];
const voteId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
};
const json = (value, status = 200) => Response.json(value, { status, headers });

async function submitVote(request, db) {
  const reader = request.body?.getReader();
  if (!reader) return json({ error: "Missing vote" }, 400);

  let size = 0;
  let body = "";
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 512) {
      await reader.cancel();
      return json({ error: "Vote is too large" }, 413);
    }
    body += decoder.decode(value, { stream: true });
  }

  let vote;
  try { vote = JSON.parse(body + decoder.decode()); }
  catch { return json({ error: "Invalid vote" }, 400); }
  if (typeof vote?.id !== "string" || !voteId.test(vote.id) || !choices.includes(vote.choice)) {
    return json({ error: "Invalid vote" }, 400);
  }

  const saved = await db.prepare(`
    INSERT INTO android_votes (id, choice) VALUES (?1, ?2)
    ON CONFLICT(id) DO UPDATE SET id = excluded.id
    RETURNING choice
  `).bind(vote.id.toLowerCase(), vote.choice).first();
  return json({ choice: saved.choice });
}

async function showResults(db) {
  const counts = await db.prepare(`
    SELECT COUNT(*) AS total,
           COUNT(CASE WHEN choice = 'yes' THEN 1 END) AS yes,
           COUNT(CASE WHEN choice = 'no' THEN 1 END) AS no,
           COUNT(CASE WHEN choice = 'prefer-not-to-say' THEN 1 END) AS prefer_not_to_say
    FROM android_votes
  `).first();
  return new Response(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>FixForFlex Android survey</title>
<style>
  body { font: 1rem system-ui, sans-serif; max-width: 34rem; margin: 3rem auto; padding: 0 1rem; color-scheme: light dark; }
  div { display: flex; justify-content: space-between; gap: 1rem; padding: .8rem 0; border-bottom: 1px solid GrayText; }
  dd { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }
</style>
<h1>FixForFlex Android survey</h1>
<dl>
  <div><dt>Total responses</dt><dd>${counts.total}</dd></div>
  <div><dt>Yes</dt><dd>${counts.yes}</dd></div>
  <div><dt>No</dt><dd>${counts.no}</dd></div>
  <div><dt>Prefer not to say</dt><dd>${counts.prefer_not_to_say}</dd></div>
</dl>
</html>`, { headers: { ...headers, "Content-Type": "text/html; charset=UTF-8" } });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === "/" && request.method === "GET") return await showResults(env.DB);
      if (pathname === "/vote" && request.method === "POST") return await submitVote(request, env.DB);
      if (pathname === "/vote" && request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: { ...headers, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST" },
        });
      }
      return json({ error: "Not found" }, 404);
    } catch (error) {
      console.error("Survey request failed", error.name);
      return json({ error: "Survey temporarily unavailable" }, 503);
    }
  },
};

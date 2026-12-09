// Shared leaderboard: a Redis sorted set on Upstash (Vercel Marketplace → Upstash Redis).
// Reads the env vars that integration sets: KV_REST_API_URL / KV_REST_API_TOKEN
// (or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).

const BOARD_KEY = 'frostdash:board';
const TOP_N = 10;
const MAX_POINTS_PER_SEC = 200; // top speed is ~62 m/s plus up to ~85/s of gifts; anything above this is not a real run

const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis<T = unknown>(...commands: (string | number)[][]): Promise<T[]> {
  if (!url || !token) throw new Error('Leaderboard storage is not configured');
  const res = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  const out = (await res.json()) as { result?: T; error?: string }[];
  return out.map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result as T;
  });
}

async function top() {
  const [flat] = await redis<string[]>(['ZRANGE', BOARD_KEY, 0, TOP_N - 1, 'REV', 'WITHSCORES']);
  const entries: { name: string; score: number }[] = [];
  for (let i = 0; i < flat.length; i += 2) entries.push({ name: flat[i], score: Number(flat[i + 1]) });
  return entries;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export async function GET() {
  try {
    return json({ top: await top() });
  } catch (e) {
    return json({ error: (e as Error).message }, 503);
  }
}

export async function POST(request: Request) {
  let body: { name?: unknown; score?: unknown; durationMs?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Bad JSON' }, 400);
  }

  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, 12) : '';
  const score = Number(body.score);
  const durationMs = Number(body.durationMs);
  if (!name || !/^[\p{L}\p{N} _.\-!?']+$/u.test(name)) return json({ error: 'Bad name' }, 400);
  if (!Number.isInteger(score) || score < 0 || score > 1_000_000) return json({ error: 'Bad score' }, 400);
  if (!Number.isFinite(durationMs) || durationMs <= 0) return json({ error: 'Bad duration' }, 400);
  if (score > (durationMs / 1000) * MAX_POINTS_PER_SEC + 100) return json({ error: 'Nice try 🎅' }, 400);

  const ip = (request.headers.get('x-forwarded-for') ?? 'anon').split(',')[0].trim();
  try {
    const [allowed] = await redis<string | null>(['SET', `frostdash:rl:${ip}`, '1', 'EX', 3, 'NX']);
    if (allowed === null) return json({ error: 'Slow down' }, 429);
    await redis(['ZADD', BOARD_KEY, 'GT', score, name]);
    return json({ top: await top() });
  } catch (e) {
    return json({ error: (e as Error).message }, 503);
  }
}

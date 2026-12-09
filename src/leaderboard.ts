export type Entry = { name: string; score: number };

const LOCAL_KEY = 'frostdash.local-board';

function readLocal(): Entry[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]') as Entry[];
  } catch {
    return [];
  }
}

function writeLocal(entries: Entry[]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(entries));
  } catch {
    /* storage unavailable: board just won't persist */
  }
}

function localSubmit(name: string, score: number): Entry[] {
  const board = readLocal();
  const existing = board.find((e) => e.name === name);
  if (existing) existing.score = Math.max(existing.score, score);
  else board.push({ name, score });
  board.sort((a, b) => b.score - a.score);
  const top = board.slice(0, 10);
  writeLocal(top);
  return top;
}

/** Shared board from /api/scores; falls back to this browser's own board if the API isn't there. */
export async function fetchBoard(): Promise<Entry[]> {
  try {
    const res = await fetch('/api/scores');
    if (!res.ok) throw new Error(String(res.status));
    return ((await res.json()) as { top: Entry[] }).top;
  } catch {
    return readLocal();
  }
}

export async function submitScore(name: string, score: number, durationMs: number): Promise<Entry[]> {
  try {
    const res = await fetch('/api/scores', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, score, durationMs }),
    });
    // 400/429: the shared board is up but refused this score, so show the shared board as-is.
    if (res.status === 400 || res.status === 429) return fetchBoard();
    if (!res.ok) throw new Error(String(res.status));
    return ((await res.json()) as { top: Entry[] }).top;
  } catch {
    return localSubmit(name, score);
  }
}

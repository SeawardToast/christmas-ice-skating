# Frost Dash

An endless ice-skating runner with a Christmas theme. Built with three.js and Vite, deployed on Vercel, with a shared leaderboard.

## Play

- **Desktop:** ← → switch lanes, ↑ / Space jump, ↓ duck
- **Phone:** swipe left/right, swipe up to jump, swipe down to duck

Dodge snowmen, jump logs, duck under candy-cane garlands, grab gifts (+25 each).

## Develop

```bash
npm install
npm run dev
```

The dev server has no API, so the leaderboard falls back to this browser's localStorage.

## Leaderboard (Vercel)

`api/scores.ts` is a Vercel Function backed by a Redis sorted set on Upstash. In the Vercel project, add **Upstash Redis** from the Marketplace (Storage tab) and connect it; it sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, which the function reads. Redeploy after connecting.

- `GET /api/scores`: top 10
- `POST /api/scores` `{ name, score, durationMs }`: keeps each name's best score; scores impossible for the run's length are rejected, and each IP can post once every 3 seconds.

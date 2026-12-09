# Turning (Temple Run-style corners)

Status: needs-triage

Settled in a grilling session (Q1-Q15). All recommended answers accepted.

## Behaviour

- **Corners (Q1):** forced 90° corners and T-junctions. The track visibly ends; the player must turn.
- **Miss (Q2):** not turning in time crashes into the boards: game over.
- **Input (Q3, Q13):** a turn window opens for the last 1.2s (time, not distance) before the corner.
  Left/right in the window turns, only in a direction the corner allows. An input toward a wall is
  treated as a lane switch. Outside the window nothing turns. Input is buffered (also during the swing).
  Keys and swipes both work.
- **T-junctions (Q10):** either direction is valid; segments afterwards look the same.
- **Frequency (Q4, Q14):** first corner ~15s in, then every 10-15s, gap shrinking with `difficulty()` toward ~10s.
- **Run-up (Q5):** the last 1.2s before a corner has no obstacles. Rows and gifts resume once the corner is behind the player.
- **Lanes (Q11):** lane index is kept through a turn (middle stays middle); lanes rotate with the track.
- **Score (Q8):** distance keeps counting through corners (separate `distance` total) + 25/gift + 10 per successful turn.
  Anti-cheat cap in `api/scores.ts` (200 pts/s) must still hold.
- **Feel (Q9):** 0.35s smooth camera swing with a skater lean; speed constant through the turn.
- **Visuals (Q6, Q12):** rink boards with the existing bulb lights; curved board wall at the outer corner; trees/bulbs
  resume on the new straight only; old scenery removed once behind the player.

## Design (Q7) - needs an ADR

Rotating frame: the world stays on the z axis. At each corner the next segment is spawned in the new heading and the
scene is rotated -90° (or +90°) about the corner. After the turn `pz` continues as the straight-line distance within the
segment; a separate `distance` total feeds the score. Reuses nearly all current spawn/collision/scenery code.

## Plan (Q15)

1. Throwaway prototype in `prototype/`: one straight, one corner, one straight; boxes only, camera swing, turn window, debug overlay.
2. If it feels right: glossary terms (Turn, Segment, Heading) + ADR for the rotating-frame decision.
3. Extract track/heading logic into a deep module with a small interface; build it test-first (`/tdd`): turn windows,
   spawn placement, collision after a turn.
4. Wire into `src/main.ts`; `/code-review` against this spec.

## Open

- Mobile: confirm swipe left/right feels fine for both lane switch and turn in the prototype.

# Turns keep the world axis-aligned and rotate the frame at each corner

The game is built around a single travel axis (obstacles, scenery, collisions and camera all use distance along it), so a **Turn** re-bases the frame at the **Corner**: the next **Segment** is spawned along the new **Heading** and the scene is rotated 90° about the corner, instead of giving every object an (x, z) position and a heading-aware collision test. This reuses nearly all existing spawn, collision and scenery code; the skater's travel coordinate keeps decreasing across corners, so distance and score stay continuous.

## Considered Options

- **Heading plus world position everywhere.** More flexible (curves, branching paths) but means rewriting collision, spawning and recycling; rejected as far more work than forced 90° corners need.

## Consequences

- Each segment needs its own scenery that can be swapped out and swung away at a turn, and anything beyond a segment's end must be clipped.
- Anything that moves in world space (snow, sky, lights) must be re-based or rotated with the scene at each **Turn**.
- Non-90° or branching tracks would need revisiting this decision.

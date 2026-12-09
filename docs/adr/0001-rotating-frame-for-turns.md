# Turns keep the world axis-aligned and rotate the frame at each corner

The game is built around a single travel axis (obstacles, scenery, collisions and camera all use distance along it), so a **Turn** re-bases the frame at the **Corner**: the next **Segment** is spawned along the new **Heading** and the scene is rotated 90° about the corner, instead of giving every object an (x, z) position and a heading-aware collision test. This reuses nearly all existing spawn, collision and scenery code; a separate running distance total keeps the score continuous across corners.

## Considered Options

- **Heading plus world position everywhere.** More flexible (curves, branching paths) but means rewriting collision, spawning and recycling; rejected as far more work than forced 90° corners need.

## Consequences

- Score can no longer be derived from the within-segment distance alone; it needs its own distance total.
- Anything that moves in world space (snow, sky, lights) must be re-based or rotated with the scene at each **Turn**.
- Non-90° or branching tracks would need revisiting this decision.

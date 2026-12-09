# Frost Dash

An endless Christmas ice-skating runner: the skater dodges obstacles along a rink and now turns at corners, Temple Run style.

## Language

**Lane**:
One of the three parallel paths across the width of the track that the skater can switch between.
_Avoid_: Column, track (for a single lane)

**Segment**:
A straight stretch of track between two **Corners**, or between the start and the first **Corner**.
_Avoid_: Section, stage, chunk

**Corner**:
A point where a **Segment** ends and the skater must **Turn**. It is either a single-direction bend or a T-junction that allows both directions.
_Avoid_: Intersection, bend, junction (use "T-junction" only for the two-way kind)

**Turn**:
A 90° change of **Heading** made by the skater at a **Corner**, after a left or right input during the **Turn window**. Missing it ends the run.
_Avoid_: Rotation, swerve (swerving is switching **Lanes**)

**Turn window**:
The last stretch of approach to a **Corner**, measured in seconds of travel, in which a left or right input queues a **Turn** instead of switching **Lanes**.
_Avoid_: Turn zone, grace period

**Heading**:
The direction the skater is travelling along the current **Segment**.
_Avoid_: Orientation, facing

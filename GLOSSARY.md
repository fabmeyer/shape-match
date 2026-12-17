# Shape Match

A learning game in which students reshape a NURBS surface until it matches a target surface, level by level.

Definitions describe the current game. The capitalised terms are the team's vocabulary for code and internal documents. In everything players or an audience read (the game's own text and the slides), concepts are written in lowercase (the target, the best fit, the shape distance, the tolerance, the layout, a hand-in); only the names of things a player sees labelled on screen keep their capital, such as the Board, Level 1, the Match, Stars, the Hand in button and Explain. Agreed next steps are recorded in [the plan](docs/PLAN.md#agreed-next-steps).

## Shapes

**Target**:
The surface the learner has to reproduce in a Task. Its control net is known, so every Task has a known solution.
_Avoid_: Reference shape, goal shape

**Learner surface**:
The surface the learner edits during a Task.
_Avoid_: User shape, user surface

**Layout**:
The structure of a control net: the number of control points in u and v, the degrees and the knot vectors. The Target and the starting Learner surface of a Level share one Layout. Different Levels can have different Layouts. Inside a Level, knot insertion changes the Learner surface's Layout without changing its shape.
_Avoid_: Net structure, topology

**Reference model**:
A NURBS surface whose exact geometry is known in closed form, used to check that the CPU and the GPU evaluate surfaces correctly: an open Bézier patch, a sphere, a torus. It is not a Target and never appears in a Level.
_Avoid_: Test model, course model

## Grading

**Shape distance**:
A non-negative number measuring the Learner surface's distance from the Target, relative to the Target's size. Levels use either the Paired distance or an approximate two-sided nearest-triangle distance (ADR 0002). Lower is better.
_Avoid_: Similarity, error, score

**Paired distance**:
The simpler way to measure the Shape distance, suggested by our teacher. Both surfaces are evaluated on the same 128 × 128 grid of (u, v) values, and point (i, j) of the Learner surface is compared with point (i, j) of the Target; no search for the nearest point. It needs one Layout for both (ADR 0001). A correct shape whose points are spread differently along it can count as off. It has no Noise floor: the Target against itself is exactly 0. See docs/research/shape-distance-parameter-wise.md.
_Avoid_: Parameter distance, L2 distance

**Best fit**:
Before measurement, the Learner surface is turned and moved without scaling. A first fit comes from paired grid points using Horn's formula; nearest-triangle grading refines it with eight nearest-point ICP steps. This reduces sensitivity to how points are spread, but does not guarantee a globally optimal fit. The Hand-in animation shows it. See docs/GRADER.md.
_Avoid_: Registration, superposition, alignment (in the UI)

**Match**:
The Shape distance shown to the learner as a percentage, where 100 % means the RMS is within Tolerance. It is only a way of presenting the distance, not a second measure.
_Avoid_: Similarity, accuracy

**Parameter comparison**:
A comparison of the control points and weights of the Learner surface and the Target, used as a reference in the evaluation. It only makes sense while both still share the same Layout, including their knot vectors.
_Avoid_: Direct comparison, parameter distance

**Noise floor**:
The Shape distance between a Target and the same Target sampled on a shifted grid: the smallest distance the measure can tell apart from 0 at a given resolution.
_Avoid_: Baseline error, sampling error

**Tolerance**:
The RMS distance a Level accepts for three Stars. Written τ. Usually calibrated from the Noise floor with a minimum; the complex shapes use the fixed minimum.
_Avoid_: Threshold, epsilon

**Hand-in**:
The learner's decision that their surface is finished. It runs the Shape match check and ends the attempt with its result. Grading is live before it, but only a Hand-in counts.
_Avoid_: Submit, finish

**Shape match check**:
What a Hand-in runs: the Shape distance of the handed-in surface, computed once more, turned into Match, Stars and the verdict Passed or Not passed.
_Avoid_: Validation, evaluation

**Passed**:
The verdict of a Shape match check with at least one Star. The opposite is **Not passed**. A passing Hand-in Solves the Level and routes to the next one after a short countdown.
_Avoid_: Correct, success

**Solved**:
A Level is solved once the learner has handed in a surface that Passed. Solving a Level unlocks the next one.
_Avoid_: Done, completed

**Star**:
The reward for a Level, 0 to 3, depending on the Shape distance in relation to the Tolerance. It is shown live while editing; a Hand-in records it.
_Avoid_: Coin, point

**Best**:
The highest Stars and Match the learner has handed in for a Level, shown on the Result screen and the Board as their hi-score.
_Avoid_: Record, top score

**Explanation**:
The suggestion shown by the Explain button: the one change to a control point's position or weight that lowers the Shape distance most, with the reason it helps and the Match it should gain. It never shows the Target's exact values, is one possible change, not the only solution, and does not reduce Stars.
_Avoid_: Hint, tip, help

**Ghost**:
A faint grey, see-through copy of the Learner surface as it was before a point move or weight change, shown only where the surface changed. It stays while the change goes on and fades out shortly after; Show → Ghost switches it off.
_Avoid_: Shadow, previous surface, onion skin

**Influence view**:
The shading of the part of the surface that one selected control point changes, strongest where it pulls hardest. Outside it, moving the point changes nothing (local support).
_Avoid_: Support view, heat

**Practice question**:
A "predict, then try" question in Explore about the theory, checked against the learner's own surface. It gives no Stars and is not part of a Hand-in.
_Avoid_: Challenge, quiz

**Surface point**:
A point S(u, v) on the Learner surface that the learner places in Explore and drags to shape the surface directly. The game works out the smallest change of the control points that moves it there; where only weights may change, it changes weights instead and gets as close as weights allow. Surface points that are not being dragged stay where they are.
_Avoid_: Handle, pin, anchor

**Welded points**:
Control points that sit on each other by construction of a closed shape and must move together, or the surface tears: the seam twins (the first and last column or row) and the points of a collapsed cap row. Selecting one of them from Explore selects all of them.
_Avoid_: Duplicates, merged points

**Tutorial**:
The guided first Level, taught in large lessons and hands-on steps. A new player must finish it, meaning a Hand-in of Level 1 that Passed, before the Board unlocks. Players who already have a Best are only offered it.
_Avoid_: Onboarding, intro

## Progression

**Board**:
The path of all Levels in order, as the learner sees it between Tasks.
_Avoid_: Map, level select, world map

**Level**:
One space on the Board. It holds one Task and can be locked or unlocked.
_Avoid_: Stage, exercise

**Task**:
The content of a Level: a Target, the starting Learner surface and the instructions.
_Avoid_: Exercise, challenge, assignment

**Workshop**:
The story setting: a craftsperson's workshop where Customers order objects. It is the setting only, not a screen.
_Avoid_: World, story mode

**Customer**:
A character in the Workshop who places an Order.
_Avoid_: NPC, client

**Order**:
The story side of a Task: which Customer wants which object, and why.
_Avoid_: Quest, mission, request

**Workbench**:
The screen where the learner edits the Learner surface to solve a Task.
_Avoid_: Editor, play screen, Workshop

**Shelf**:
The collection of objects from all Solved Levels, each shown as a picture of the learner's own surface.
_Avoid_: Trophy room, inventory

## Online accounts

**Game profile**:
The player's nickname, per-Level Best and tutorial state stored by Shape Match.
Solved Levels and Board unlocking follow from Best. Deleting it removes leaderboard
participation; it is separate from the Login identity until the player deletes
their whole account.

**Login identity**:
The app-managed account identified by a normalized email address. A one-time code
sent to that address proves access. It does not expose the email on the Leaderboard.
Deleting the whole account removes the Login identity, sessions and Game profile.

**Email code**:
A single-use six-digit code sent to the Login identity's email address. It expires
after ten minutes and permits at most five guesses.

**Leaderboard**:
The signed-in-only ranking by total Best Stars. Equal totals share a competition
rank (1, 1, 3). It displays nicknames, never email addresses. Hand-in grades are
client-reported, so it is a casual ranking, not a cheat-proof competition.

# #556 Feature improvement: planar mate - offset

**What they ask.** A Planar mate's Offset shows X, Y and Z, though only the distance between the
two parallel faces can be set. They suggest no choice of direction. (Their screenshot could not be
downloaded in the session that did this.)

**What main did.** Every connector mate's Offset had the same three fields. A mate's target frame
is the second connector moved by the offset; a Planar only holds the position along that frame's
Z, so its X and Y moved the part where a pick snapped it and held nothing: a drag lost them.

1. *The problem.* Fields that look like they set something and don't, with nothing saying which
   one is the gap.
2. *Does it fit.* Yes: exact, and one concept less to learn. People from Onshape see the same
   fields minus the dead ones.
3. *The way.* Not Planar alone: every type shows the distances it holds
   (`MateOffset::held`). Planar Z; Slider and Cylindrical X and Y; Parallel none; Fastened,
   Revolute, Pin slot and Ball all three. The distances are along the second connector's axes and
   the mate holds along the offset's turned ones, so with a rotation offset the fields follow: a
   Planar turned a quarter about X is set apart by Y. Z keeps its name: it is the mate
   connector's Z (the glyph's blue axis), as in Limits; the documentation now says so.

   The other distances are not dead (the review found this): a mate's free motions are measured
   from the target frame, offset included, so a Planar's X moves the zero of its X limits, drives
   and relations. So nothing is dropped from a mate: a distance the type doesn't hold that is set
   (a saved mate, an expression, a type changed in the dialog) keeps its field, and only an unset
   one is hidden. The same zero can be had by shifting the limits.

**Left as it was.** The rotation's axis choice still lists axes a type turns freely about
(Revolute about Z; all of a Ball's).

**Tests.** `cargo test -r -p cadrs_core --test assembly_solver
an_offset_offers_the_translations_its_mate_holds` checks the table against the solver, both ways.
Scenario `course_asm_mates_tangent_width` checks the Planar dialog has `mate-offset-z` and no
`mate-offset-x`/`-y` (`ExpectValue("ui-named …")`, a new query).

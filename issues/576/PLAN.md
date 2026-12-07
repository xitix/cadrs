# #576 CAM rules: the design, and the pieces

A proposal for the owner to decide on. Nothing is built yet: the questions at the end change what
the first piece is.

## What is there today

- `cadrs_cam::post::post` writes a program for one of five controllers (`Dialect`) from
  `PostSettings`: switches (arcs, canned cycles, retracts, sequence numbers), no text of a
  person's own.
- Pull request #553 (open) adds the first own text: `PostSettings::preamble` and `postamble`,
  the Machine dialog's **Program header** and **Program footer**. Plain lines, written as typed,
  after which the post writes every word again (it can't know what the lines left the machine
  in).
- The post already clamps feeds to the machine's fastest (`feed.min(machine.max_feed)`).
- The simulation, the collision check and the time estimate are worked out from the toolpaths,
  not from the posted text. `post::reader` reads a program back (straight moves only), and is
  used by tests alone.

## The issue's five examples, against that

| Example | What it is for | Where it belongs |
| --- | --- | --- |
| 5. `(M30 \|\| M2) BEFORE "%PARK"` | park at the end | #553's Program footer |
| 4. `M6` → `T{@T} M6` and `M8` or `M7` by tool number | own tool change | lines at the *tool change* event, with `{tool}` |
| 1. hop to `$Z + 10` before a low rapid in XY | a safe travel height | the toolpath's clearance height: cadrs never writes a rapid in XY below it, and if it does that is a bug |
| 2. clamp `F` over 3000 | a feed limit | the machine's **Max feed**, done already |
| 3. Z lower by 0.2 on every cut | a Z offset | the setup's datum or the tool's length: moved there, the simulation and the collision check see it; moved in the text, they don't |

Three of the five are settings that exist, one is #553, one needs own lines at an event with a
value in them. None of these five needs a rule that matches text. Rules that do are still wanted
for what nobody listed (a machine with an odd word, a controller that needs a pause after every
`M3`), so they are the second layer, not the first.

## The design: two layers

### Layer 1: own lines at the program's events

The post knows when things happen without reading its own output: the program starts and ends,
an operation starts and ends, the tool changes, the spindle or the beam goes on and off, a beam
pierces. Each is an **event**, and a machine has a list of lines for each, in place of or around
what the controller would write:

| Event | Around or instead | Values |
| --- | --- | --- |
| Program start, Program end | instead (as #553) | `program`, `unit` |
| Before / after an operation | around | `operation`, `tool`, `tool_diameter`, `datum`, `coolant` |
| Tool change | instead | `tool`, `previous_tool`, `tool_diameter`, `tool_length`, `first` |
| Before / after the spindle or beam goes on | around | `speed`, `power`, `x`, `y`, `z` |
| Before a pierce (beam machines) | around | `x`, `y`, `pierce_height`, `pierce_delay` |

A line is text with `{…}` in it: `G0 Z{z + 10}`, `T{tool} M6`, `{tool > 10 ? "M8" : "M7"}`. The
expressions are the issue's grammar as it stands (arithmetic, comparisons, `&&`, `||`, `!`,
`?:`, strings), with named values in place of `@X` and `$Z`. Numbers are written with the post's
own decimals and unit.

Why first:
- It is what #553 began, in the same place in the Machine dialog, with the same list of lines;
  the header and footer become two events among the others.
- An event is not G-code. cadrs is heading towards driving machines live, over protocols that
  are not text files; "before a pierce, do this" still means something there, and "a line that
  matches `G0` without a `Z` word" does not.
- The post knows what it wrote before and after, so it re-states its modes after own lines as
  #553 does, and nothing has to guess the machine's state from text.
- #553's survey of other plasma CAM (`issues/539/plasma-cam-survey.md`) found the same gap:
  lines before each pierce (a touch-off probe) for controllers that don't own Z.

### Layer 2: line rules (the issue's proposal)

For what no event covers. A machine has a list of rules, run over the finished program:

```
(G0 && (@X || @Y) && !@Z && $Z < 5.0)   BEFORE  "G0 Z{$Z + 10}"
($motion == 1 && @F > 3000)             REPLACE "G1 {?@X} {?@Y} {?@Z} F3000"
```

The issue's syntax is kept, with these choices:

- **Blocks, not text.** A rule sees a parsed block (its words, the comment apart), so `G1` does
  not match `G10` or a `G1` inside a comment, and `@X` is a number. A line the parser doesn't
  know (a control's `$` or `#` line, an own line from layer 1) passes through unmatched.
- **State** (`$X $Y $Z $F $S $T $motion $plane $absolute $unit`) is tracked by reading the
  program from the top, as `post::reader` does; that reader grows into the one parser (arcs and
  canned cycles too) rather than a second one being written.
- **One pass by default.** Text a rule adds is not matched again unless the rule says `#(n)`,
  and `n` is capped (8), so a rule can't run away. Rules apply in list order; the first
  `REPLACE` that matches a block ends that block's turn.
- **A fourth action, `REMOVE`**, in place of `REPLACE ""`.
- **Macros** (`macro %PARK "…"`) as proposed: text substitution with parameters, expanded before
  the rules are parsed, no recursion.
- **Sequence numbers** are written after the rules run, so added and removed lines are numbered
  like the rest.
- **Errors are found when the rule is typed**, under its field (position and what was
  expected), and a machine with a rule that doesn't parse doesn't post: a program silently
  missing a safety rule is worse than no program.
- **Machine first.** Rules live with the machine (`PostSettings`), so they are saved with it
  and travel with "my machines". Per setup and per operation is left until someone needs it;
  `$operation` and `$tool` in a match already say "only in this operation".

**What the program on screen means.** A rule can move the tool (examples 1 and 3 do). The
simulation, the collision check and the time are from the toolpaths, so after such a rule they
describe a program that is no longer the one sent. Rather than let that pass unseen:

- the Post dialog's preview shows the program after the rules, with the count of lines each
  rule changed beside it (a rule that matched nothing is the usual mistake);
- the result is read back and compared with the toolpath: if a rule changed where the tool goes
  (an end point, or a rapid turned into a feed or the other way), the Post dialog says so, and
  how far, as a warning that doesn't block. Feeds, dwells and M words changing is what rules are
  for and warns of nothing.

### What is not proposed

- Rules on main before events: the first piece would be a parser, an evaluator, a state tracker
  and an editor, for cases that mostly have better answers.
- A checkbox to enable rules: a list with nothing in it is off. One rule can be switched off
  without deleting it.
- A full custom post (a script per machine). Events and rules are the answer to not needing
  one; if they turn out not to be enough, that is a later, separate decision.

## The pieces

Each is useful by itself. None is started.

- [ ] 1. **Values in own lines.** `{…}` expressions in #553's header and footer (`program`,
      `unit`), the expression parser and evaluator in `cadrs_cam::post` with errors shown under
      the line. Needs #553 merged. The smallest piece that someone can use, and the evaluator
      is what every later piece stands on.
- [ ] 2. **Tool change and operation events.** Own lines for the tool change, before and after
      an operation; the Machine dialog's lists; documentation.
- [ ] 3. **Spindle, beam and pierce events.** Before and after on/off, before a pierce.
- [ ] 4. **Line rules.** The block parser (from `post::reader`), state, `BEFORE`, `AFTER`,
      `REPLACE`, `REMOVE`, `#(n)`; the rules list in the Machine dialog; the counts in the Post
      dialog.
- [ ] 5. **Macros.**
- [ ] 6. **The moved-tool warning** (reading the result back against the toolpath). With 4 if
      the owner wants rules never to ship without it.

## Questions

For the owner:
1. Events before rules, as above, or the issue's rules first?
2. May a rule move the tool at all, given that the simulation won't show it, with the warning
   of piece 6 as the guard? Or are rules kept to what doesn't move it (feeds, M words, added
   lines), and anything positional refused?
3. Rules on the machine only to begin with?

For the reporter:
1. Which machine and controller, and which lines do you add or change by hand today? The real
   cases decide which events come first and whether rules are needed early.
2. Example 1 (the hop): have you seen cadrs write a rapid in XY below the clearance height? That
   would be a bug to fix where it happens.
3. Example 3 (Z lower by 0.2): is this to cut through into a spoilboard, or to correct a tool
   length? Either has a place in the setup or the tool where the simulation would follow it.

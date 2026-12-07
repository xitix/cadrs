# #576 Feature proposal: CAM rules

**What they ask.** A way to add, remove and replace G-code after posting without a custom
post-processor: a list of rules on the machine (perhaps the setup and the operation too), each
`match ACTION "text"` with `BEFORE`, `AFTER` or `REPLACE`, macros, expressions over the block's
words (`@X`) and the machine's state (`$Z`), and a recursion count. An EBNF and five examples are
given; the issue ends "Thoughts?".

**What main does.** The post writes five controllers from fixed switches; nothing of a person's
own goes into a program. Pull request #553 (open) adds a machine's own Program header and footer
lines. No other issue or pull request is about custom posts or rules.

1. *The problem.* A machine needs lines its controller's dialect doesn't write (a park, a probe,
   coolant by tool, a pause), and today that means editing the file by hand after every post.
2. *Does it fit.* Yes: it is for people running their own machines. But the proposed way works on
   the posted text, which ties it to G-code (cadrs is to drive machines over other protocols too)
   and lets the program differ from what the simulation and the collision check showed.
3. *The way.* Two layers (`PLAN.md`): own lines at the program's events with `{expressions}`,
   continuing #553, which answers the issue's examples that settings don't already answer; then
   the issue's line rules for the rest, on parsed blocks, with a warning when a rule moves the
   tool. This differs from what was asked in order, not in reach: the rules are kept, second.

**This run.** The design and its pieces, for the owner's decision; the questions put to the
reporter on the issue. No code: the first piece stands on #553, which is not merged, and whether
events or rules come first is the owner's to say.

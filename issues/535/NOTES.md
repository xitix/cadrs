# 535: right-click to leave the current sketch tool

Asked: leave a sketch tool with the mouse alone, where today only Esc does.

Before: with a tool, a right-click on empty sketch opened the sketch's menu, and did nothing
while a shape was being drawn.

Now: with a tool, a right-click is Esc. `sketch_pointer` asks for it and
`sketch_tools::right_click_escape` presses the key before the frame's systems read it, so every
tool steps back as it does for the key (a line chain ends, Offset and Dimension drop their picks,
then the tool is left). With no tool a right-click opens the menus as before, and so do a
dimension under the Dimension tool and the entities under the Pattern tools. A right-drag still
turns the view.

Lost: the sketch's menu on the first right-click while a tool is active; it is one click further.

Test: `scenarios/sketch_right_click_escape.ron` (`scenario_sketch_right_click_escape`).

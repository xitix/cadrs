// A phone's on-screen keyboard for the app's text fields (issue #545).
//
// A browser shows its keyboard for an element it knows text goes into, and the app draws its
// fields on a canvas. So the page keeps an input nobody sees: a finger lifted on one of the
// app's fields (the app says where they are, `cadrs_app::soft_keyboard`) puts the focus in it,
// which brings the keyboard up, and what is typed there is given to the canvas as key presses,
// which the app reads as a keyboard's.
//
// A number's field gets the keypad of digits. Tapped again while it has the focus it gets the
// letters, for a variable's name or a unit, and tapped once more the digits again.
//
// The focus is taken in the touch's own handler: iOS shows no keyboard for a focus taken later.
// Nothing here runs for a mouse: a page with a keyboard keeps its keys on the canvas.

// What the input holds between keys, so Backspace always has something to delete.
const REST = "................";
// A finger this near a field (CSS px) is on it.
const NEAR = 8;
// How long (ms) the app has to give a tapped field the focus before the keyboard goes again.
const PATIENCE = 800;

const CODES = { Backspace: "Backspace", Enter: "Enter", " ": "Space" };

function codeOf(key) {
  if (CODES[key]) return CODES[key];
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  return "";
}

/** What changed between two values of the input: how many characters went from the end of
 *  `before`, and what came in their place. */
export function typed(before, after) {
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  return { erased: [...before.slice(same)].length, text: after.slice(same) };
}

/** Starts the keyboard for `canvas`. Returns what the app calls with its fields: six numbers
 *  each (left, top, width, height in CSS px, 1 for a number's field, 1 for the one with the
 *  focus). */
export function touchKeyboard(canvas) {
  const keys = document.createElement("input");
  keys.type = "text";
  keys.autocomplete = "off";
  keys.autocapitalize = "off";
  keys.spellcheck = false;
  keys.setAttribute("autocorrect", "off");
  keys.setAttribute("aria-hidden", "true");
  keys.tabIndex = -1;
  // (16 px: iOS zooms the page in on a focused input with smaller text.)
  keys.style.cssText =
    "position:fixed;left:0;top:0;width:1px;height:1px;padding:0;border:0;outline:0;" +
    "opacity:0;font-size:16px;pointer-events:none;caret-color:transparent;";
  document.body.append(keys);

  let fields = [];
  let held = REST;
  let byTouch = false;
  let asked = 0;
  // A number's field is shown the letters (it was tapped again).
  let letters = false;

  const press = (key, more = {}) => {
    const init = { key, code: codeOf(key), bubbles: true, cancelable: true, ...more };
    canvas.dispatchEvent(new KeyboardEvent("keydown", init));
    canvas.dispatchEvent(new KeyboardEvent("keyup", init));
  };
  const rest = () => {
    held = REST;
    keys.value = REST;
    keys.setSelectionRange(REST.length, REST.length);
  };
  const focused = () => fields.find((f) => f.focused);
  const showing = () => document.activeElement === keys;
  const show = (field) => {
    // Where the field is, so the browser scrolls it clear of the keyboard.
    keys.style.left = `${field.x}px`;
    keys.style.top = `${field.y}px`;
    const mode = field.number && !letters ? "decimal" : "text";
    // (A keyboard that is up keeps its keys until the focus is taken again.)
    if (showing() && keys.inputMode !== mode) keys.blur();
    keys.inputMode = mode;
    if (!showing()) {
      rest();
      keys.focus();
    }
  };
  const hide = () => {
    if (!showing()) return;
    keys.blur();
    canvas.focus();
  };

  addEventListener("pointerdown", (e) => { byTouch = e.pointerType === "touch"; }, true);
  addEventListener("touchend", (e) => {
    if (e.touches.length > 0) return;
    const t = e.changedTouches[0];
    const field = t && fields.find((f) =>
      t.clientX >= f.x - NEAR && t.clientX <= f.x + f.w + NEAR &&
      t.clientY >= f.y - NEAR && t.clientY <= f.y + f.h + NEAR);
    if (!field) return;
    letters = showing() && field.focused && field.number && !letters;
    show(field);
    asked = performance.now();
    // (A field that didn't take the tap: one under a dialog, one that is off.)
    setTimeout(() => { if (!focused()) hide(); }, PATIENCE);
  }, true);

  keys.addEventListener("input", (e) => {
    const { erased, text } = typed(held, keys.value);
    for (let i = 0; i < erased; i++) press("Backspace");
    for (const ch of text) press(ch);
    held = keys.value;
    // (Not in the middle of a word the keyboard is still composing.)
    if (!e.isComposing && (held.length < 4 || held.length > 64)) rest();
  });
  // The keys that type nothing: a keyboard's own (Enter, on a phone's too), and chords.
  keys.addEventListener("keydown", (e) => {
    const named = e.key.length > 1 && !["Unidentified", "Process", "Dead", "Backspace"].includes(e.key);
    const chord = (e.ctrlKey || e.metaKey) && e.key.length === 1;
    if (e.isComposing || !(named || chord)) return;
    if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
    e.preventDefault();
    press(e.key, {
      code: e.code || codeOf(e.key),
      ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
    });
  });

  return (numbers) => {
    fields = [];
    for (let i = 0; i + 5 < numbers.length; i += 6) {
      const [x, y, w, h, number, focus] = numbers.slice(i, i + 6);
      fields.push({ x, y, w, h, number: number > 0, focused: focus > 0 });
    }
    const field = focused();
    if (field && byTouch) {
      // (A field focused by something else than a tap on it, a dialog that opens with one:
      // browsers that allow it show the keyboard.)
      show(field);
    } else if (!field && performance.now() - asked > PATIENCE) {
      hide();
    }
  };
}

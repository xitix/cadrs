//! A phone's on-screen keyboard (issue #545). A browser shows its keyboard for an element it
//! knows text goes into, and the app's fields are drawn on a canvas: the page keeps an input
//! of its own for them (`tools/web/keyboard.js`), which it gives the focus when a finger
//! lifts on one of the app's fields, and whose typing it hands on as key presses. Here the
//! app tells the page where its text fields are, which hold numbers (a keypad of digits is
//! shown for those) and which has the focus.
//!
//! Outside a browser there is nothing to tell: the window system shows its own keyboard.

use bevy::input_focus::InputFocus;
use bevy::prelude::*;
use bevy::ui::UiGlobalTransform;
use bevy::window::PrimaryWindow;

pub struct SoftKeyboardPlugin;

impl Plugin for SoftKeyboardPlugin {
    fn build(&self, app: &mut App) {
        app.add_systems(PostUpdate, tell_the_page.after(bevy::ui::UiSystems::Layout));
    }
}

/// A text field as the page is told of it: its box in the page's own pixels (CSS px: physical
/// pixels over the display's scale, whatever the interface is scaled by), whether it holds a
/// number, whether it has the focus.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Field {
    pub min: Vec2,
    pub size: Vec2,
    pub number: bool,
    pub focused: bool,
}

impl Field {
    /// A node's field: `centre` and `size` in physical pixels, on a display of scale `scale`.
    pub fn of(centre: Vec2, size: Vec2, scale: f32, number: bool, focused: bool) -> Self {
        let scale = scale.max(0.1);
        Self {
            min: (centre - size / 2.0) / scale,
            size: size / scale,
            number,
            focused,
        }
    }

    fn numbers(&self) -> [f32; 6] {
        let flag = |on: bool| if on { 1.0 } else { 0.0 };
        [
            self.min.x,
            self.min.y,
            self.size.x,
            self.size.y,
            flag(self.number),
            flag(self.focused),
        ]
    }
}

/// The fields as the page takes them: six numbers each.
pub fn numbers(fields: &[Field]) -> Vec<f32> {
    fields.iter().flat_map(Field::numbers).collect()
}

#[allow(clippy::type_complexity)]
fn tell_the_page(
    focus: Option<Res<InputFocus>>,
    windows: Query<&Window, With<PrimaryWindow>>,
    q: Query<
        (
            Entity,
            &ComputedNode,
            &UiGlobalTransform,
            &InheritedVisibility,
            Has<cadrs_ui::NumberFieldEdit>,
            Has<cadrs_ui::QuickDimField>,
        ),
        With<cadrs_ui::TextInputField>,
    >,
    mut told: Local<Vec<f32>>,
) {
    let Ok(window) = windows.single() else {
        return;
    };
    let scale = window.resolution.base_scale_factor();
    let focused = focus.and_then(|f| f.get());
    let fields: Vec<Field> = q
        .iter()
        .filter(|(_, node, _, shown, ..)| shown.get() && node.size().min_element() > 0.0)
        .map(|(e, node, at, _, number, quick)| {
            Field::of(
                at.translation,
                node.size(),
                scale,
                number || quick,
                focused == Some(e),
            )
        })
        .collect();
    let now = numbers(&fields);
    if *told == now {
        return;
    }
    tell(&now);
    *told = now;
}

/// Calls the page's `cadrsTextFields` (`tools/web/index.html`) with the fields' numbers.
#[cfg(target_arch = "wasm32")]
fn tell(numbers: &[f32]) {
    use js_sys::wasm_bindgen::JsCast;
    let global = js_sys::global();
    let Some(told) = js_sys::Reflect::get(&global, &"cadrsTextFields".into())
        .ok()
        .and_then(|f| f.dyn_into::<js_sys::Function>().ok())
    else {
        return;
    };
    if told
        .call1(&global, &js_sys::Float32Array::from(numbers))
        .is_err()
    {
        warn!("the page did not take the text fields");
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn tell(_numbers: &[f32]) {}

#[cfg(test)]
mod tests {
    use super::*;

    /// A field's box is told in the page's pixels, from its top left corner, with its flags.
    #[test]
    fn a_field_is_told_in_the_pages_pixels() {
        let field = Field::of(
            Vec2::new(300.0, 120.0),
            Vec2::new(200.0, 40.0),
            2.0,
            true,
            false,
        );
        assert_eq!(numbers(&[field]), [100.0, 50.0, 100.0, 20.0, 1.0, 0.0]);
        let other = Field::of(
            Vec2::new(50.0, 50.0),
            Vec2::new(100.0, 20.0),
            1.0,
            false,
            true,
        );
        assert_eq!(
            numbers(&[field, other])[6..],
            [0.0, 40.0, 100.0, 20.0, 0.0, 1.0]
        );
    }
}

//! The mouse cursor, chosen per context like a web app's CSS `cursor` (gpui's `CursorStyle`):
//!
//! - a hovered, enabled button (anything with Bevy's widget `Button`: buttons, tool buttons, tabs,
//!   menu items, list rows) shows the **pointer** hand;
//! - a hovered, enabled text input shows the **text** caret;
//! - otherwise the app decides through [`CursorRequest`]: `capture` wins over everything (an
//!   orbit, a pan or a drag in progress keeps its cursor even over a panel), `viewport` applies
//!   when no UI element under the pointer asks for a cursor (crosshair while drawing, move over
//!   draggable geometry).
//!
//! The result is [`CursorState`], which sets the primary window's [`CursorIcon`]. Screenshots
//! cannot show OS cursors, so the scenario harness draws a software sprite of
//! [`CursorState::kind`] at the synthetic pointer (see `cadrs_harness::cursor`).
//!
//! [`CursorBadge`] is a small icon beside the cursor: the tool a click in the view would use
//! (#547). It is a UI node (`cursor-badge`) that follows the pointer, so screenshots show it.

use bevy::picking::hover::Hovered;
use bevy::picking::pointer::{PointerId, PointerLocation};
use bevy::prelude::*;
use bevy::ui::InteractionDisabled;
use bevy::ui_widgets::Button as WidgetButton;
use bevy::window::{CursorIcon, PrimaryWindow, SystemCursorIcon};

use crate::icon::Icon;
use crate::input::TextInputFrame;
use crate::theme::Theme;

pub struct CursorPlugin;

impl Plugin for CursorPlugin {
    fn build(&self, app: &mut App) {
        app.init_resource::<CursorRequest>()
            .init_resource::<CursorState>()
            .init_resource::<CursorBadge>()
            .add_systems(
                PostUpdate,
                (resolve_cursor, apply_window_cursor, place_badge)
                    .chain()
                    .before(bevy::ui::UiSystems::Prepare),
            );
    }
}

/// The cursors cadrs uses.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub enum CursorKind {
    /// The arrow.
    #[default]
    Default,
    /// The pointing hand (clickable UI).
    Pointer,
    /// The text caret (I-beam).
    Text,
    /// Drawing in a sketch.
    Crosshair,
    /// Hovering something that can be dragged (a sketch point, curve, dimension label or
    /// glyph), and panning.
    Move,
    /// Orbiting the view, or dragging sketch geometry.
    Grabbing,
    /// Something that cannot be used here.
    NotAllowed,
    /// A divider between stacked panes, hovered or dragged ([`crate::splitter`]).
    RowResize,
    /// A divider between side-by-side panes (a dock panel's edge, [`crate::dock`]), hovered or
    /// dragged.
    ColResize,
}

impl CursorKind {
    /// The OS cursor for this kind.
    pub fn system(self) -> SystemCursorIcon {
        match self {
            CursorKind::Default => SystemCursorIcon::Default,
            CursorKind::Pointer => SystemCursorIcon::Pointer,
            CursorKind::Text => SystemCursorIcon::Text,
            CursorKind::Crosshair => SystemCursorIcon::Crosshair,
            CursorKind::Move => SystemCursorIcon::Move,
            CursorKind::Grabbing => SystemCursorIcon::Grabbing,
            CursorKind::NotAllowed => SystemCursorIcon::NotAllowed,
            CursorKind::RowResize => SystemCursorIcon::RowResize,
            CursorKind::ColResize => SystemCursorIcon::ColResize,
        }
    }
}

/// What the app asks for this frame. The app overwrites it every frame it runs its cursor
/// system; leaving a field `None` means "no opinion".
#[derive(Resource, Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CursorRequest {
    /// An interaction in progress (orbit, pan, drag): wins over UI hover.
    pub capture: Option<CursorKind>,
    /// The cursor over the viewport when no UI element under the pointer has one.
    pub viewport: Option<CursorKind>,
}

/// The cursor shown now.
#[derive(Resource, Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CursorState {
    pub kind: CursorKind,
    /// Nothing but the viewport has a say in it: no drag, no hovered UI element.
    pub viewport: bool,
}

/// The icon the app asks for beside the cursor (a `cadrs_icons` name), overwritten like
/// [`CursorRequest`]. It shows only while the cursor is the viewport's: not over a button, a
/// text field or a divider.
#[derive(Resource, Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CursorBadge(pub Option<&'static str>);

/// The badge's node; its child is the icon.
#[derive(Component)]
struct BadgeNode;

/// The badge's icon (logical px).
const BADGE_ICON: f32 = 14.0;
/// From the cursor's hotspot to the badge's corner: clear of the arrow and of the crosshair.
const BADGE_OFFSET: Vec2 = Vec2::new(14.0, 16.0);

/// The cursor a hovered UI element asks for, if any.
fn ui_cursor(
    q_buttons: &Query<(&Hovered, Has<InteractionDisabled>), With<WidgetButton>>,
    q_inputs: &Query<(&Hovered, &Children), With<TextInputFrame>>,
    q_disabled: &Query<(), With<InteractionDisabled>>,
    q_fields: &Query<(&Hovered, Has<InteractionDisabled>), With<crate::input::KeyboardField>>,
) -> Option<CursorKind> {
    for (h, children) in q_inputs {
        if h.get() && !children.iter().any(|c| q_disabled.contains(c)) {
            return Some(CursorKind::Text);
        }
    }
    if q_fields.iter().any(|(h, disabled)| h.get() && !disabled) {
        return Some(CursorKind::Text);
    }
    q_buttons
        .iter()
        .any(|(h, disabled)| h.get() && !disabled)
        .then_some(CursorKind::Pointer)
}

#[allow(clippy::too_many_arguments)]
fn resolve_cursor(
    request: Res<CursorRequest>,
    q_hover_cursor: Query<(
        &Hovered,
        &crate::splitter::HoverCursor,
        Option<&crate::splitter::Splitter>,
        Option<&crate::dock::DockGrip>,
    )>,
    q_buttons: Query<(&Hovered, Has<InteractionDisabled>), With<WidgetButton>>,
    q_inputs: Query<(&Hovered, &Children), With<TextInputFrame>>,
    q_disabled: Query<(), With<InteractionDisabled>>,
    q_fields: Query<(&Hovered, Has<InteractionDisabled>), With<crate::input::KeyboardField>>,
    mut state: ResMut<CursorState>,
) {
    // An element with its own cursor (a divider): while dragged (over anything), else while
    // hovered and nothing captures the pointer.
    let dragged = q_hover_cursor
        .iter()
        .find(|(_, _, s, g)| s.is_some_and(|s| s.dragging()) || g.is_some_and(|g| g.dragging()))
        .map(|(_, c, ..)| c.0);
    let hovered = q_hover_cursor
        .iter()
        .find(|(h, ..)| h.get())
        .map(|(_, c, ..)| c.0);
    let kind = dragged
        .or(request.capture)
        .or(hovered)
        .or_else(|| ui_cursor(&q_buttons, &q_inputs, &q_disabled, &q_fields))
        .or(request.viewport);
    let state_now = CursorState {
        kind: kind.unwrap_or_default(),
        viewport: kind == request.viewport,
    };
    if *state != state_now {
        *state = state_now;
    }
}

/// Shows [`CursorBadge`]'s icon beside the mouse pointer, or hides it.
#[allow(clippy::type_complexity, clippy::too_many_arguments)]
fn place_badge(
    badge: Res<CursorBadge>,
    state: Res<CursorState>,
    theme: Res<Theme>,
    ui_scale: Res<UiScale>,
    pointers: Query<(&PointerId, &PointerLocation)>,
    mut q_badge: Query<(&mut Node, &Children), With<BadgeNode>>,
    mut q_icon: Query<(&mut Icon, &mut ImageNode)>,
    mut commands: Commands,
) {
    let at = pointers
        .iter()
        .find(|(id, _)| id.is_mouse())
        .and_then(|(_, at)| at.location.as_ref())
        .map(|l| l.position / ui_scale.0);
    let shown = badge.0.filter(|_| state.viewport).zip(at);
    let Ok((mut node, children)) = q_badge.single_mut() else {
        if let Some((name, at)) = shown {
            commands.spawn(badge_node(name, at, &theme));
        }
        return;
    };
    let Some((name, at)) = shown else {
        if node.display != Display::None {
            node.display = Display::None;
        }
        return;
    };
    let (left, top) = badge_corner(at);
    if node.display != Display::Flex || node.left != left || node.top != top {
        node.display = Display::Flex;
        node.left = left;
        node.top = top;
    }
    if let Some(&child) = children.first()
        && let Ok((mut icon, mut image)) = q_icon.get_mut(child)
    {
        if icon.name != name {
            icon.name = name.into();
        }
        if image.color != theme.foreground {
            image.color = theme.foreground;
        }
    }
}

/// The icon the badge shows now, if it shows (scenarios' `ExpectValue("cursor-badge line", …)`).
pub fn badge_shown(world: &mut World) -> Option<String> {
    let mut q = world.query_filtered::<(&Node, &Children), With<BadgeNode>>();
    let (node, children) = q.single(world).ok()?;
    if node.display == Display::None {
        return None;
    }
    Some(world.get::<Icon>(*children.first()?)?.name.to_string())
}

fn badge_corner(at: Vec2) -> (Val, Val) {
    let p = at + BADGE_OFFSET;
    (Val::Px(p.x.round()), Val::Px(p.y.round()))
}

fn badge_node(name: &'static str, at: Vec2, t: &Theme) -> impl Bundle {
    let (left, top) = badge_corner(at);
    (
        Name::new("cursor-badge"),
        BadgeNode,
        Node {
            position_type: PositionType::Absolute,
            left,
            top,
            ..default()
        },
        GlobalZIndex(crate::z::TOOLTIP + 1),
        Pickable::IGNORE,
        children![(
            crate::icon::icon(name, BADGE_ICON, t.foreground),
            Pickable::IGNORE
        )],
    )
}

fn apply_window_cursor(
    state: Res<CursorState>,
    q: Query<(Entity, Option<&CursorIcon>), With<PrimaryWindow>>,
    mut commands: Commands,
) {
    let want = CursorIcon::System(state.kind.system());
    for (e, icon) in &q {
        if icon != Some(&want) {
            commands.entity(e).insert(want.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bevy::camera::NormalizedRenderTarget;
    use bevy::ecs::system::RunSystemOnce;
    use bevy::picking::pointer::Location;
    use bevy::window::WindowRef;

    /// The badge is beside the pointer while the cursor is the viewport's, with the icon asked
    /// for, and hidden over a button or with nothing asked.
    #[test]
    fn badge_follows_the_pointer() {
        let mut app = App::new();
        let world = app.world_mut();
        world.init_resource::<Theme>();
        world.init_resource::<UiScale>();
        world.init_resource::<bevy::picking::pointer::PointerMap>();
        world.insert_resource(CursorBadge(Some("line")));
        world.insert_resource(CursorState {
            kind: CursorKind::Crosshair,
            viewport: true,
        });
        let window = world.spawn_empty().id();
        let target =
            NormalizedRenderTarget::Window(WindowRef::Entity(window).normalize(None).unwrap());
        let pointer = world.spawn(PointerId::Mouse).id();
        let move_to = |world: &mut World, target: &NormalizedRenderTarget, at: Vec2| {
            world.get_mut::<PointerLocation>(pointer).unwrap().location = Some(Location {
                target: target.clone(),
                position: at,
            });
            world.run_system_once(place_badge).unwrap();
        };
        let badge = |world: &mut World| {
            let mut q = world.query_filtered::<(&Node, &Children), With<BadgeNode>>();
            let (node, children) = q.single(world).unwrap();
            let icon = world.get::<Icon>(children[0]).unwrap().name.to_string();
            (node.display, node.left, node.top, icon)
        };

        move_to(world, &target, Vec2::new(100.0, 50.0));
        let (display, left, top, icon) = badge(world);
        assert_eq!(display, Display::Flex);
        assert_eq!(
            (left, top),
            (
                Val::Px(100.0 + BADGE_OFFSET.x),
                Val::Px(50.0 + BADGE_OFFSET.y)
            )
        );
        assert_eq!(icon, "line");

        world.insert_resource(CursorBadge(Some("trim")));
        move_to(world, &target, Vec2::new(300.0, 200.0));
        let (display, left, _, icon) = badge(world);
        assert_eq!(display, Display::Flex);
        assert_eq!(left, Val::Px(300.0 + BADGE_OFFSET.x));
        assert_eq!(icon, "trim");

        world.resource_mut::<CursorState>().viewport = false;
        move_to(world, &target, Vec2::new(300.0, 200.0));
        assert_eq!(badge(world).0, Display::None, "over a button");

        world.resource_mut::<CursorState>().viewport = true;
        world.insert_resource(CursorBadge(None));
        move_to(world, &target, Vec2::new(300.0, 200.0));
        assert_eq!(badge(world).0, Display::None, "no tool");
    }
}

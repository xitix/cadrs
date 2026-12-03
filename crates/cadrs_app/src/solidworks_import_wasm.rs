//! Browser build: native CAD importers (SolidWorks/CATIA/Fusion/FreeCAD) are not built.
//! The modules that mention them call these stubs; nothing can be imported that way in a page.

use bevy::prelude::*;
use std::path::Path;

pub struct SolidWorksImportPlugin;

impl Plugin for SolidWorksImportPlugin {
    fn build(&self, _app: &mut App) {}
}

pub fn is_part(_path: &Path) -> bool { false }

pub fn is_cadir_part(_path: &Path) -> bool { false }

pub fn is_assembly(_path: &Path) -> bool { false }

pub fn import_document(_world: &mut World, _path: &Path) {}

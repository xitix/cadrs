//! Geometry-only exchange with SolidCraft's plain JSON design format.
//!
//! SolidCraft JSON can describe a full parametric timeline. CADRS does not translate those
//! feature semantics; this adapter handles a design whose sole active feature is SolidCraft's
//! embedded STEP import, and writes CADRS geometry as the same kind of SolidCraft base feature.

use serde_json::{Value, json};

/// The current SolidCraft document JSON format written by this adapter.
pub const FORMAT: &str = "solidcraft/21";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StepImport {
    pub document_name: String,
    pub file_name: String,
    pub step: String,
}

/// Reads the embedded STEP from a SolidCraft JSON design with one active Import feature.
pub fn read_step_import(text: &str) -> Result<StepImport, String> {
    let document: Value =
        serde_json::from_str(text).map_err(|error| format!("invalid SolidCraft JSON: {error}"))?;
    if document.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err(format!("expected SolidCraft JSON format {FORMAT}"));
    }

    let document_name = document
        .get("name")
        .and_then(Value::as_str)
        .filter(|name| !name.trim().is_empty())
        .ok_or("SolidCraft JSON has no document name")?
        .to_owned();

    let features = document
        .get("features")
        .and_then(Value::as_array)
        .ok_or("SolidCraft JSON has no feature timeline")?;
    if features.len() != 1 {
        return Err(
            "only a SolidCraft design with one embedded STEP Import feature is supported".into(),
        );
    }

    let feature = &features[0];
    if feature.get("suppressed").and_then(Value::as_bool) == Some(true)
        || document
            .get("marker")
            .and_then(Value::as_u64)
            .is_some_and(|marker| marker == 0)
    {
        return Err("the SolidCraft STEP Import feature is suppressed or rolled back".into());
    }

    let kind = feature
        .get("kind")
        .ok_or("SolidCraft JSON feature has no kind")?;
    if kind.get("type").and_then(Value::as_str) != Some("import") {
        return Err(
            "only a SolidCraft design with one embedded STEP Import feature is supported".into(),
        );
    }

    let file_name = kind
        .get("file")
        .and_then(Value::as_str)
        .filter(|name| !name.is_empty())
        .ok_or("SolidCraft STEP Import feature has no source file name")?
        .to_owned();
    let step = kind
        .get("step")
        .and_then(Value::as_str)
        .filter(|step| !step.trim().is_empty())
        .ok_or("SolidCraft STEP Import feature has no embedded STEP data")?
        .to_owned();

    Ok(StepImport {
        document_name,
        file_name,
        step,
    })
}

/// Writes STEP geometry as a valid SolidCraft JSON design with an embedded base Import feature.
pub fn write_step_import(document_name: &str, step: &str) -> Result<String, String> {
    if document_name.trim().is_empty() {
        return Err("SolidCraft document name cannot be empty".into());
    }
    if step.trim().is_empty() {
        return Err("STEP data cannot be empty".into());
    }

    let source_name = format!("{}.step", crate::export::sanitize(document_name));
    let document = json!({
        "format": FORMAT,
        "name": document_name,
        "units": "mm",
        "params": [],
        "features": [{
            "id": 1,
            "name": document_name,
            "kind": {
                "type": "import",
                "file": source_name,
                "step": step
            }
        }],
        "next_id": 2
    });
    serde_json::to_string_pretty(&document)
        .map_err(|error| format!("cannot serialize SolidCraft JSON: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const STEP: &str = "ISO-10303-21;\nEND-ISO-10303-21;";

    #[test]
    fn writes_and_reads_an_embedded_step_design() {
        let json = write_step_import("Bracket", STEP).unwrap();
        let value: Value = serde_json::from_str(&json).unwrap();
        assert_eq!(value["format"], FORMAT);
        assert_eq!(value["name"], "Bracket");
        assert_eq!(value["features"][0]["kind"]["type"], "import");
        assert_eq!(value["features"][0]["kind"]["file"], "Bracket.step");

        assert_eq!(
            read_step_import(&json).unwrap(),
            StepImport {
                document_name: "Bracket".into(),
                file_name: "Bracket.step".into(),
                step: STEP.into(),
            }
        );
    }

    #[test]
    fn refuses_recipe_and_parametric_designs() {
        let recipe = r#"{"features":[]}"#;
        assert!(read_step_import(recipe).unwrap_err().contains(FORMAT));

        let parametric = json!({
            "format": FORMAT,
            "name": "Bracket",
            "features": [{
                "id": 1,
                "name": "Base",
                "kind": {"type": "box"}
            }]
        })
        .to_string();
        assert!(
            read_step_import(&parametric)
                .unwrap_err()
                .contains("one embedded STEP Import feature")
        );
    }
}

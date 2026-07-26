use super::*;

#[test]
fn workspace_root_files_do_not_fall_back_to_disk_when_missing_from_memory_workspace() {
    let temp_dir = TempTestDir::new("tylina-memory-workspace");
    let main_file = temp_dir.path().join("main.typ");
    let disk_dep = temp_dir.path().join("dep.typ");
    fs::write(&disk_dep, "#let value = [disk fallback]\n")
        .expect("disk fixture should be writable");

    let workspace = MemoryWorkspace::new(temp_dir.path(), &main_file)
        .with_file(&main_file, "#import \"dep.typ\": value\n#value\n");
    let err = match TinymistSourceMapper::compile(workspace) {
        Ok(_) => panic!("missing memory file inside workspace root must not fall back to disk"),
        Err(err) => err,
    };

    assert!(
        err.to_string().contains("dep.typ"),
        "error should mention the missing imported file: {err}",
    );
}

#[test]
fn external_workspace_reads_unloaded_dependencies_from_its_original_directory() {
    let temp_dir = TempTestDir::new("tylina-external-workspace");
    let main_file = temp_dir.path().join("main.typ");
    let disk_dep = temp_dir.path().join("dep.typ");
    fs::write(&disk_dep, "#let value = [disk dependency]\n")
        .expect("disk fixture should be writable");

    let workspace = MemoryWorkspace::new(temp_dir.path(), &main_file)
        .with_workspace_disk_access()
        .with_file(&main_file, "#import \"dep.typ\": value\n#value\n");
    let snapshot = TinymistSourceMapper::compile(workspace)
        .expect("external workspace should read an unloaded disk dependency");

    assert_eq!(
        snapshot
            .render_svg_pages()
            .expect("compiled dependency should render")
            .len(),
        1,
    );
}

#[test]
fn session_reuses_tinymist_universe_across_source_updates() {
    let source = "#set page(margin: 20pt)\nBefore text.\n";
    let updated_source = "#set page(margin: 20pt)\nAfter text.\n";
    let after_offset = updated_source
        .find("After")
        .expect("fixture has updated text");
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let mut session = TinymistSourceSession::new(workspace).expect("session should start");

    let first_snapshot = session.compile().expect("initial source should compile");
    assert!(
        !first_snapshot
            .rendered_positions_for_source_offset(MAIN_FILE, source.find("Before").unwrap())
            .expect("initial mapping should run")
            .is_empty()
    );

    session
        .update_file(MAIN_FILE, updated_source)
        .expect("session should accept a memory file update");
    let updated_snapshot = session.compile().expect("updated source should compile");
    let positions = updated_snapshot
        .rendered_positions_for_source_offset(MAIN_FILE, after_offset)
        .expect("updated mapping should run");

    assert!(
        !positions.is_empty(),
        "updated source should map through the same Tinymist session",
    );
}

#[test]
fn compiled_responses_preserve_the_workspace_protocol_path() {
    const ROOT_PATH: &str = "/drafts/windows-path-regression";
    const MAIN_PATH: &str = "/drafts/windows-path-regression/main.typ";
    let source = "= Heading\n\nBody.\n";
    let workspace = MemoryWorkspace::new(ROOT_PATH, MAIN_PATH).with_file(MAIN_PATH, source);
    let snapshot = TinymistSourceMapper::compile(workspace).expect("source should compile");

    let nodes = snapshot
        .document_nodes_for_file(MAIN_PATH, 0)
        .expect("document nodes should resolve");
    assert!(!nodes.is_empty(), "fixture should expose document nodes");
    assert!(
        nodes.iter().all(|node| node.range.file_path == MAIN_PATH),
        "document nodes must preserve the protocol path on every host",
    );

    let heading_offset = source.find("Heading").expect("fixture has heading");
    let ladder = snapshot
        .selection_ladder_for_source_range(MAIN_PATH, heading_offset, heading_offset)
        .expect("selection ladder should resolve");
    assert!(!ladder.is_empty(), "fixture should expose selection ranges");
    assert!(
        ladder.iter().all(|range| range.file_path == MAIN_PATH),
        "source mapping must preserve the same protocol path",
    );
}

struct TempTestDir {
    path: PathBuf,
}

impl TempTestDir {
    fn new(prefix: &str) -> Self {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        let path = std::env::temp_dir().join(format!("{prefix}-{}-{unique}", std::process::id()));
        fs::create_dir_all(&path).expect("temporary test directory should be creatable");
        Self { path }
    }

    fn path(&self) -> &std::path::Path {
        &self.path
    }
}

impl Drop for TempTestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[test]
fn session_compile_uses_updated_source_after_memory_file_changes() {
    let source = "#set page(margin: 20pt)\nOne page.\n";
    let updated_source = "#set page(margin: 20pt)\nFirst page.\n#pagebreak()\nSecond page.\n";
    let workspace = MemoryWorkspace::new("/workspace", MAIN_FILE).with_file(MAIN_FILE, source);
    let mut session = TinymistSourceSession::new(workspace).expect("session should start");

    let first_snapshot = session.compile().expect("initial source should compile");
    assert_eq!(
        first_snapshot
            .render_svg_pages()
            .expect("initial render should succeed")
            .len(),
        1
    );

    session
        .update_file(MAIN_FILE, updated_source)
        .expect("session should accept a memory file update");
    let updated_snapshot = session.compile().expect("updated source should compile");

    assert_eq!(
        updated_snapshot
            .render_svg_pages()
            .expect("updated render should succeed")
            .len(),
        2,
        "updated source should be compiled through the same session, not stale artifact reuse",
    );
}

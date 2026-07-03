use std::{
    error::Error,
    io::{self, Read},
};

use serde::{Deserialize, Serialize};
use tylina_tinymist::{
    MemoryWorkspace, PageHit, PagePoint, RenderedSvgPage, SourceRange, TinymistSourceMapper,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SidecarRequest {
    workspace: WorkspaceInput,
    query: QueryInput,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceInput {
    root_path: String,
    main_file_path: String,
    files: Vec<WorkspaceFileInput>,
}

#[derive(Debug, Deserialize)]
struct WorkspaceFileInput {
    path: String,
    contents: String,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind")]
enum QueryInput {
    #[serde(rename = "compileToSvgPages")]
    CompileToSvgPages,
    #[serde(rename = "sourceOffsetToRenderedPositions")]
    SourceOffsetToRenderedPositions {
        #[serde(rename = "filePath")]
        file_path: String,
        offset: usize,
    },
    #[serde(rename = "resolveSourceRangeForHit")]
    ResolveSourceRangeForHit { hit: RenderedHitInput },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenderedHitInput {
    page_index: usize,
    page_point: PagePointInput,
}

#[derive(Debug, Deserialize)]
struct PagePointInput {
    x: f64,
    y: f64,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
enum SidecarResponse {
    RenderedPages { pages: Vec<RenderedSvgPage> },
    RenderedPositions { positions: Vec<PagePoint> },
    SourceRange { range: Option<SourceRange> },
}

fn main() {
    if let Err(err) = run_main() {
        eprintln!("{err}");
        std::process::exit(1);
    }
}

fn run_main() -> Result<(), Box<dyn Error>> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let request: SidecarRequest = serde_json::from_str(&input)?;
    let response = run_request(request)?;

    serde_json::to_writer(io::stdout(), &response)?;
    Ok(())
}

fn run_request(request: SidecarRequest) -> Result<SidecarResponse, Box<dyn Error>> {
    let mut workspace = MemoryWorkspace::new(
        request.workspace.root_path,
        request.workspace.main_file_path,
    );
    for file in request.workspace.files {
        workspace = workspace.with_file(file.path, file.contents);
    }

    let snapshot = TinymistSourceMapper::compile(workspace)?;
    match request.query {
        QueryInput::CompileToSvgPages => {
            let pages = snapshot.render_svg_pages()?;
            Ok(SidecarResponse::RenderedPages { pages })
        }
        QueryInput::SourceOffsetToRenderedPositions { file_path, offset } => {
            let positions = snapshot.rendered_positions_for_source_offset(file_path, offset)?;
            Ok(SidecarResponse::RenderedPositions { positions })
        }
        QueryInput::ResolveSourceRangeForHit { hit } => {
            let range = snapshot.resolve_source_range_at_point(PageHit {
                page_index: hit.page_index,
                x: hit.page_point.x,
                y: hit.page_point.y,
            })?;
            Ok(SidecarResponse::SourceRange { range })
        }
    }
}

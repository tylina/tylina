use typst::{
    introspection::{Location, PagedPosition},
    layout::{Frame, FrameItem, Point},
    model::Destination,
    visualize::FillRule,
};

use crate::DocumentLinkTarget;

pub(crate) fn document_link_target_at_point(
    frame: &Frame,
    click: Point,
    resolve_location: impl Fn(Location) -> Option<PagedPosition> + Copy,
) -> Option<DocumentLinkTarget> {
    let destination = find_link_destination_in_frame(frame, click)?;
    match destination {
        Destination::Url(url) => Some(DocumentLinkTarget::Url {
            url: url.to_string(),
        }),
        Destination::Position(position) => Some(position_target(*position)),
        Destination::Location(location) => resolve_location(*location).map(position_target),
    }
}

fn find_link_destination_in_frame(frame: &Frame, click: Point) -> Option<&Destination> {
    for &(position, ref item) in frame.items().rev() {
        match item {
            FrameItem::Group(group) => {
                let relative_click = click - position;
                if let Some(clip) = &group.clip
                    && !clip.contains(FillRule::NonZero, relative_click)
                {
                    continue;
                }
                let Some(inverse) = group.transform.invert() else {
                    continue;
                };
                let child_click = relative_click.transform_inf(inverse);
                if let Some(destination) = find_link_destination_in_frame(&group.frame, child_click)
                {
                    return Some(destination);
                }
            }
            FrameItem::Link(destination, size) if point_is_in_rect(click - position, *size) => {
                return Some(destination);
            }
            _ => {}
        }
    }
    None
}

fn point_is_in_rect(point: Point, size: typst::layout::Size) -> bool {
    point.x >= typst::layout::Abs::zero()
        && point.x <= size.x
        && point.y >= typst::layout::Abs::zero()
        && point.y <= size.y
}

fn position_target(position: PagedPosition) -> DocumentLinkTarget {
    DocumentLinkTarget::Position {
        page_index: position.page.get() - 1,
        x: position.point.x.to_pt(),
        y: position.point.y.to_pt(),
    }
}

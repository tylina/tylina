use typst::layout::{Point, Rect, Transform};

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct RenderedBounds {
    pub(crate) min_x: f64,
    pub(crate) min_y: f64,
    pub(crate) max_x: f64,
    pub(crate) max_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum RenderedClip {
    Unbounded,
    Bounds(RenderedBounds),
    Empty,
}

impl RenderedBounds {
    pub(crate) fn from_transformed_rect(origin: Point, rect: Rect, transform: Transform) -> Self {
        let min = origin + rect.min;
        let max = origin + rect.max;
        let corners = [min, Point::new(max.x, min.y), max, Point::new(min.x, max.y)]
            .map(|point| point.transform(transform));

        let min_x = corners
            .iter()
            .map(|point| point.x.to_pt())
            .fold(f64::INFINITY, f64::min);
        let min_y = corners
            .iter()
            .map(|point| point.y.to_pt())
            .fold(f64::INFINITY, f64::min);
        let max_x = corners
            .iter()
            .map(|point| point.x.to_pt())
            .fold(f64::NEG_INFINITY, f64::max);
        let max_y = corners
            .iter()
            .map(|point| point.y.to_pt())
            .fold(f64::NEG_INFINITY, f64::max);

        Self {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    pub(crate) fn include(&mut self, other: Self) {
        self.min_x = self.min_x.min(other.min_x);
        self.min_y = self.min_y.min(other.min_y);
        self.max_x = self.max_x.max(other.max_x);
        self.max_y = self.max_y.max(other.max_y);
    }

    pub(crate) fn intersection(self, other: Self) -> Option<Self> {
        let intersection = Self {
            min_x: self.min_x.max(other.min_x),
            min_y: self.min_y.max(other.min_y),
            max_x: self.max_x.min(other.max_x),
            max_y: self.max_y.min(other.max_y),
        };
        (intersection.width() > 0.0 && intersection.height() > 0.0).then_some(intersection)
    }

    pub(crate) fn contains(self, point: Point) -> bool {
        let x = point.x.to_pt();
        let y = point.y.to_pt();
        self.min_x <= x && x <= self.max_x && self.min_y <= y && y <= self.max_y
    }

    pub(crate) fn area(self) -> f64 {
        self.width() * self.height()
    }

    pub(crate) fn height(self) -> f64 {
        self.max_y - self.min_y
    }

    pub(crate) fn width(self) -> f64 {
        self.max_x - self.min_x
    }
}

impl RenderedClip {
    pub(crate) fn intersect(self, bounds: RenderedBounds) -> Self {
        match self {
            Self::Unbounded => Self::Bounds(bounds),
            Self::Bounds(parent) => parent
                .intersection(bounds)
                .map_or(Self::Empty, Self::Bounds),
            Self::Empty => Self::Empty,
        }
    }

    pub(crate) fn apply(self, bounds: RenderedBounds) -> Option<RenderedBounds> {
        match self {
            Self::Unbounded => Some(bounds),
            Self::Bounds(clip) => bounds.intersection(clip),
            Self::Empty => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disjoint_nested_clips_remain_empty() {
        let first = RenderedBounds {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 10.0,
            max_y: 10.0,
        };
        let second = RenderedBounds {
            min_x: 20.0,
            min_y: 20.0,
            max_x: 30.0,
            max_y: 30.0,
        };
        let visual = RenderedBounds {
            min_x: 22.0,
            min_y: 22.0,
            max_x: 24.0,
            max_y: 24.0,
        };

        let clip = RenderedClip::Unbounded.intersect(first).intersect(second);
        assert_eq!(clip, RenderedClip::Empty);
        assert_eq!(clip.apply(visual), None);
    }
}

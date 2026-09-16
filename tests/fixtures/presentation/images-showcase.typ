#set page(width: 320pt, height: 180pt, margin: (x: 20pt, y: 16pt))
#set text(size: 9pt, fill: rgb("#1f2937"))

#let test-png = bytes((
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0, 253, 212, 154, 115,
  0, 0, 0, 20, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 192,
  0, 194, 12, 255, 255, 255, 103, 0, 0, 30, 239, 4, 252, 163, 200,
  180, 247, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
))
#let test-vector = bytes(
  "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"200\" height=\"120\" viewBox=\"0 0 200 120\"><rect width=\"200\" height=\"120\" rx=\"16\" fill=\"#2563eb\"/><circle cx=\"62\" cy=\"60\" r=\"34\" fill=\"#facc15\"/><path d=\"M112 34h58v14h-58zm0 28h42v14h-42z\" fill=\"white\"/></svg>"
)

#text(size: 18pt, weight: "bold")[Raster and vector images]
#v(3pt)
#text(fill: rgb("#64748b"))[Both assets remain native, positioned images in editable PPTX output.]
#v(8pt)

#grid(
  columns: (1fr, 1.35fr),
  gutter: 16pt,
  align: center + horizon,
  image(test-png, format: "png", width: 60pt, height: 60pt, fit: "contain"),
  image(test-vector, format: "svg", width: 108pt, height: 62pt, fit: "contain"),
)

#v(4pt)
#grid(
  columns: (1fr, 1.35fr),
  gutter: 16pt,
  align: center,
  [#strong[PNG] · original raster bytes],
  [#strong[SVG] · portable vector source],
)

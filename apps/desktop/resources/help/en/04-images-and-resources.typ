#set page(paper: "a4", margin: (x: 2.2cm, y: 1.9cm), numbering: "1")
#set text(size: 10.5pt, fill: rgb("#252936"))
#set par(leading: 0.72em, spacing: 0.82em)
#show link: set text(fill: rgb("#176b91"))
#show heading.where(level: 1): set text(size: 22pt, fill: rgb("#173b57"))
#show heading.where(level: 2): set text(size: 15pt, fill: rgb("#245877"))
#show raw.where(block: true): body => block(width: 100%, fill: rgb("#f0f0f0"), inset: 8pt, radius: 4pt, body)

= Images and Resources

A Typst project can include images, fonts, bibliography files, CSV data, and other files. Keep related files in the same project folder so the document is easy to move or back up.

== Insert an image

Choose *Insert → Image → Insert Local Image…*. Tylina copies the selected image into the workspace and adds it to the document. You can also paste an image from the clipboard.

In Typst source, images use `image` or `figure`:

```typst
#image("assets/chart.svg", width: 70%)

#figure(
  image("assets/chart.svg", width: 70%),
  caption: [Quarterly measurements.],
) <quarterly-chart>

See @quarterly-chart for the result.
```

Typst supports PNG, JPEG, GIF, SVG, PDF, and WebP. A figure can have a caption, label, numbering, and alternative text.

== Data and bibliography

Keep data in separate files and read it when the document is compiled:

```typst
#let rows = csv("data/measurements.csv")
#bibliography("references.bib")
```

Text files can be opened from the file sidebar. Other resources are kept with the workspace and used when the document needs them.

== Fonts and packages

Choose *Tools → Fonts…* to see the font families available to Typst. Import packages with Typst's package syntax:

```typst
#import "@preview/example:1.0.0": *
```

Packages are downloaded or read from the configured Typst package cache when the document uses them.

== Path tips

- Prefer paths relative to the `.typ` file.
- Keep assets inside the project folder if you plan to move the project.
- Use forward slashes in Typst paths on every operating system.
- After moving a file, check any paths that refer to it.

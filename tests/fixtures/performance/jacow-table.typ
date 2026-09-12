#import "@preview/accelerated-jacow:0.14.1": jacow-table
#import "@preview/unify:0.8.1": qty

= JACoW table

JACoW table edit target.

#figure(
  jacow-table("lcrl",
    [No.], [$x$ / mm], [$y$], [Note],
    [1], [0.32], qty(70, "cm"), [Small],
    [2], [2.5], qty(3, "dm"), [Medium],
    [3], [18], qty(1.5, "m"), [*Large*],
  ),
  caption: [JACoW source-preserving table interaction],
)

# Water Tank Problem

Given an array of non-negative integers representing block heights, compute the
units of water stored in-between the blocks and visualize the result.

Built with **vanilla JavaScript, HTML and CSS** — no frameworks or libraries.

## Example

```
Input:  [0,4,0,0,0,6,0,6,4,0]
Output: 18 Units
```

## How to run

Open `index.html` in any browser — no build step or server needed.

```
open index.html
```

Enter comma-separated block heights and hit **Compute**. Blocks are drawn in
yellow, trapped water in blue, as an SVG grid where each cell is one unit.

## Algorithm

Two-pointer technique — O(n) time, single pass:

- Keep a pointer at each end of the array with the max height seen from that side.
- Advance the side with the smaller max; the water above that column is
  `min(leftMax, rightMax) - height`, and the smaller max is the binding one.
- Per-column water amounts are kept in an array to drive the SVG rendering.

## Files

| File         | Purpose                                                    |
| ------------ | ---------------------------------------------------------- |
| `index.html` | Page markup and minimal styling                            |
| `script.js`  | Algorithm, input parsing, SVG rendering                    |

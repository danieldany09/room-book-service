const CELL = 32; // pixels per unit
const SVG_NS = "http://www.w3.org/2000/svg";

function computeWater(heights) {
  const n = heights.length;
  const water = new Array(n).fill(0);
  let left = 0;
  let right = n - 1;
  let leftMax = 0;
  let rightMax = 0;
  let total = 0;

  while (left <= right) {
    if (leftMax <= rightMax) {
      leftMax = Math.max(leftMax, heights[left]);
      water[left] = leftMax - heights[left];
      total += water[left];
      left++;
    } else {
      rightMax = Math.max(rightMax, heights[right]);
      water[right] = rightMax - heights[right];
      total += water[right];
      right--;
    }
  }

  return { total, water };
}

function parseInput(text) {
  const parts = text
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");

  if (parts.length === 0) {
    throw new Error("Enter at least one block height.");
  }

  return parts.map((part) => {
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`"${part}" is not a non-negative integer.`);
    }
    return value;
  });
}

function buildSvg(heights, water) {
  const cols = heights.length;
  const rows = Math.max(1, ...heights.map((h, i) => h + water[i]));

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", cols * CELL);
  svg.setAttribute("height", rows * CELL);

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      // level 0 is the bottom row of the tank
      const level = rows - 1 - row;

      let fill = "#ffffff";
      if (level < heights[col]) {
        fill = "#ffe100"; // block
      } else if (level < heights[col] + water[col]) {
        fill = "#2fb5f0"; // water
      }

      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", col * CELL);
      rect.setAttribute("y", row * CELL);
      rect.setAttribute("width", CELL);
      rect.setAttribute("height", CELL);
      rect.setAttribute("fill", fill);
      rect.setAttribute("stroke", "#999");
      svg.appendChild(rect);
    }
  }

  return svg;
}

function run() {
  const result = document.getElementById("result");
  const chart = document.getElementById("chart");

  try {
    const heights = parseInput(document.getElementById("heights").value);
    const { total, water } = computeWater(heights);
    result.textContent = `Output: ${total} Units`;
    chart.replaceChildren(buildSvg(heights, water));
  } catch (err) {
    result.textContent = err.message;
    chart.replaceChildren();
  }
}

document.getElementById("form").addEventListener("submit", (event) => {
  event.preventDefault();
  run();
});

run();

export const rowHeaderY = (heights: number[], row: number) =>
  heights.slice(0, row - 1).reduce((y, h) => y + h + 1, 0) +
  Math.floor((heights[row - 1] ?? 19) / 2);

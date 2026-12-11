/** Original point in a dense scatter plot. */
export interface DenseScatterPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

/** Closed coordinate rectangle for a scatter query. */
export interface DenseScatterBounds {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

/** Spatial index for exact aggregate counts and original-point queries. */
export interface DenseScatterIndex<T extends DenseScatterPoint> {
  /** Iterate the original immutable observations in input order without allocating a new array. */
  originals(): IterableIterator<T>;
  /** Row-major bins, from left to right and bottom to top. */
  sample(bounds: DenseScatterBounds, columns: number, rows: number): Uint32Array;
  /** Nearest point in the query rectangle, with X/Y distances scaled to the rectangle. */
  nearest(bounds: DenseScatterBounds, x: number, y: number): T | undefined;
}

const cells = 128;
const cellCount = cells * cells;
function position(value: number, low: number, width: number, count: number) {
  return width === 0 ? 0 : Math.min(count - 1, Math.max(0, Math.floor((value - low) / width * count)));
}

function assertBounds(bounds: DenseScatterBounds) {
  const {left, right, bottom, top} = bounds;
  if (![left, right, bottom, top, right - left, top - bottom].every(Number.isFinite) || left > right || bottom > top) {
    throw new RangeError('Invalid scatter bounds');
  }
}

/** Index immutable originals using compact contiguous cell ranges. */
export function createDenseScatterIndex<T extends DenseScatterPoint>(input: readonly T[]): DenseScatterIndex<T> {
  const source = input.slice();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const point of source) {
    if (!point || typeof point.id !== 'string' || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      throw new RangeError('Invalid scatter point');
    }
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const width = maxX - minX, height = maxY - minY;
  if (source.length && (!Number.isFinite(width) || !Number.isFinite(height))) throw new RangeError('Scatter domain is too wide');
  const starts = new Uint32Array(cellCount + 1);
  const indices = new Uint32Array(source.length);
  const bins = new Uint16Array(source.length);
  for (let i = 0; i < source.length; i++) {
    const {x, y} = source[i]!;
    const bin = position(x, minX, width, cells) + cells * position(y, minY, height, cells);
    bins[i] = bin;
    starts[bin + 1]!++;
  }
  for (let i = 1; i < starts.length; i++) starts[i]! += starts[i - 1]!;
  const next = starts.slice(0, cellCount);
  for (let i = 0; i < bins.length; i++) {
    const bin = bins[i]!;
    indices[next[bin]!++] = i;
  }

  function visit({left, right, bottom, top}: DenseScatterBounds, take: (index: number) => void) {
    if (!source.length || right < minX || left > maxX || top < minY || bottom > maxY) return;
    const firstX = position(left, minX, width, cells), lastX = position(right, minX, width, cells);
    const firstY = position(bottom, minY, height, cells), lastY = position(top, minY, height, cells);
    for (let row = firstY; row <= lastY; row++) {
      const offset = row * cells;
      for (let i = starts[offset + firstX]!; i < starts[offset + lastX + 1]!; i++) {
        const index = indices[i]!;
        const {x, y} = source[index]!;
        if (x >= left && x <= right && y >= bottom && y <= top) take(index);
      }
    }
  }
  return {
    originals: () => source.values(),
    sample(bounds, columns, rows) {
      assertBounds(bounds);
      if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1 || columns > 512 || rows > 512) {
        throw new RangeError('Density sampling needs 1 to 512 rows and columns');
      }
      const counts = new Uint32Array(columns * rows);
      const xSpan = bounds.right - bounds.left, ySpan = bounds.top - bounds.bottom;
      visit(bounds, index => {
        const point = source[index]!;
        const column = position(point.x, bounds.left, xSpan, columns);
        const row = position(point.y, bounds.bottom, ySpan, rows);
        counts[row * columns + column]!++;
      });
      return counts;
    },
    nearest(bounds, x, y) {
      assertBounds(bounds);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < bounds.left || x > bounds.right || y < bounds.bottom || y > bounds.top) {
        throw new RangeError('Expected a finite scatter query inside its bounds');
      }
      const xSpan = bounds.right - bounds.left || 1, ySpan = bounds.top - bounds.bottom || 1;
      let best = -1, distance = Infinity;
      visit(bounds, index => {
        const point = source[index]!;
        const dx = (point.x - x) / xSpan, dy = (point.y - y) / ySpan, d = dx * dx + dy * dy;
        if (d < distance || (d === distance && index < best)) {
          best = index;
          distance = d;
        }
      });
      return source[best];
    },
  };
}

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
  // Actual extrema per strip keep pruning exact even on cell boundaries,
  // with zero-width domains, and at very large coordinate magnitudes.
  const xMin = new Float64Array(cells).fill(Infinity), xMax = new Float64Array(cells).fill(-Infinity);
  const yMin = new Float64Array(cells).fill(Infinity), yMax = new Float64Array(cells).fill(-Infinity);
  const bins = new Uint16Array(source.length);
  for (let i = 0; i < source.length; i++) {
    const {x, y} = source[i]!;
    const column = position(x, minX, width, cells), row = position(y, minY, height, cells);
    xMin[column] = Math.min(xMin[column]!, x);
    xMax[column] = Math.max(xMax[column]!, x);
    yMin[row] = Math.min(yMin[row]!, y);
    yMax[row] = Math.max(yMax[row]!, y);
    const bin = column + cells * row;
    bins[i] = bin;
    starts[bin + 1]!++;
  }
  for (let i = 1; i < starts.length; i++) starts[i]! += starts[i - 1]!;
  const next = starts.slice(0, cellCount);
  for (let i = 0; i < bins.length; i++) {
    const bin = bins[i]!;
    indices[next[bin]!++] = i;
  }

  function range({left, right, bottom, top}: DenseScatterBounds) {
    if (!source.length || right < minX || left > maxX || top < minY || bottom > maxY) return;
    return {
      firstX: position(left, minX, width, cells), lastX: position(right, minX, width, cells),
      firstY: position(bottom, minY, height, cells), lastY: position(top, minY, height, cells),
    };
  }
  // An entire strip can be counted directly only if every observation in it
  // is inside the window and both extremes fall in the same output bucket.
  function bucket(low: number, high: number, from: number, to: number, count: number) {
    if (low > high || low < from || high > to) return -1;
    const first = position(low, from, to - from, count);
    return first === position(high, from, to - from, count) ? first : -1;
  }
  return {
    originals: () => source.values(),
    sample(bounds, columns, rows) {
      assertBounds(bounds);
      if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1 || columns > 512 || rows > 512) {
        throw new RangeError('Density sampling needs 1 to 512 rows and columns');
      }
      const counts = new Uint32Array(columns * rows);
      const area = range(bounds);
      if (!area) return counts;
      const {firstX, lastX, firstY, lastY} = area;
      const {left, right, bottom, top} = bounds;
      const mapped = new Int16Array(cells);
      for (let x = firstX; x <= lastX; x++) mapped[x] = bucket(xMin[x]!, xMax[x]!, left, right, columns);
      for (let y = firstY; y <= lastY; y++) {
        const row = bucket(yMin[y]!, yMax[y]!, bottom, top, rows);
        for (let x = firstX; x <= lastX; x++) {
          const key = y * cells + x, column = mapped[x]!;
          const end = starts[key + 1]!, start = starts[key]!;
          if (start === end) continue;
          if (column >= 0 && row >= 0) {
            counts[row * columns + column]! += end - start;
            continue;
          }
          for (let i = start; i < end; i++) {
            const point = source[indices[i]!]!;
            if (point.x < left || point.x > right || point.y < bottom || point.y > top) continue;
            const c = column >= 0 ? column : position(point.x, left, right - left, columns);
            const r = row >= 0 ? row : position(point.y, bottom, top - bottom, rows);
            counts[r * columns + c]!++;
          }
        }
      }
      return counts;
    },
    nearest(bounds, x, y) {
      assertBounds(bounds);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < bounds.left || x > bounds.right || y < bounds.bottom || y > bounds.top) {
        throw new RangeError('Expected a finite scatter query inside its bounds');
      }
      const xSpan = bounds.right - bounds.left || 1, ySpan = bounds.top - bounds.bottom || 1;
      let best = -1, distance = Infinity;
      const area = range(bounds);
      if (!area) return;
      const {firstX, lastX, firstY, lastY} = area;
      const seedX = position(x, minX, width, cells), seedY = position(y, minY, height, cells);
      function scan(column: number, row: number) {
        const key = row * cells + column;
        for (let i = starts[key]!; i < starts[key + 1]!; i++) {
          const index = indices[i]!, point = source[index]!;
          if (point.x < bounds.left || point.x > bounds.right || point.y < bounds.bottom || point.y > bounds.top) continue;
          const dx = (point.x - x) / xSpan, dy = (point.y - y) / ySpan, d = dx * dx + dy * dy;
          if (d < distance || (d === distance && index < best)) {
            best = index;
            distance = d;
          }
        }
      }
      // A local candidate bounds the search. Include ties for input-order stability.
      scan(seedX, seedY);
      for (let row = firstY; row <= lastY; row++) {
        const dy = Math.max(0, yMin[row]! - y, y - yMax[row]!) / ySpan;
        if (dy * dy > distance) continue;
        for (let column = firstX; column <= lastX; column++) {
          if (column === seedX && row === seedY) continue;
          const dx = Math.max(0, xMin[column]! - x, x - xMax[column]!) / xSpan;
          if (dx * dx + dy * dy <= distance) scan(column, row);
        }
      }
      return source[best];
    },
  };
}

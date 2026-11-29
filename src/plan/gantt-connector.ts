import {choice, color, number, record, text, type RecordValue} from '../internal/data/validation.js';
import type {Plot} from '../internal/layout/frame.js';
import type {PlanGanttConnectorMarker, PlanGanttConnectorOptions, PlanGanttDependency, PlanGanttPredecessor} from '../public/gantt-plan-types.js';
import type {PlanCommand} from '../public/plan-types.js';

export type GanttAnchor = Readonly<{x: number; y: number}>;
const keys = ['routing', 'color', 'width', 'dash', 'cornerRadius', 'startMarker', 'endMarker'];
const markers = ['none', 'arrow', 'diamond', 'circle'] as const;

function options(raw: RecordValue, path: string): PlanGanttConnectorOptions {
  return {
    ...(raw.routing === undefined ? {} : {routing: choice(raw.routing, ['orthogonal', 'straight'], path + '.routing')}),
    ...(raw.color === undefined ? {} : {color: color(raw.color, path + '.color')}),
    ...(raw.width === undefined ? {} : {width: number(raw.width, path + '.width', 0, 16)}),
    ...(raw.dash === undefined ? {} : {dash: choice(raw.dash, ['solid', 'dashed', 'dotted'], path + '.dash')}),
    ...(raw.cornerRadius === undefined ? {} : {cornerRadius: number(raw.cornerRadius, path + '.cornerRadius', 0, 24)}),
    ...(raw.startMarker === undefined ? {} : {startMarker: choice(raw.startMarker, markers, path + '.startMarker')}),
    ...(raw.endMarker === undefined ? {} : {endMarker: choice(raw.endMarker, markers, path + '.endMarker')}),
  };
}

export function ganttConnectorOptions(input: unknown, path: string): PlanGanttConnectorOptions {
  return options(record(input, keys, [], path), path);
}

export function ganttPredecessor(input: unknown, path: string): PlanGanttPredecessor {
  const raw = record(input, ['from', ...keys], ['from'], path);
  return {from: text(raw.from, path + '.from'), ...options(raw, path)};
}

const point = (type: 'M' | 'L', x: number, y: number): PlanCommand => ({type, x, y});

function roundedPath(vertices: readonly GanttAnchor[], radius: number): PlanCommand[] {
  const first = vertices[0]!, last = vertices[vertices.length - 1]!;
  const commands = [point('M', first.x, first.y)];
  for (let i = 1; i < vertices.length - 1; i++) {
    const before = vertices[i - 1]!, corner = vertices[i]!, after = vertices[i + 1]!;
    const incoming = Math.hypot(corner.x - before.x, corner.y - before.y);
    const outgoing = Math.hypot(after.x - corner.x, after.y - corner.y);
    const turn = (corner.x - before.x) * (after.y - corner.y) - (corner.y - before.y) * (after.x - corner.x);
    const length = Math.min(radius, incoming / 2, outgoing / 2);
    if (!length || !turn) commands.push(point('L', corner.x, corner.y));
    else {
      commands.push(point('L', corner.x + (before.x - corner.x) * (length / incoming), corner.y + (before.y - corner.y) * (length / incoming)));
      commands.push({type: 'Q', cx: corner.x, cy: corner.y,
        x: corner.x + (after.x - corner.x) * (length / outgoing),
        y: corner.y + (after.y - corner.y) * (length / outgoing)});
    }
  }
  commands.push(point('L', last.x, last.y));
  return commands;
}

function marker(commands: PlanCommand[], what: PlanGanttConnectorMarker, tip: GanttAnchor, ux: number, uy: number, plot: Plot): void {
  if (what === 'none') return;
  const at = (type: 'M' | 'L', depth: number, side: number) => {
    const cross = ux < 0 ? -side : side;
    return point(type, Math.max(plot.x, Math.min(plot.x + plot.width, tip.x - depth * ux + cross * uy)),
      Math.max(plot.y, Math.min(plot.y + plot.height, tip.y - depth * uy - cross * ux)));
  };
  if (what === 'arrow') commands.push(at('M', 5, 3), point('L', tip.x, tip.y), at('L', 5, -3));
  else if (what === 'diamond') commands.push(point('M', tip.x, tip.y), at('L', 4, 3), at('L', 8, 0), at('L', 4, -3), {type: 'Z'});
  else commands.push(point('M', tip.x, tip.y), {type: 'A', radius: 3, largeArc: 0, sweep: 1, x: tip.x - ux * 6, y: tip.y - uy * 6},
    {type: 'A', radius: 3, largeArc: 0, sweep: 1, x: tip.x, y: tip.y}, {type: 'Z'});
}

/** Route in logical coordinates so axis direction and clipping work for every viewport. */
export function ganttDependency(
  fromId: string, toId: string, from: GanttAnchor, to: GanttAnchor, direction: number, plot: Plot,
  options: PlanGanttConnectorOptions = {},
): PlanGanttDependency {
  const straight = options.routing === 'straight';
  let vertices: readonly GanttAnchor[];
  if (straight) vertices = [from, to];
  else {
    const clamp = (x: number) => Math.max(plot.x, Math.min(plot.x + plot.width, x));
    const forward = direction * (to.x - from.x) >= 16;
    const bend = forward ? from.x / 2 + to.x / 2 : clamp(from.x + direction * 8);
    const approach = clamp(to.x - direction * 8);
    const middle = from.y / 2 + to.y / 2;
    vertices = forward ? [from, {x: bend, y: from.y}, {x: bend, y: to.y}, to]
      : [from, {x: bend, y: from.y}, {x: bend, y: middle}, {x: approach, y: middle}, {x: approach, y: to.y}, to];
  }
  const commands = options.cornerRadius && !straight ? roundedPath(vertices, options.cornerRadius) :
    vertices.map(({x, y}, i) => point(i === 0 ? 'M' : 'L', x, y));
  const distance = straight ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
  const ux = distance ? (to.x - from.x) / distance : direction;
  const uy = distance ? (to.y - from.y) / distance : 0;
  marker(commands, options.startMarker ?? 'none', from, -ux, -uy, plot);
  marker(commands, options.endMarker ?? 'arrow', to, ux, uy, plot);
  const {color, width, dash} = options;
  const style = color === undefined && width === undefined && dash === undefined ? undefined : {
    ...(color === undefined ? {} : {color}), ...(width === undefined ? {} : {width}), ...(dash === undefined ? {} : {dash}),
  };
  return {fromId, toId, commands, ...(style ? {style} : {})};
}

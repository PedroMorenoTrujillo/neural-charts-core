# Grouped stacks and independent mixed axes

These additive contracts belong to `@neural-charts/core/plan`. The Core computes one frame; the renderer supplies painting, gestures, accessible labels and units. The renderer must preserve the roles described below before exposing these capabilities.

## Grouped stacks

Use `family:'column'`, `options.stacking:'sum'|'percent'` and `options.stackGroups`. Horizontal columns use `orientation:'horizontal'`; they do not require a second calculation engine.

```ts
import type {PlanOptions, PlanStackGroup} from '@neural-charts/core/plan';

const groups = [
  {id:'actual', label:'Actual', seriesIds:['actual-a','actual-b']},
  {id:'planned', label:'Planned', seriesIds:['planned-a','planned-b']},
] as const satisfies readonly PlanStackGroup[];

const options = {
  width:390, height:300, stacking:'sum', stackGroups:groups,
} as const satisfies PlanOptions;
```

The partition contains one to eight nonempty groups and covers every original source series exactly once. A group ID is unique and at most 64 characters; its label is at most 200 characters. Inputs retain the existing limits of 16 source series and 64 categories. Other families, duplicate ownership, unknown or omitted source series, and groups without an explicit stacking mode are rejected.

Each category has adjacent stack slots. Original positive and negative values accumulate separately within their declared group. All groups share the same value domain, ticks and viewport. Slots remain in their declared positions when a whole group is hidden. Percentages use each group's denominator; original values remain unchanged. Unknown members prevent a complete percentage stack. An all-zero denominator produces no invented percentage or area.

`frame.stackGroups` identifies the partition and mode. Bar observations have polygon hit regions matching their own stacked rectangles. Stack annotations describe known positive/negative totals at each group's actual centre; they never claim an incomplete subtotal as a complete total. Colour and semantic series order follow original source identities.

## Mixed charts with independent Y scales

Add `axes.secondaryY` to a mixed source and assign each source series to `yAxis:'primary'|'secondary'`. Omitted assignment means primary. A declared secondary scale requires at least one original series assigned to each scale, even if some series are currently hidden.

```ts
import type {PlanMixedSpec} from '@neural-charts/core/plan';

const source = {
  family:'mixed', title:'Volume and temperature',
  axes:{
    x:{type:'category', values:[{id:'mon'},{id:'tue'}]},
    y:{type:'linear', domain:[0,400]},
    secondaryY:{type:'linear', domain:[0,50]},
  },
  series:[
    {id:'volume', name:'Volume', type:'column', data:[
      {id:'a',x:'mon',y:200},{id:'b',x:'tue',y:300},
    ]},
    {id:'temperature', name:'Temperature', type:'line', yAxis:'secondary', data:[
      {id:'a',x:'mon',y:25},{id:'b',x:'tue',y:30},
    ]},
  ],
} as const satisfies PlanMixedSpec;
```

This produces one category frame, clip, viewport and interaction grouping. Each scale retains its original domain and values. Column slots are allocated across all column series together, including series assigned to different value axes; independent projections do not overlay their rectangles. Area and line series reuse their existing projection owners.

`frame.mixedAxes` records full and displayed domains, reversal and series ownership. `frame.secondaryGrid` contains the secondary numeric ticks. Each observation's `valueAxis` identifies its scale. Renderers must use the correct units and must not reinterpret a secondary value using the primary unit. Visibility never retrains or normalizes measurements. A known all-hidden scale retains its domain for restoration; a genuinely unknown scale stays unknown.

### Zoom and reference values

X navigation uses the shared category window. A Y viewport is expressed in **primary source units**. The secondary window follows the same physical fraction of the plot through its own scale, including independently reversed axes. A numeric primary domain must exist for Y/XY navigation. X-only navigation can still operate with unknown primary values and known secondary data.

A normal Y reference uses the primary scale. Add `yAxis:'secondary'` to a numeric Y reference to target the secondary scale. The projected reference then carries `valueAxis:'secondary'`. A secondary reference on X, on a different family or without a declared secondary axis is rejected. Out-of-window references do not expand domains; unavailable domains do not invent a line.

### Additional Y scales

Declare `axes.additionalY` for explicitly named linear scales. Each entry supplies an `id`, a linear `axis` definition and an optional `side` for the renderer. The default side is `right`. Use the same ID in a series' `yAxis`. The identifiers `primary` and `secondary` are reserved. Each declared scale needs at least one source series, including a series that happens to be hidden. A mixed chart accepts up to 16 series in total.

```ts
import {planChart, type PlanMixedSpec} from '@neural-charts/core';

const weather: PlanMixedSpec = {
  family: 'mixed',
  title: 'Station readings',
  axes: {
    x: {type: 'category', values: [{id: 'mon', label: 'Monday'}, {id: 'tue', label: 'Tuesday'}]},
    y: {type: 'linear', domain: [0, 40], title: 'mm'},
    secondaryY: {type: 'linear', domain: [0, 30], title: '°C'},
    additionalY: [{id: 'pressure', side: 'left', axis: {type: 'linear', domain: [900, 1100], title: 'hPa'}}],
  },
  series: [
    {type: 'column', id: 'rain', name: 'Rain', data: [{id: 'rain-mon', x: 'mon', y: 12}]},
    {type: 'line', id: 'temp', name: 'Temperature', yAxis: 'secondary', data: [{id: 'temp-mon', x: 'mon', y: 22}]},
    {type: 'line', id: 'sea-level', name: 'Pressure', yAxis: 'pressure', data: [{id: 'pressure-mon', x: 'mon', y: 1015}]},
  ],
};

const result = planChart(weather, {
  width: 720,
  height: 360,
  references: [{id: 'standard-pressure', axis: 'y', value: 1013.25, valueAxisId: 'pressure'}],
  referenceBands: [{id: 'nominal-pressure', axis: 'y', from: 1000, to: 1030, valueAxisId: 'pressure'}],
});
```

`frame.additionalYAxes` lists each additional scale in declaration order. It exposes its title, side, member series IDs, full domain, displayed domain, reversal and projected grid ticks. An original observation on one of these axes carries `valueAxisId`. Reference lines and bands use the same property for the supplied and projected value axis. The primary and secondary scales retain their existing fields and unit ownership. Reserve room for scale labels and titles in the renderer.

All value scales share a category X and a viewport. A Y zoom stated in primary units applies the same screen fraction to each declared scale, including reversed scales. A chart using this option supports the mixed scalar series types line, area and column, with linear value scales. Interval combinations and logarithmic scales use their existing contracts.

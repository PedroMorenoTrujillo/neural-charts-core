# Supplied ranges and original lines

## Combined error bars / Barras de error combinadas

`PlanMixedErrorbarSpec` combines at least one line, area or column with a
`PlanMixedErrorbarSeries` in the same category X and linear Y frame. An
error series uses `type: 'errorbar'` and supplies `{id, x, low, high}`
for each category. Endpoints must be ordered from low to high, or both
null to indicate a missing interval. Visible bounds participate in automatic
Y scaling. With a fixed domain or viewport, the stems are clipped and only
actual visible endpoints draw caps.

`linkedTo` can name a scalar series. A visible linked column places its
error bars on the column's grouped slot. The category center is used for
lines, areas or hidden or absent linked columns. The error bars keep separate
legend visibility. They draw above scalar series and expose original
`lowValue` and `highValue` plus projected `errorbar.commands` on each
observation. `capWidth` is a fraction of the column or category band width
between 0 and 1, with a default of 0.35.

`PlanMixedErrorbarSpec` comparte un eje X de categorías y un eje Y lineal
entre barras de error, líneas, áreas y columnas. Cada intervalo se define con
`{id, x, low, high}`, con extremos ordenados o ambos nulos. Los extremos de
las series visibles contribuyen a la escala automática. Al hacer zoom, el
trazo se recorta y se conservan los valores originales.

`linkedTo` alinea la barra de error con su columna cuando está visible.
Si esa columna se oculta o falta, se usa el centro de la categoría. Cada
serie de error conserva su propio control en la leyenda y se dibuja encima
de las otras series. `capWidth` ajusta los extremos horizontales entre
0 y 1 veces la anchura de la columna o categoría (0,35 por defecto).

`PlanMixedRangeSpec` extends the public `family:'mixed'` contract with supplied `arearange` or `areasplinerange` series and original `line` series. The composition has one category X axis, original-unit Y domain, viewport, grid and reference-line owner. Scalar values participate in the common domain but do not paint surrogate range geometry.

```ts
import {planChart, type PlanMixedRangeSpec} from '@neural-charts/core/plan';

const data = {
  family:'mixed',title:'Observed temperature and supplied limits',
  axes:{x:{type:'category',values:[{id:'mon'},{id:'tue'}]},y:{type:'linear'}},
  series:[
    {id:'limits',name:'Supplied limits',type:'arearange',data:[
      {id:'mon',x:'mon',low:10,high:30},{id:'tue',x:'tue',low:15,high:35},
    ]},
    {id:'measured',name:'Measured',type:'line',data:[
      {id:'mon',x:'mon',y:20},{id:'tue',x:'tue',y:25},
    ]},
  ],
} as const satisfies PlanMixedRangeSpec;
const result = planChart(data,{width:390,height:300,viewport:{axes:'x'}});
```

At least one original line and one interval series are required. Up to16 original series and10,000 original rows are accepted within the existing path budget. Original series and point IDs remain unchanged. Interval observations expose `lowValue`/`highValue`; their compatible scalar `value` is the midpoint, not a probability or a new original measurement. Scalar observations have no invented interval endpoints. Renderers must show the interval endpoints in detail and accessibility text.

Both interval endpoints must be known or both null; inverted bounds are rejected. Equal endpoints are a known zero-width interval. Missing intervals break their boundary runs. Line gaps and step settings retain the existing validated line policy. Hiding/restoring source series recalculates the same common domain and preserves source identities. The viewport clips the display while retaining original interval bounds in observations.

One boundary interpolation policy applies to the interval layers: supplied straight ranges or supplied smooth ranges. Mixing those policies in one composition, secondary Y axes, columns, areas, stacking, column placement settings and unknown fields are rejected. Existing scalar mixed charts retain their existing independent-axis contract. The supplied intervals carry no invented confidence or coverage metadata.

`frame.mixedRanges` identifies the original series kinds so renderers can distinguish interval and scalar semantics. Paint order puts supplied intervals before scalar lines; legend and observation order retain source order. Both layers use the exact same coordinate maps rather than independently fitted charts.

Mixed error-bar charts expose their layer metadata in `PlanFrame.mixedErrorbars`. Mixed area ranges use `PlanFrame.mixedRanges`. Use the metadata for the active layout when selecting marker and hit geometries.

Las gráficas mixtas con barras de error describen sus capas en `PlanFrame.mixedErrorbars`. Las áreas de intervalo mixtas usan `PlanFrame.mixedRanges`. Cada propiedad identifica la geometría de su propio trazado.

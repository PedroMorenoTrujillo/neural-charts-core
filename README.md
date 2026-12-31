# Neural Charts Core

[English](#quick-start) · [Español](#español)

Framework-independent chart planning engine. It calculates layout, domains, scales, geometry and diagnostics for typed chart data. Use it directly to build a renderer or consume it through [Neural Charts Web](https://charts.neuralui.org/) or [Charts Native](https://charts-native.neuralui.org/).

## Quick start

Version 1.0.1 requires Node.js 22 or later. The package ships ESM JavaScript and TypeScript declarations. This patch rejects explicit null viewport windows and improves invalid point diagnostics for scatter, bubble and radar charts.

```sh
npm install @neural-charts/core
```

Call `planChart` with domain data and the available size. The result gives the renderer a frame or a validation diagnostic.

```ts
import {planChart, type PlanLineSpec, type PlanOptions} from '@neural-charts/core';

const data = {
  family: 'line',
  title: 'Weekly activity',
  axes: {
    x: {
      type: 'category',
      values: [
        {id: 'mon', label: 'Monday'},
        {id: 'tue', label: 'Tuesday'},
        {id: 'wed', label: 'Wednesday'},
      ],
    },
    y: {type: 'linear'},
  },
  series: [{
    id: 'visits',
    name: 'Visits',
    data: [
      {id: 'first', x: 'mon', y: 29},
      {id: 'missing', x: 'tue', y: null},
      {id: 'third', x: 'wed', y: 46},
    ],
  }],
} satisfies PlanLineSpec;

const options = {width: 390, height: 300} satisfies PlanOptions;
const result = planChart(data, options);

if (result.status === 'invalid') {
  // Report the diagnostic to the host; there is no frame to paint.
  const {code, reason, path} = result.diagnostic;
  void [code, reason, path];
} else {
  // Both 'ok' and 'empty' provide a frame.
  const {series, observations, legend} = result.frame;
  void [series, observations, legend];
}
```

Use stable IDs when updating series and points, and use `null` for a missing measurement. For migration from older releases, see the [discriminator migration guide](https://github.com/PedroMorenoTrujillo/neural-charts-core/blob/main/docs/type-discriminator-migration.md). The [complete API and planning reference](https://github.com/PedroMorenoTrujillo/neural-charts-core/blob/main/docs/core-reference.md) covers families, examples and the renderer contract.

## Español

Motor de planificación de gráficas independiente del framework. Calcula escalas, distribución, geometría y diagnósticos a partir de datos tipados. Puedes usarlo para implementar un renderer o a través de [Neural Charts Web](https://charts.neuralui.org/) y [Charts Native](https://charts-native.neuralui.org/).

La versión 1.0.1 requiere Node.js 22 o posterior. Esta revisión rechaza las ventanas de visualización con valor nulo explícito y mejora los diagnósticos de puntos inválidos en gráficos de dispersión, burbujas y radar.

```sh
npm install @neural-charts/core
```

En el [ejemplo anterior](#quick-start), `planChart` recibe los datos de una serie y el tamaño disponible. Si los datos son válidos, el resultado contiene el plan que dibuja el renderer. Si hay un error de validación, contiene un diagnóstico que la aplicación puede mostrar. Conserva los identificadores al actualizar la serie y usa `null` para una medición ausente.

Consulta la [referencia de planificación](https://github.com/PedroMorenoTrujillo/neural-charts-core/blob/main/docs/core-reference.md) y la [guía de migración](https://github.com/PedroMorenoTrujillo/neural-charts-core/blob/main/docs/type-discriminator-migration.md).

## 3D

Use `supportsSpatialMode(spec.family, options.mode)` before calling `projectSpatialChart(frame, spec, options)` from `@neural-charts/core/plan`. Supply the original frame and its matching specification. The renderer draws the projected geometry in `frame.space` on the returned frame.

Comprueba la combinación de familia y modo con `supportsSpatialMode`. Pasa a `projectSpatialChart` el plano original, su especificación y las opciones de cámara. El resultado contiene las caras, los puntos y las etiquetas proyectados en `space`. La interacción con el ratón y el teclado corresponde al renderizador.

## Optional computation entries / Cálculo opcional

- `@neural-charts/core/density` provides `createLineEnvelope`. It indexes an immutable series sorted by finite X and samples the visible window by keeping its original extrema, IDs and gaps. See `LineEnvelopeWindow` for the output budget.
- `@neural-charts/core/audio` provides `planSonification`. It creates timed notes and cues without an audio device. A score supports up to 16 tracks with up to 4,096 observations per track.
- `@neural-charts/core/density` ofrece `createLineEnvelope`. Indexa una serie inmutable ordenada por X finita y selecciona sus extremos, identificadores y huecos originales al explorar una ventana. `LineEnvelopeWindow` define el límite de resultados.
- `@neural-charts/core/audio` ofrece `planSonification`. Calcula la secuencia temporal de notas y señales sin usar un dispositivo de audio. Una partitura admite hasta 16 pistas de hasta 4 096 observaciones por pista.

## License

MIT. [License text](https://github.com/PedroMorenoTrujillo/neural-charts-core/blob/main/LICENSE).

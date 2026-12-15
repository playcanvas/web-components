# PlayCanvas Web Components

[![NPM Version](https://img.shields.io/npm/v/@playcanvas/web-components)](https://www.npmjs.com/package/@playcanvas/web-components)
[![NPM Downloads](https://img.shields.io/npm/dw/@playcanvas/web-components)](https://npmtrends.com/@playcanvas/web-components)
[![License](https://img.shields.io/npm/l/@playcanvas/web-components)](https://github.com/playcanvas/web-components/blob/main/LICENSE)
[![Discord](https://img.shields.io/badge/Discord-5865F2?style=flat&logo=discord&logoColor=white&color=black)](https://discord.gg/RSaMRzg)
[![Reddit](https://img.shields.io/badge/Reddit-FF4500?style=flat&logo=reddit&logoColor=white&color=black)](https://www.reddit.com/r/PlayCanvas)
[![X](https://img.shields.io/badge/X-000000?style=flat&logo=x&logoColor=white&color=black)](https://x.com/intent/follow?screen_name=playcanvas)

| [User Manual](https://developer.playcanvas.com/user-manual/web-components) | [API Reference](https://api.playcanvas.com/web-components) | [Examples](https://playcanvas.github.io/web-components/examples) | [Blog](https://blog.playcanvas.com) | [Forum](https://forum.playcanvas.com) |

PlayCanvas Web Components are a set of standard custom HTML elements (`<pc-*>`) for building interactive 3D web apps on the [PlayCanvas Engine](https://github.com/playcanvas/engine). Declare scenes, models, Gaussian splats, materials, lights, physics, audio and UI in HTML — and drop straight into the full PlayCanvas Engine API from JavaScript or TypeScript whenever you need custom logic.

<a href="https://playcanvas.github.io/web-components/examples">
  <img width="3840" height="2175" alt="PlayCanvas Web Components examples gallery showing interactive 3D demos" src="https://github.com/user-attachments/assets/a05a6bc5-11a5-43c1-9e24-cee6f5f57e1d" />
</a>

```html
<!-- A lit sphere (size <pc-app> with CSS just like <video>) -->
<style>
    pc-app { width: 100vw; height: 100dvh; }
</style>

<pc-app>
    <pc-scene>
        <pc-entity name="camera" position="0 0 3">
            <pc-camera></pc-camera>
        </pc-entity>
        <pc-entity name="light" rotation="45 45 0">
            <pc-light></pc-light>
        </pc-entity>
        <pc-entity name="ball">
            <pc-render type="sphere"></pc-render>
        </pc-entity>
    </pc-scene>
</pc-app>
```

## Capabilities

- **WebGPU-first with automatic WebGL2 fallback** — `<pc-app>` defaults to `backend="webgpu"` and falls back cleanly to `webgl2`.
- **3D Gaussian Splatting** — first-class `<pc-gsplat>` supporting `.sog`, `.ply` and `.lcc2`, with scene-wide splat budgets, LOD streaming and WebGPU stochastic alpha.
- **glTF / GLB models with surgical overrides** — instantiate models with `<pc-model>` (meshoptimizer decoding built in; Draco and Basis via `<pc-wasm>`), inspect their node tree with `model.hierarchy()`, and override transforms, visibility, components or materials on individual sub-nodes with `<pc-node>`.
- **DOM-native layout & pointer events** — `<pc-app>` sizes like `<video>` via standard CSS (tracked live with `ResizeObserver`), and `<pc-entity>`, `<pc-model>` and `<pc-node>` dispatch standard bubbling `click` and `pointer*` events.
- **Full engine, no ceiling** — PBR materials (`<pc-material>`), HDRI skyboxes & IBL (`<pc-sky>`), skeletal/keyframe animation (`<pc-anim>`), Ammo.js physics & joints (`<pc-rigid-body>`, `<pc-collision>`, `<pc-joint>`), particles, spatial audio, 2D/3D UI, WebXR (AR/VR) and `pc.Script` behaviors.
- **Framework-agnostic & SSR-safe** — works in plain HTML, Vite, React, Next.js, Vue, Svelte or Astro, and imports safely in server environments with no DOM globals.
- **Headless testing** — `<pc-app backend="null">` boots a real PlayCanvas application in Node/jsdom with no GPU or browser.

### When to Choose PlayCanvas Web Components

Choose `@playcanvas/web-components` when you want:

- **Interactive glTF product viewers & configurators** — declarative scenes, material overrides (`<pc-node material-overrides>`), glTF material variants and DOM click/hover events without boilerplate setup code.
- **3D Gaussian Splatting apps** — drop-in `.sog`/`.ply`/`.lcc2` rendering and streaming combined with standard 3D meshes, annotations and UI.
- **3D embedded inside web apps or pages** — `<pc-app>` participates in normal CSS layout (responsive cards, scroll stories, sidebars, full-viewport canvases) and works across any UI framework without a framework-specific renderer.
- **Zero-build or minimal-code prototypes** — author a complete interactive 3D scene in a single HTML file, with a clean escape hatch (`whenReady`) to the full PlayCanvas Engine API as complexity grows.

See it in action in the [examples gallery](https://playcanvas.github.io/web-components/examples), including [Golden Meadow](https://playcanvas.github.io/web-components/examples/#golden-meadow.html), [Tropical ASMR](https://playcanvas.github.io/web-components/examples/#tropical-asmr.html), [Clock Tower](https://playcanvas.github.io/web-components/examples/#clock-tower.html), [Product Viewer](https://playcanvas.github.io/web-components/examples/#product-viewer.html) and [Splat Streaming](https://playcanvas.github.io/web-components/examples/#splat-streaming.html).

## Getting Started

`playcanvas` is a peer dependency and is never bundled, so install or map both packages. `<pc-app>` defaults to `300px × 150px` (like `<video>`); size it with CSS for your layout.

### New Project (Vite + TypeScript)

Scaffold a runnable Vite + TypeScript starter:

```bash
npm create playcanvas@latest my-app -- -f web-components
```

### Bundler (Vite, Webpack, esbuild, etc.)

```bash
npm install playcanvas @playcanvas/web-components
```

Import the package once to register all `<pc-*>` custom elements — no import map needed when using a bundler:

```ts
import '@playcanvas/web-components';
import { whenReady } from '@playcanvas/web-components';

const { app } = await whenReady('pc-app');
```

```html
<style>
    body { margin: 0; }
    pc-app { width: 100vw; height: 100dvh; }
</style>

<pc-app>
    <pc-scene>
        <pc-entity name="camera" position="0 0 3">
            <pc-camera clear-color="#1d1d23"></pc-camera>
        </pc-entity>
        <pc-entity name="light" rotation="45 45 0">
            <pc-light></pc-light>
        </pc-entity>
        <pc-entity name="ball">
            <pc-render type="sphere"></pc-render>
        </pc-entity>
    </pc-scene>
</pc-app>
```

### CDN (Single HTML File — No Install, No Build)

Copy and open over any static server:

```html
<!DOCTYPE html>
<html lang="en">
    <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>PlayCanvas Web Components</title>
        <style>
            body { margin: 0; }
            pc-app { width: 100vw; height: 100dvh; }
        </style>
        <script type="importmap">
            {
                "imports": {
                    "playcanvas": "https://cdn.jsdelivr.net/npm/playcanvas@latest/build/playcanvas.mjs",
                    "@playcanvas/web-components": "https://cdn.jsdelivr.net/npm/@playcanvas/web-components@latest/dist/pwc.min.mjs"
                }
            }
        </script>
        <script type="module" src="https://cdn.jsdelivr.net/npm/@playcanvas/web-components@latest/dist/pwc.min.mjs"></script>
    </head>
    <body>
        <pc-app>
            <pc-scene>
                <pc-entity name="camera" position="0 0 3">
                    <pc-camera clear-color="#1d1d23"></pc-camera>
                </pc-entity>
                <pc-entity name="light" rotation="45 45 0">
                    <pc-light></pc-light>
                </pc-entity>
                <pc-entity name="ball">
                    <pc-render type="sphere"></pc-render>
                </pc-entity>
            </pc-scene>
        </pc-app>
    </body>
</html>
```

### Using with React, Vue, Svelte or Next.js

Because PlayCanvas Web Components are standard custom elements and SSR-safe to import, they render directly inside framework templates:

```jsx
import { useState } from 'react';
import '@playcanvas/web-components';

export function Viewer() {
    const [selected, setSelected] = useState(false);

    return (
        <pc-app style={{ width: '100%', height: '500px' }}>
            <pc-material id="paint" diffuse={selected ? '#ff6600' : '#4a90e2'} metalness="0.2" gloss="0.8" />
            <pc-scene>
                <pc-entity name="camera" position="0 0 3">
                    <pc-camera clear-color="#1d1d23" />
                </pc-entity>
                <pc-entity name="light" rotation="45 45 0">
                    <pc-light />
                </pc-entity>
                <pc-entity name="ball" onClick={() => setSelected((s) => !s)}>
                    <pc-render type="sphere" material="paint" />
                </pc-entity>
            </pc-scene>
        </pc-app>
    );
}
```

> **Note for React delegated pointer events:** `onClick` works out of the box with the default `picking="auto"`. If you attach delegated React hover/move handlers such as `onPointerMove`, set `picking="always"` on `<pc-app>`.

### Accessing the Engine from JavaScript

Element accessors (`.app`, `.entity`, `.component`) are `null` until initialization finishes. Always await `whenReady` before reading them:

```js
import { whenReady } from '@playcanvas/web-components';

const { app } = await whenReady('pc-app');
const model = await whenReady('pc-model');

// Inspect a loaded GLB's node names, paths and material slots
console.log(String(model.hierarchy()));
```

For per-frame update loops and entity behaviors, write a `pc.Script` module and attach it with `<pc-script>` / `<pc-script-instance>`.

### Testing Headlessly

Pass `backend="null"` to `<pc-app>` to boot a real PlayCanvas application on `NullGraphicsDevice` inside Node + jsdom (Vitest, Jest, etc.) — no browser or GPU needed:

```js
import { whenReady } from '@playcanvas/web-components';

document.body.innerHTML = `
    <pc-app backend="null">
        <pc-scene>
            <pc-entity name="hero" position="0 2 0">
                <pc-render type="sphere"></pc-render>
            </pc-entity>
        </pc-scene>
    </pc-app>
`;

const { app } = await whenReady('pc-app');
const hero = app.root.findByName('hero'); // real pc.Entity at (0, 2, 0)
```

The [Getting Started Guide](https://developer.playcanvas.com/user-manual/web-components/getting-started/) walks through a complete first page, version pinning, and npm import-map or bundler setups.

## Editor Support

The package ships a [Custom Elements Manifest](https://github.com/webcomponents/custom-elements-manifest), which editors use to offer tag and attribute completions, valid attribute values and hover documentation when authoring HTML.

**VS Code** — add the following to your workspace `.vscode/settings.json`:

```json
{
  "html.customData": [
    "./node_modules/@playcanvas/web-components/dist/vscode.html-custom-data.json"
  ]
}
```

**JetBrains IDEs** (WebStorm, IntelliJ IDEA) — no setup required. The IDE discovers the bundled `web-types.json` automatically.

**Other tooling** — the manifest itself is at `@playcanvas/web-components/dist/custom-elements.json` and is declared in the package's `customElements` field, which is how tools such as `lit-analyzer` and Storybook locate it.

## Developing with AI

Coding agents: start from the [Web Components guides index](https://developer.playcanvas.com/user-manual/web-components/llms.txt) and the [Web Components API index](https://api.playcanvas.com/web-components/llms.txt), which link a Markdown version of every page.

## Development 

### Setting Up Local Development

1. Clone the repository:

   ```bash
   git clone https://github.com/playcanvas/web-components.git
   cd web-components
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Build the library in watch mode and start the development server:

   ```bash
   npm run dev
   ```

4. Open http://localhost:3000/examples/ in your browser to see the examples.

### Building

To build the library:

```bash
npm run build
```

The built files will be available in the `dist` directory.

### API Documentation

To generate API documentation:

```bash
npm run docs
```

The documentation will be generated in the `docs` directory.

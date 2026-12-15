# PlayCanvas Web Components

[![NPM Version](https://img.shields.io/npm/v/@playcanvas/web-components)](https://www.npmjs.com/package/@playcanvas/web-components)
[![NPM Downloads](https://img.shields.io/npm/dw/@playcanvas/web-components)](https://npmtrends.com/@playcanvas/web-components)
[![License](https://img.shields.io/npm/l/@playcanvas/web-components)](https://github.com/playcanvas/web-components/blob/main/LICENSE)
[![Discord](https://img.shields.io/badge/Discord-5865F2?style=flat&logo=discord&logoColor=white&color=black)](https://discord.gg/RSaMRzg)
[![Reddit](https://img.shields.io/badge/Reddit-FF4500?style=flat&logo=reddit&logoColor=white&color=black)](https://www.reddit.com/r/PlayCanvas)
[![X](https://img.shields.io/badge/X-000000?style=flat&logo=x&logoColor=white&color=black)](https://x.com/intent/follow?screen_name=playcanvas)

| [User Manual](https://developer.playcanvas.com/user-manual/web-components) | [API Reference](https://api.playcanvas.com/web-components) | [Examples](https://playcanvas.github.io/web-components/examples) | [Blog](https://blog.playcanvas.com) | [Forum](https://forum.playcanvas.com) |

PlayCanvas Web Components are standard custom HTML elements (`<pc-*>`) for building interactive 3D web apps on the [PlayCanvas Engine](https://github.com/playcanvas/engine) — from glTF product configurators and 3D Gaussian Splatting viewers to full WebGPU/WebGL2/WebXR scenes, with direct access to the engine API whenever you need it.

<a href="https://playcanvas.github.io/web-components/examples">
  <img width="3840" height="2175" alt="PlayCanvas Web Components examples gallery showing interactive 3D demos" src="https://github.com/user-attachments/assets/a05a6bc5-11a5-43c1-9e24-cee6f5f57e1d" />
</a>

```html
<!-- Size <pc-app> with CSS like <video> (defaults to 300×150) -->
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

## Highlights

- **WebGPU-first** with automatic WebGL2 fallback.
- **3D Gaussian Splatting** (`<pc-gsplat>` for `.sog`, `.ply`, `.lcc2`) with LOD streaming, global splat budgets and WebGPU stochastic alpha.
- **glTF / GLB composition** (`<pc-model>`, `<pc-node>`, `model.hierarchy()`) with built-in meshoptimizer decoding and per-node transform, component and material overrides.
- **DOM-native** — `<pc-app>` sizes with CSS via `ResizeObserver`, and entities dispatch standard bubbling `click` and `pointer*` events.
- **Full PlayCanvas Engine** — PBR materials, HDRI skyboxes/IBL, animation, Ammo.js physics, particles, spatial audio, 2D/3D UI, WebXR and `pc.Script`; reach `.app`, `.entity` and `.component` via `await whenReady(...)`.
- **Framework-agnostic, SSR-safe & headlessly testable** — works in plain HTML, Vite, React, Next.js, Vue or Svelte, and boots headlessly in Node/jsdom via `<pc-app backend="null">`.

Explore live demos in the [examples gallery](https://playcanvas.github.io/web-components/examples) — including [Golden Meadow](https://playcanvas.github.io/web-components/examples/#golden-meadow.html), [Tropical ASMR](https://playcanvas.github.io/web-components/examples/#tropical-asmr.html), [Clock Tower](https://playcanvas.github.io/web-components/examples/#clock-tower.html), [Product Viewer](https://playcanvas.github.io/web-components/examples/#product-viewer.html) and [Splat Streaming](https://playcanvas.github.io/web-components/examples/#splat-streaming.html).

## Getting Started

`playcanvas` is a peer dependency and is never bundled.

**New project** — scaffold a Vite + TypeScript starter:

```bash
npm create playcanvas@latest my-app -- -f web-components
```

**Bundler (Vite, React, Vue, Svelte, Next.js)** — install both packages and import once to register the elements (no import map needed):

```bash
npm install playcanvas @playcanvas/web-components
```

```ts
import '@playcanvas/web-components';
import { whenReady } from '@playcanvas/web-components';

const { app } = await whenReady('pc-app');
```

> In React, `onClick` works with default `picking="auto"`; set `picking="always"` on `<pc-app>` when using delegated pointer handlers such as `onPointerMove`.

**CDN (no install, no build)** — map both packages from jsDelivr:

```html
<script type="importmap">
    {
        "imports": {
            "playcanvas": "https://cdn.jsdelivr.net/npm/playcanvas@latest/build/playcanvas.mjs",
            "@playcanvas/web-components": "https://cdn.jsdelivr.net/npm/@playcanvas/web-components@latest/dist/pwc.min.mjs"
        }
    }
</script>
<script type="module" src="https://cdn.jsdelivr.net/npm/@playcanvas/web-components@latest/dist/pwc.min.mjs"></script>
```

See the [Getting Started Guide](https://developer.playcanvas.com/user-manual/web-components/getting-started/) for complete pages, version pinning, frameworks and bundler setups, and the [API Reference](https://api.playcanvas.com/web-components) for the JavaScript API.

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

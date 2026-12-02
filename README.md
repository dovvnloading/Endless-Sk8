# Endless Sk8


![Endless Sk8 — the extra-wide overhead view of Sunshine Hills](docs/sunshine-hills.jpg)

**Good days roll downhill.**

An endless downhill skating game set in Sunshine Hills, a sunlit miniature neighborhood built from procedural voxel geometry. A distant, high overhead orthographic camera keeps the route and surrounding city in view: pastel homes, tiled roofs, balconies, storefront awnings, flower boxes, trees, bicycles, pocket parks, and a seaside promenade.

The world is rendered in real time with Three.js. The skater, vehicles, ramps, scenery, particles, music, and sound effects are generated in code; the game does not depend on downloaded models, texture packs, or audio files.

## Play

**[Play Endless Sk8 on GitHub Pages](https://dovvnloading.github.io/Endless-Sk8/)**

Press **Space** or select **Let’s roll** to begin. Gravity moves the board downhill automatically. Find a line through traffic, collect sun coins, ride wooden ramps, and land tricks to build your score.

| Action | Keyboard |
| --- | --- |
| Steer left / right | **A / D** or **← / →** |
| Ollie | **Space** |
| Kickflip | Release **Space**, then press it again while airborne |
| Brake | **S** or **↓** |
| Tuck for extra speed | **Shift**, **W**, or **↑** |
| Pause / resume | **P** or **Esc** |
| Restart during a run | **R** |

Ramps launch the skater automatically. Each airtime can earn one kickflip, and a successful landing awards style points. Close calls and coin collections build the combo. Cars and cones cost a heart on contact; three impacts end the run. A short grace period after a hit prevents immediate repeat damage. Sufficient jump height lets the skater clear a vehicle, but a low ollie is not guaranteed to do so.

Touch devices display steering, brake, tuck, and ollie buttons. Release and tap the ollie button again in the air to kickflip. With a standard connected gamepad, use the left stick to steer, the bottom face button to ollie or kickflip, the left trigger to brake, the right trigger to tuck, and the menu/start button to pause. Controller availability depends on the browser's Gamepad API support and the controller's standard mapping.

The main menu and pause menu include device-appropriate control instructions. The pause menu provides resume, settings, controls, restart, and return to the main menu. Settings include camera zoom, picture quality, sound, extra motion, a frame-rate display, and full screen where the browser permits it. Four rider colors are available before dropping in. The opening screen displays your best distance and score. Graphics default to Balanced on desktop and Performance on touch devices unless you have saved another choice.

## Run locally

Use a modern Node.js installation with npm, then run:

```sh
npm install
npm run dev
```

Open the local address printed by Vite. To make and preview a production build:

```sh
npm run build
npm run preview
```

Run the simulation tests with:

```sh
npm test
```

The application uses vanilla JavaScript modules, **Three.js 0.180.0**, and **Vite 6.3.5**. There is no application server, database, account system, or build-time asset download.

## Deploy

GitHub Pages is the project's public launch target: **https://dovvnloading.github.io/Endless-Sk8/**. The [Deploy to GitHub Pages workflow](.github/workflows/pages.yml) tests and builds the game, publishes the compiled `dist/` directory on every push to `main`, and verifies the deployed HTML and assets. It can also be run manually from the Actions tab. In repository Settings → Pages, set the publishing source to **GitHub Actions**.

`npm run build` creates a static application in **`dist/`**. Upload the complete contents of that directory to a static web host, preserving its asset paths. `vite.config.js` sets `base: './'`, so the build supports hosting beneath a directory as well as at a domain root.

Serve the build over HTTP or HTTPS; opening `index.html` directly through a `file://` URL is not the supported way to run browser modules. HTTPS or localhost is preferable for browser features such as gamepads. No private keys or environment variables are required for the game.

## Graphics and performance

A current browser with **WebGL 2** and hardware acceleration is required. The default **Extra wide** camera is intentionally far above the neighborhood; **Wide** brings the view a little closer without switching to a chase camera.

The renderer combines warm directional sunlight, soft shadow maps, hemisphere fill lighting, filmic tone mapping, and a subtle finishing pass. Quality settings trade rendering cost for detail:

| Preset | Rendering behavior |
| --- | --- |
| **Cinematic** | Screen-space ambient occlusion, subtle bloom, highest shadow resolution, and the highest pixel-ratio cap |
| **Balanced** | Bloom and soft shadows with ambient occlusion disabled and a lower pixel-ratio cap |
| **Performance** | Ambient occlusion and bloom disabled, reduced shadow resolution, and a pixel ratio capped at 1 |

Choose Balanced or Performance if the frame-rate display drops or movement feels uneven. Performance varies with the device, display resolution, and browser. The presets preserve the same gameplay and camera choices.

World chunks are generated deterministically and recycled as the skater travels. Static voxel details are merged into shared meshes, vehicle models are cached, and particles use a fixed-capacity instanced system. Traffic and collectible generation keep the active simulation bounded during long runs.

## Sound, preferences, and accessibility

Sound begins only after a play, keyboard, or touch gesture unlocks Web Audio. The procedural soundtrack combines a quiet swung beat, electric-piano chords, bass, and a sparse melody. Rolling wheels and wind respond to speed, while coins, ramps, tricks, landings, and impacts have distinct effects. Muting, pausing, and hiding the tab stop music scheduling; returning to a paused game does not silently restart the run.

The interface supports keyboard navigation, labeled controls, modal focus management, and a live status message for tricks. **Extra motion** controls optional dust, confetti, camera drift, and impact shake. Its initial preference respects `prefers-reduced-motion`; the setting can be changed explicitly. Essential downhill movement remains part of the game.

Personal-best distance, personal-best score, and preferences are saved in this browser's `localStorage`. They are not uploaded or synchronized between devices. If browser storage is unavailable, the game remains playable, but progress and preferences may not persist. Clearing site data resets these records.

## Source layout

| File | Responsibility |
| --- | --- |
| `src/game.js` | Renderer-independent simulation, seeded generation, skating physics, collisions, tricks, scoring, and run states |
| `src/geometry.js` | Shared geometry dimensions, road grade, actor ground heights, ramp deck and clearance contracts |
| `src/world.js` | Recycled voxel neighborhood chunks, buildings, vegetation, street furniture, parks, and waterfront |
| `src/actors.js` | Skater, vehicle variants, wooden ramps, sun coins, and instanced particles |
| `src/mesh.js` | Connected beams and exposed-face voxel column mesh construction |
| `src/scene.js` | Three.js scene, overhead camera, lighting, postprocessing, model animation, and quality presets |
| `src/audio.js` | Gesture-unlocked procedural music, ambience, event sounds, and audio lifecycle |
| `src/main.js` | Input, gamepad and touch support, UI state, modals, settings, and local records |
| `src/style.css` | Responsive interface, menus, HUD, controls, and interaction styling |
| `tests/game.test.js` | Simulation regression tests using Node's built-in test runner |
| `tests/geometry.test.js` | Three.js mesh bounds, raycast alignment, walkable corridors, and world recycling regression tests |
| `index.html` | Application structure and accessible interface controls |
| `vite.config.js` | Development and production configuration, including relative asset paths |

The simulation uses metres and seconds, with **+Z pointing downhill**. Rendering reads public simulation state and consumes emitted events. This separation lets physics and scoring run under Node without a browser or WebGL context.

## Verification

Automated simulation and mesh tests cover:

- Seeded reset and replay consistency, pause/resume behavior, and frozen end-of-run state.
- Ramp ascent, automatic launch, landing rewards, edge-triggered ollies, and one kickflip per airtime.
- Swept coin collection, scoring, combos, collision damage, and invincibility grace.
- Airborne vehicle clearance and single-award near misses.
- Steering boundaries, braking, tuck speed limits, and invalid or stalled frame times.
- Long-run generation over several kilometres, bounded object counts, and available routes through traffic.
- Ramp side-entry and landing continuity, actor grounding, road and ocean raycasts, unobstructed walking corridors, and deterministic block recycling.
- Mesh face winding and degeneracy, canopy hidden-face culling, connected beams, deck-centered flips, and wheel contact under lean.

The Geometry QA workflow runs the tests and production build on pull requests. Its separate Chromium job uploads geometry close-ups and desktop/mobile screenshots as the `geometry-screenshots` artifact. Open `/tests/geometry-preview.html` on the Vite development server to inspect the deterministic diagnostic scene.

For browser verification, check both a wide desktop view and a narrow touch layout, play through ramps and traffic, open and close each modal, switch all quality presets, test mute and pause behavior, and confirm that a finished run updates the saved personal best. Automated simulation tests do not replace visual inspection or a playthrough.

## License

The repository's existing **GNU Affero General Public License, version 3 (AGPLv3)** is preserved in [`LICENSE`](LICENSE). Refer to that file for the project's license terms. Third-party dependencies retain their respective licenses.

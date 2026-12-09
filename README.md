# Endless Sk8


![Golden hour in Sunshine Hills — Cinematic-quality render from the original lighting QA](docs/visual-golden-hour.png)

[View the visual gallery and QA record](docs/QA.md#cinematic-lighting-and-visual-qa--december-4-2026)

**Good days roll downhill.**

An endless downhill skating game set in Sunshine Hills, a miniature neighborhood with changing weather, day and night, and four seasons, built from procedural voxel geometry. A distant, high overhead orthographic camera keeps the route and surrounding city in view: pastel homes, tiled roofs, balconies, storefront awnings, flower boxes, trees, bicycles, pocket parks, and a seaside promenade.

The city uses two prebuilt banks of six recyclable blocks, recombined in sixteen deterministic district tours. The full arrangement sequence repeats after 3,456 metres while only six blocks and twelve city meshes are attached to the scene. Across the two banks, 44 landscape layouts and 12 shoreline destinations add parks, basketball courts, music pavilions, gardens, botanical markets, cafés, bathing pools and other coastal landmarks. Five independently moving boats travel offshore with compact animated wakes and wind- and rain-responsive motion; reduced-motion mode freezes the ambient movement.

Each block also has a seeded street-detail layer: worn asphalt, repaired sidewalk slabs, tactile crossing landings, entrance paths, front and rear planting beds, garden alleys with planted herb beds, service-lane verge furniture, tiled promenade edges, beach umbrellas and board racks, nearshore foam, and a continuous inland ridge trail with seating. Cottage backs and uphill elevations now have windows and downpipes. Six named district mosaics accompany six small park-side landmarks (sundial, sail sculpture, book exchange, outdoor art, pollinator arbor and birdbath), while a second coastal scene adds moored sailing dinghies, oyster rafts, rescue floats, stone islets, breakwater markers and fishing skiffs. Both banks choose different landmark combinations without adding runtime meshes or changing the race. The details share the existing world batches, do not consume the layout RNG, and keep the original road, pedestrian, parked-car and offshore traffic corridors open.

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

Ramps launch the skater automatically. Each airtime can earn one kickflip, and a successful landing awards style points. Close calls and coin collections build the combo. Cars and cones cost a heart on contact; three impacts end the run. A short grace period prevents immediate repeat damage while solid contact still keeps the rider outside obstacles. Bumper impacts slow the rider and side contacts allow sliding away. Sufficient jump height clears a vehicle; descending onto a roof supports the board rather than letting it fall through the cabin.

### Line challenges

The director starts with four of the five opening ground coins, then selects from six rotating lines using the **actual generated road ahead**: Sun trail (coins), Above the road (clean ramp landings), Thread the needle (safe traffic passes and coins), Smooth operator (continuous contact-free distance), Flip & flow (landed kickflips and coins), and The full line (a mixed route). It skips patterns without enough visible opportunities and falls back to clean distance if necessary. Traffic estimates are advisory; drivers remain autonomous. A single lime road ring points to the next useful coin or ramp, never to moving traffic.

The compact HUD tracks each goal independently, distance remaining, next useful action, reward and streak. The multiplier sits beside the score. Portrait phones prioritize score, distance and hearts, with exact coin/speed figures available in Pause. The next line becomes active immediately after a clear or miss; a short result ribbon and optional sound/particles celebrate a clear without obscuring the next target. Safe passes count only after fully clearing a car without contact, and ramp/flip credit requires a clean landing. During Smooth operator, a contact resets the continuous-distance counter, but the rider can still recover before the window closes. Contacts during invulnerability count too.

Each line has a quoted fixed reward, independent of the normal combo. A **gold clear** adds 20% if all goals are finished within the first 75% of the distance window without a solid contact. Consecutive clears add 25% of the base reward per previous clear (maximum 75%); every five successful lines raises the tier (maximum tier four). Missing a line resets the streak without costing a heart. Pausing freezes the progress and result ribbon. Fatal contacts cannot pay line bonuses.

The end screen prioritizes replay and the most meaningful run statistics, separates classic points from line bonuses, and keeps the full personal-record history in an expandable section. The existing classic score record remains comparable; line-inclusive scores are recorded separately. No new assets, input bindings, traffic, or course-generation changes are required.

Touch devices display steering, brake, tuck, and ollie buttons. Release and tap the ollie button again in the air to kickflip. With a standard connected gamepad, use the left stick to steer, the bottom face button to ollie or kickflip, the left trigger to brake, the right trigger to tuck, and the menu/start button to pause. Controller availability depends on the browser's Gamepad API support and the controller's standard mapping.

The main menu and pause menu include device-appropriate control instructions. The pause menu provides resume, settings, controls, restart, and return to the main menu. Settings include camera zoom, picture quality, sound, extra motion, a frame-rate display, and full screen where the browser permits it. Four rider colors are available before dropping in. The opening screen displays your best distance and score. Graphics default to Balanced on desktop and Performance on touch devices unless you have saved another choice.

## Weather, light, and seasons

Open **Ride conditions** using the small season/time control over the game, or from Pause or Settings. Choose one of four immediate presets—**Golden hour**, **Rainy night**, **Autumn cruise**, or **Winter day**—or combine the controls yourself:

| Control | Choices |
| --- | --- |
| Time | Live six-minute day/night cycle, daylight, golden hour, night |
| Weather | Changing skies, clear, rain, snow, coastal fog |
| Season | All seasons, spring, summer, autumn, winter |

The default starts on a clear summer afternoon. Automatic weather fronts vary with the season; seasonal cycling changes every five minutes of active time. Manual Snow remains available in any season. Choices persist in this browser. Pausing or hiding the game freezes the simulation and weather; a deliberate change in the paused conditions panel previews the chosen conditions immediately.

Rain creates wind-blown streaks, road ripples, darker porous surfaces and reflective puddles. Wetness lingers and dries gradually. Winter adds frost and snow to upward surfaces while leaving clearer road tracks; snow accumulates and melts across transitions. Spring petals and autumn leaves drift through the open spaces. Foliage and grass palettes blend smoothly between seasons. Extra motion disables decorative precipitation and drifting particles while retaining the weather's lighting, surface appearance, and grip.

Sunlight shifts direction and color through the day. The fixed Golden hour preset holds at 17:15, keeping warm direct sunlight on the street. Night has cooler ambient light, warm occupied windows, glowing street lamps, ground light pools and vehicle headlights. Light sources have soft, depth-tested halos and restrained diffraction stars. On Balanced and Cinematic, wet roads also carry elongated amber, blue and red light streaks. A small face-shaped fill keeps the rider visible, and gold pickups glow warmly after dark. Brake lights show traffic slowing. Street lighting and weather particles have fixed budgets, and sky reflections are cached rather than regenerated every frame. The soundtrack gains a quiet rain layer; rolling and wind sounds follow the road conditions.

Wet and snowy pavement slightly reduces steering response and braking grip. Traffic leaves more room and slows in poor visibility. The changes remain playable arcade skating rather than a rigid-body vehicle simulator.

## Solid traffic and neighborhood movement

Cars have local autonomous driver AI rather than fixed-lane motion. Each has a deterministic cautious, commuter or assertive driving personality, perceives nearby traffic and the skater, predicts closing gaps in both directions, signals before a manoeuvre, overtakes through the middle only when there is room, and returns to its travel lane. Drivers brake for ramps, cones, oncoming traffic and skaters, reduce speed at marked pedestrian crossings, and leave more space in rain, snow and fog. Steering and lights follow the actual movement; conservative swept two-axis constraints keep vehicle bodies separate during a stalled frame. Generation reserves the full footprint before placing a solid object. Recovery after a hit prevents repeated heart loss without turning obstacles into ghosts.

Neighbors keep world-space positions, walk in a consistent direction on each narrow sidewalk, and match the pace of the person ahead. The dog has separate walking space in front of its owner. Actors recycle outside the visible neighborhood, choosing a clear position rather than stacking onto one another. Full pedestrian, dog and parked-car corridors are checked against actual world geometry; crossing signs sit in the street-furniture strip.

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

The renderer keeps the original voxel silhouettes and overhead camera while giving surfaces a more photographic response to light. Asphalt aggregate, concrete pores, weathered plaster, terracotta, wood grain, cloth, rubber, painted metal, glass, and water use distinct roughness and reflection properties. The detail is generated deterministically in code, filtered with mipmaps, and mapped at a consistent physical scale. Static materials stay attached to the world as blocks recycle; moving actors carry their textures with them.

A generated HDR coastal sky provides roughness-aware reflections and indirect illumination. Warm directional sunlight, cooler sky fill, stable sun shadows, soft wheel contact, subtle aerial haze, and highlight bloom give the blocky surfaces depth. Filtered asphalt mineral flecks, plaster speckle, concrete pores, and polished paint create small changes in roughness instead of noisy geometry. Water ripples and wet-road films catch the light while retaining the original voxel silhouettes.

The optical pass reuses the HDR bloom pyramid for narrow glare streaks, faint dispersed lens reflections, and warm halation around bright sources. These effects follow visible scene highlights and disappear with their sources. Light is combined before one filmic tone-mapping operation. A final coastal color grade adds cool shadows, honey highlights, a soft vignette, and fine luminance-aware photographic grain. The rider, obstacles, and interface stay sharp.

**Lens & film effects** switches the extra optics, grain, vignette, and backlit dust on or off. **Extra motion** independently stops animated grain, dust, water ripples, precipitation, decorative movement and camera shake; static surface detail and lighting remain. Pausing freezes the scene's effect clock. The particle system uses one fixed-capacity point batch and clear road/park/coast corridors.

Quality settings trade rendering cost for detail. All presets retain the surface materials, environment reflections, atmosphere, and gameplay:

| Preset | Rendering behavior |
| --- | --- |
| **Cinematic** | Full-resolution ambient occlusion, bloom and full lens finish, up to 120 backlit motes, up to 4096-pixel sun shadows, and pixel ratio capped at 1.75 |
| **Balanced** | Half-resolution ambient occlusion, bloom and gentler lens finish, up to 64 backlit motes, up to 2048-pixel sun shadows, and pixel ratio capped at 1.3 |
| **Performance** | Ambient occlusion, bloom, lens scattering, backlit motes, and wet-light streaks disabled; source halos and fine grain retained; up to 1024-pixel sun shadows and pixel ratio capped at 1 |

Choose Balanced or Performance if the frame-rate display drops or movement feels uneven. Performance varies with the device, display resolution, and browser. The presets preserve the same gameplay and camera choices.

World chunks are generated deterministically and recycled as the skater travels. Static voxel details are merged into shared meshes, vehicle models are cached, and particles use a fixed-capacity instanced system. Traffic and collectible generation keep the active simulation bounded during long runs.

Material identity is stored per vertex before merging. This preserves the six-block city's twelve mesh batches and one mesh per car while allowing glass, paint, tires, trim, and other surfaces to respond differently within the same draw call. Halos and wet reflections each use one bounded instanced batch; only the existing four nearest street lamps use real point lights. No downloaded texture pack, HDR file, font, or model is required.

## Sound, preferences, and accessibility

Sound begins only after a play, keyboard, or touch gesture unlocks Web Audio. The procedural soundtrack combines a quiet swung beat, electric-piano chords, bass, and a sparse melody. Rolling wheels and wind respond to speed, while coins, ramps, tricks, landings, and impacts have distinct effects. Muting, pausing, and hiding the tab stop music scheduling; returning to a paused game does not silently restart the run.

The interface supports keyboard navigation, labeled controls, modal focus management, and a live status message for tricks. **Extra motion** controls optional dust, confetti, camera drift, and impact shake. Its initial preference respects `prefers-reduced-motion`; the setting can be changed explicitly. Essential downhill movement remains part of the game.

Personal-best distance, personal-best score, and preferences are saved in this browser's `localStorage`. They are not uploaded or synchronized between devices. If browser storage is unavailable, the game remains playable, but progress and preferences may not persist. Clearing site data resets these records.

## Source layout

| File | Responsibility |
| --- | --- |
| `src/game.js` | Renderer-independent simulation, skating physics, swept solid rider contacts, tricks, scoring, and run states |
| `src/collision.js` / `src/traffic.js` | Shared physical envelopes, safe placement, braking, headway and traffic separation |
| `src/environment.js` / `src/weather.js` | Deterministic climate state and fixed-capacity rain, snow, seasonal drift and ripples |
| `src/neighborhood.js` | Pedestrian following, dog spacing and parked-car recycling |
| `src/night-lights.js` | Bounded street illumination, headlight pools and brake lamps |
| `src/geometry.js` | Shared geometry dimensions, road grade, actor ground heights, ramp deck and clearance contracts |
| `src/world.js` | Two prebuilt banks of recycled voxel neighborhoods, 16 mixed district tours, parks and shoreline landmarks |
| `src/harbor.js` | Bounded offshore boat movement, animated wakes, weather-responsive chop and reduced-motion behavior |
| `src/actors.js` | Skater, vehicle variants, wooden ramps, sun coins, and instanced particles |
| `src/mesh.js` | Connected beams and exposed-face voxel column mesh construction |
| `src/scene.js` | Three.js scene, overhead camera, lighting, postprocessing, model animation, and quality presets |
| `src/materials.js` | Seeded surface textures, physical material profiles, triplanar mapping, and batched material attributes |
| `src/lighting.js` | Procedural HDR sky, soft contact texture, sun direction, and graphics quality budgets |
| `src/cinematic.js` | HDR highlight-driven lens optics, film finish, and optical quality budgets |
| `src/atmosphere-fx.js` | Bounded backlit coastal dust and its weather, motion, and quality lifecycle |
| `src/audio.js` | Gesture-unlocked procedural music, ambience, event sounds, and audio lifecycle |
| `src/main.js` | Input, gamepad and touch support, UI state, modals, settings, and local records |
| `src/style.css` | Responsive interface, menus, HUD, controls, and interaction styling |
| `tests/game.test.js` | Simulation regression tests using Node's built-in test runner |
| `tests/geometry.test.js` | Three.js mesh bounds, raycast alignment, walkable corridors, and world recycling regression tests |
| `tests/rendering.test.js` | Surface semantics, material batching, distant recycling, HDR orientation, contact falloff, and quality budgets |
| `tests/cinematic.test.js` / `tests/light-effects.test.js` | Live bloom references, lens/quality transitions, particle/light budgets, distant recycling, and resource disposal |
| `index.html` | Application structure and accessible interface controls |
| `vite.config.js` | Development and production configuration, including relative asset paths |

The simulation uses metres and seconds, with **+Z pointing downhill**. Rendering reads public simulation state and consumes emitted events. This separation lets physics and scoring run under Node without a browser or WebGL context.

## Verification

Automated simulation and mesh tests cover:

- Seeded reset and replay consistency, pause/resume behavior, and frozen end-of-run state.
- Ramp ascent, automatic launch, landing rewards, edge-triggered ollies, and one kickflip per airtime.
- Swept coin collection, scoring, combos, collision damage, and solid separation during invincibility grace.
- Traffic queues, oncoming cars, ramp/cone avoidance, mesh-contained collider envelopes, roof landing, weather grip and several kilometres without solid overlaps.
- Deterministic climate cycles, paused manual previews, gradual drying, seasonal fronts, bounded particles, precipitation clearance and ripple occlusion.
- Pedestrian following distances, dog clearance, complete walking/parking corridors and long-run ambient recycling.
- Airborne vehicle clearance and single-award near misses.
- Steering boundaries, braking, tuck speed limits, and invalid or stalled frame times.
- Long-run generation over several kilometres, bounded object counts, and available routes through traffic.
- Ramp side-entry and landing continuity, actor grounding, road and ocean raycasts, unobstructed walking corridors, and deterministic block recycling.
- Mesh face winding and degeneracy, canopy hidden-face culling, connected beams, deck-centered flips, and wheel contact under lean.

The Geometry QA workflow runs the tests and production build on pull requests. Its parallel Chromium jobs upload geometry close-ups and desktop/mobile screenshots as the `geometry-screenshots-fixtures` and `geometry-screenshots-ui` artifacts. The render checks cover all three quality presets, including night, rain, wet night, winter, autumn, and sunset. They explicitly fail on shader compilation errors and preserve shader diagnostics on failure. They record draw-call, particle and light budgets, compare day/night luminance, verify lens/quality transitions and preference persistence, and exercise desktop/mobile conditions controls and graphics-context-loss recovery. Open `/tests/geometry-preview.html` on the Vite development server to inspect the deterministic diagnostic scene; add `?quality=balanced` or `?quality=high` to inspect those presets. The browser script accepts `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` when using a locally installed Chromium instead of Playwright's bundled browser.

For browser verification, check both a wide desktop view and a narrow touch layout, play through ramps and traffic, open and close each modal, switch all quality presets, test mute and pause behavior, and confirm that a finished run updates the saved personal best. Automated simulation tests do not replace visual inspection or a playthrough.

## License

The repository's existing **GNU Affero General Public License, version 3 (AGPLv3)** is preserved in [`LICENSE`](LICENSE). Refer to that file for the project's license terms. Third-party dependencies retain their respective licenses.

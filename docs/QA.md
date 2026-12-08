# Verification record

## Cinematic lighting and visual QA — December 4, 2026

The original cinematic-lighting work is recorded in [PR #6](https://github.com/dovvnloading/Endless-Sk8/pull/6). It preserves the overhead voxel city and adds a coordinated optical finish: source-driven glare and dispersed lens reflections, warm highlight halation, finer bloom, a subtle coastal grade, luminance-aware film grain, and bounded backlit dust. The existing HDR bloom pyramid supplies the optical pass; no second scene render or downloaded visual assets are required.

Material refinements add filtered mineral flecks to asphalt, small pores and speckles to concrete/plaster, more varied paint and water response, and smoother reflective wet surfaces. Night lamps and headlights gain depth-tested halos and small diffraction stars. Wet roads carry amber, cool-white, and red reflections in a fixed instanced batch. Only the original four nearby street lamps use real point lights.

### Findings and corrections

- **Golden hour was too dark.** The previous 18:00 fixed preset already contained a substantial night contribution. The preset now holds at 17:15, retaining low, warm sunlight and readable buildings without raising nighttime exposure.
- **Night gameplay needed clearer focal points.** The rider has a modest normal-shaped, diffuse-colored night fill, and pickups transition to brighter warm-gold emission. Daytime colors and the existing mesh/draw-call counts are retained.
- **Reduced motion briefly animated the viewport under the menu.** A positive transition duration on every element implicitly transitioned layout properties. Complete transition removal now makes menu and canvas bounds change together. The browser layout assertion remains strict.
- **Fatal-hit records could precede the settled frame.** Game over is now emitted after collision correction, distance, and score have settled. Coin rewards cannot occur after the fatal contact. The regression checks both object ordering cases.
- **A lost graphics context left the animation loop running.** The fatal-error path cancels the scheduled frame, stops audio/input, and focuses the reload action. The browser scenario loses the context during an active ride, verifies the stopped loop, reloads, and starts another ride.
- **Some effect buffers were not explicitly released.** Instanced particle/weather/light meshes now dispose their instance buffers in addition to geometry and materials. Postprocessing cleanup also releases the omitted bloom extraction material. Teardown assertions track the actual disposal events.

The interface uses warmer paper texture, etched sun artwork, a quieter serif accent, tactile controls, and clearer dark HUD/dialog surfaces. The new **Lens & film effects** setting persists separately from **Extra motion**. Performance skips the expensive lens scattering, bloom, ambient occlusion, motes, and wet-light reflection pass; reduced motion freezes the decorative effect clock and removes CSS transitions.

### Verification

- **87 Node tests pass**, including fixed allocation budgets, distant-world recycling, live bloom texture references, quality/lens transitions, motion settings, fatal scoring, and GPU disposal.
- **The production build passes**, and the compiled HTML, JavaScript, CSS, and favicon pass the project-subpath smoke check used for GitHub Pages.
- The first Chromium run passed all scene fixtures and shader diagnostics. Visual inspection found the golden-hour and night-readability issues above; its UI run caught the reduced-motion layout issue.
- [Geometry QA 47348572277](https://github.com/dovvnloading/Endless-Sk8/actions/runs/47348572277) passed the test/build job, all **39 scene captures**, and all **11 UI/recovery captures**. Inspection confirmed the golden-hour refinement, clear small-screen layouts, working touch ollies, and recovery to a playable state.
- The last visual refinement preserves the embossed sun and amber rim within glowing coins. Final source verification **passed all three jobs** in [Geometry QA 47350108488](https://github.com/dovvnloading/Endless-Sk8/actions/runs/47350108488) against `d57707048f1ced0dbc553e4c7a085156493defca`: 87 Node tests, the production build, 39 scene captures with zero shader errors, and 11 UI/recovery captures. The gallery below comes from that run. The subsequent original documentation and screenshot additions left that verified runtime source unchanged. These captures and metrics are historical evidence for the original revision; the later integration with autonomous traffic and expanded city scenery requires its own QA run.

Measured full-frame rendering work, including shadows and postprocessing, stays bounded:

| Tier | Maximum captured draw calls | Maximum visible dust motes | Wet-road light reflections |
| --- | ---: | ---: | --- |
| Performance | 120 | 0 | Disabled |
| Balanced | 249 | 64 | Enabled |
| Cinematic | 249 | 120 | Enabled |

The city remains six recycled blocks and twelve merged world batches. Halo and reflection allocations remain fixed at 144 and 96 instances respectively; these captures used at most 30 halos and 26 reflections. The [complete render-budget report](visual-render-budgets.json) records each fixture. Draw-call counts describe rendering work; physical-device frame rate remains unmeasured.

Browser fixtures exercise Performance, Balanced, and Cinematic across daylight, material close-ups, night streets, rain, rainy night, winter, autumn, golden hour, and a golden-hour street close-up. Geometry views also cover ramps, kickflips, rooftops, waterfronts, and a distant recycled city. The diagnostic page is excluded from the production build.

UI checks cover desktop navigation, modal focus and inert state, preference persistence, pause/resume/restart, climate controls, touch targets, a real touch ollie with landing feedback, compact portrait and landscape layouts, and context-loss recovery. These run in Chromium with software WebGL. They establish correctness and provide reviewable images; they do not establish frame rate on physical phones, Safari compatibility, or physical controller behavior.

### Captured visual gallery

These are actual game captures from the verification workflow. The three scene close-ups use Cinematic quality; the interface smoke capture uses Performance. The close-up cameras are diagnostic fixtures, while normal play retains the overhead camera.

| Golden hour | Rainy night |
| --- | --- |
| ![Warm low sunlight across the street](visual-golden-hour.png) | ![Warm lamps, cool rain, wet reflections, and readable gold pickups](visual-rainy-night.png) |

| Surface detail | Opening menu |
| --- | --- |
| ![Filtered plaster pores, roof wear, and wood grain](visual-material-detail.png) | ![Paper-textured menu and separate unobstructed game viewport](visual-menu.png) |

## Earlier verification history

The sections below record previous passes and their verification limits at the time. The current pass and evidence are above.

## Automated checks

The Vite production build succeeds. All twelve Node simulation tests pass, covering deterministic replay (including impacts), reset, pause/resume, ramp launch and landing, edge-triggered ollies and kickflips, swept coin and traffic collisions, jumping over vehicles, near misses, three-heart game over, steering/speed limits, and a run longer than six kilometres with bounded object counts.

Actor geometry was constructed and checked for finite bounds and ground alignment. City geometry remains pooled in six blocks and twelve merged batches; recycling does not allocate a new neighborhood during play.

## Visual checks

Two actual 1200 × 750 hosted renders were inspected. The first review found pale lighting, repetitive roof silhouettes, large slab-like tree crowns, and too little visible opening traffic. The second implementation reduced exposure and ambient light, refined color grading, rebuilt the crowns from finer irregular voxel clusters, varied roof directions and slate colors, and added rooftop pergolas, produce carts, café parasols, neighbors, a dog, and parked vehicles. Opening traffic is now visible while leaving the initial coin line clear.

The second rendered image confirmed those changes and retained the requested extra-wide overhead camera, a readable central street, visible ramp and coin trail, and unobstructed desktop navigation. The final image is `sunshine-hills.jpg` alongside this document.

## Interactive verification limit

Hands-on browser playtesting was attempted but could not reach the game: the managed local preview relay was unavailable, and the hosted game was created private, requiring a ChatGPT sign-in absent from the test browser. The current code has not been claimed to pass an actual keyboard/touch/controller browser playtest. Public access was requested from the user so that verification can continue without changing the audience unilaterally.

The GitHub pull request remains a draft to make that remaining verification limit explicit. Mobile controls and gamepad input are implemented; physical devices have not been tested in this session.

## Geometry QA follow-up

The geometry follow-up shares the road grade, actor ground planes, ramp footprint, and vertical obstacle clearances between the renderer and simulation. It also exposes the coastline, makes building foundations continuous with the sloped terrain, levels attached facade/roof details, lowers the disconnected roof ridge, and recycles the fallback plane along the endless course.

New regression tests cover the full ramp deck/lip, lateral ramp exits, descending ramp landings, car and cone clearance, finite actor geometry, car ground contact, ramp raycast alignment, and coastline/road seams after block recycling.

The horizontal obstacle hitboxes remain intentionally forgiving. The test suite is runnable with `npm test`; a live WebGL screenshot/playtest and the Three.js-dependent tests still need verification in an environment with the dependencies installed.

## Second geometry QA pass

Executed the original 20 test bodies using the exact Three.js r180 core and BufferGeometryUtils source, with ES module imports adapted to the isolated JavaScript runtime and equivalent basic assertions. All passed. This provides genuine mesh/raycast coverage even though npm installation and a live WebGL browser remain unavailable locally.

The second pass prevents riders from stepping through the side of an elevated ramp, clears street furniture and tree crowns away from the driving and walking corridors, seats tree trunks on planter soil, separates the dog from its owner, and stores all city meshes in block-local coordinates. Pool slots are assigned deterministically so skipping blocks and restarting restore the same neighborhoods.

All 25 test bodies (19 simulation, 6 mesh) passed in the same runtime using Three.js r180, including the new sidewalk-corridor and multi-block-seek regressions. The Geometry QA workflow runs the canonical Node test runner and Vite build on pull requests. A live WebGL screenshot and browser playthrough remain unverified; do not equate headless mesh checks with a rendered visual pass.

## Third geometry QA pass: mesh construction

GitHub Actions run 46866254125 passed the second-pass canonical `npm ci`, `npm test` and Vite build. This pass fixes connected palm beams and trunk caps, unsupported pergola slats, roof-mounted skylights, storefront overlaps, bicycle steering stems, cart wheel placement, and floating or misaligned street props. Tree crowns now emit only exposed column faces instead of overlapping boxes. The rider's shoe and deck pivots are independent; crouching keeps the soles planted and wheel contact is corrected for steering lean. Kickflips use a deck-centered pivot and lift the feet above the rotating board.

Measured using identical six-block initial world seeds and actual Three.js r180 geometry: 283,176 to 278,516 triangles (1.6% reduction), 566,352 to 557,032 vertices, with 12 world batches. New tests check exterior face counts, raycast crossing, beam joint overlap, skater wheel support, crouch and flip transforms, and winding/degeneracy of generated city and actor triangles.

All 30 test bodies passed against Three.js r180 in the adapted runtime. Canonical CI for this commit and rendered WebGL screenshots must still be checked; mesh checks do not prove visual appearance.

## Fourth geometry QA pass: surface budgets and browser fixtures

GitHub Actions run 46868403652 passed the third-pass canonical test and production build. This pass replaces road markings, pavement seams, road flecks, drain markings, petals, and water highlights with slope-aligned two-triangle surfaces instead of twelve-triangle boxes. Distinct decal heights keep paint and grain from sharing a plane. Solid terrain slabs, curb faces and building pads retain their thickness.

The six initial blocks now contain 258,876 triangles and 517,752 vertices in 12 batches, down 7.1% in triangles from the third pass. All 32 test bodies passed in the adapted r180 runtime; budget and decal winding/raycast checks were added.

The workflow also includes a software-WebGL Chromium capture job. The dev-only `tests/geometry-preview.html` fixtures capture the overview, ramp deck, kickflip, roof, waterfront, street and recycled distant world; the same script exercises the desktop and mobile game UI. A nonblank image/color-contrast check catches failed rendering but does not replace a human review of the screenshot artifact. Browser results are pending until GitHub Actions reports a completed run.

CI run 46869158565: the 32 canonical tests and Vite build passed. Chromium installation failed on the then-current Ubuntu 26.04 default runner, before the browser script executed. The capture job now explicitly targets Ubuntu 24.04, supported by Playwright 1.56.1.

## Assembly connectivity QA

An unmerged-primitive audit exposed detached solar-panel mounts and grid lines, roof-access stairwell caps, chalkboard faces/lettering, and lamp pennants. The parts now overlap their intended supports instead of hanging in the air. The geometry sample interface reuses the exact city builders, allowing the regression to inspect 72 building configurations (12 variants, three seeds, two street sides) and 20 prop configurations. The bounding-box connectivity check is conservative: it detects separated assemblies, not all possible triangle intersections.

All 34 test bodies passed against Three.js r180 in the adapted runtime. The six-block city now uses 259,308 triangles and 518,616 vertices, including the newly added solar-panel supports.

## Browser smoke-test follow-up

Run 46869923889 passed all 34 canonical tests, the production build, and all seven deterministic geometry captures. It timed out on the desktop distance HUD. The FPS meter previously reset the very same frame counter used for HUD updates, which starves the display below five frames per reporting window. The independent wall-clock FrameMeter now refreshes telemetry even on very slow software-WebGL frames. New tests cover sub-5-FPS starvation, normal 60 FPS cadence, simulation distance under slow frames, and reset behavior. Both desktop and mobile smoke tests require actual displayed movement; failures now preserve the UI state, browser errors and a screenshot. Canonical CI verification remains required.

## GitHub Pages deployment

The public game is published from the Vite production build, not the source tree. The Pages workflow verifies the built entry point and all linked assets at the deployed project URL, including relative asset URLs and JavaScript/CSS content types. It runs on pushes to main and supports manual redeployment. A successful deployment and live smoke check are required to claim the public site is working.

## Interface and UX pass

Rebuilt the start layout, HUD, settings, pause/result dialogs, and touch controls. The menu and game viewport occupy separate regions; active HUD stats share a single readable strip. Removed the decorative mock map/altitude panel and redundant slogans. The game now has an explicit tuck touch control, device-specific help, independent touch pointer tracking, short jump tap latching, correct native keyboard activation, modal focus/inert handling, pause/settings back navigation, and separate best-score/distance records. The renderer sizes to the actual game container and uses a closer portrait camera. Browser assertions now check responsive bounds, minimum touch targets, HUD overlap, menu clipping, focus restoration, nested pause navigation, rider color persistence, and mobile layouts at 390×844, 320×568 and 844×390. CI results must pass before publishing.

Initial UI CI run 46874624830 passed all 38 tests, Vite build, seven geometry views and eight UI screenshots with the expanded desktop/mobile checks. The actual desktop, mobile, compact-mobile, landscape and settings captures were inspected. A second polish pass removes the awkward headline wrap and clipped decorative footer, keeps compact-screen personal records within the opening panel, tightens portrait camera yaw, zooms short landscape viewports, and prevents gamepad start from accidentally jumping or dismissing menu dialogs.

## Physical voxel material and daylight pass

The rendering pass preserves the existing world topology, camera framing, simulation, collision dimensions, and batching. Fifteen material profiles carry roughness, metalness, grain, and weathering through the existing merged geometry. The six world chunks still contain twelve mesh batches; a vehicle still uses one merged mesh. Actor position, normal, UV, and index arrays were compared with the base implementation and are unchanged.

The generated HDR environment, directional sunlight, sky fill, atmosphere, contact texture, and postprocessing now form a coherent outdoor lighting setup. The SSAO pass explicitly uses orthographic depth reconstruction. Balanced runs AO at half resolution, Cinematic at full resolution, and Performance disables AO and bloom. Transparent contact quads, the player halo, and particles are excluded from the AO normal pass.

All 44 Node tests and the production build passed locally and in the first rendering CI run, [46880359991](https://github.com/dovvnloading/Endless-Sk8/actions/runs/46880359991). Its software-WebGL Chromium job passed shader compilation, all three quality settings, desktop interactions, and the existing mobile/compact/landscape interaction checks. All twenty captures were produced, and the overview, material close-up, roof, ramp, waterfront, opening menu, and mobile gameplay images were visually inspected.

That visual review led to a focused refinement: stronger broad material variation, more natural clay and vegetation colors, distinct grass, softer baked pane highlights, richer reflected cloud structure, and deeper water. Performance captures also exposed diagonal self-shadow bands; shadow bias now scales with map resolution to address that issue while retaining finer contact at Cinematic quality. Current validation and the final captures are linked from [PR #4](https://github.com/dovvnloading/Endless-Sk8/pull/4).

Browser CI checks correctness on a software renderer. It does not establish frame rates on physical phones, tablets, or desktop GPUs. No physical-device performance benchmark or gamepad hardware test is claimed. The procedural textures, HDR source, and quality changes add no network asset dependency.


## Living-world pass — December 2, 2026

Added deterministic weather/time/seasons, wet and snowy material responses, bounded precipitation and night illumination, solid rider contacts, collision-aware traffic, and separated ambient neighbors. Expanded tests use actual model bounds and world raycasts rather than only nominal lane positions. The initial six-block city remains twelve merged meshes (259,440 triangles).

Local verification: the Node suite and Vite production build pass. Traffic stress checks cover multiple seeds over several kilometres, and fixed particle buffers are checked at distant world coordinates. The browser workflow now exercises night, rainy asphalt, winter roofs, autumn foliage, all quality presets, climate controls and paused navigation, while preserving shader diagnostics and render budgets.

The interactive browser available in this editing session has WebGL disabled (context creation reports GL_VENDOR/GL_RENDERER Disabled). The managed local preview relay is also unavailable. These are verification limitations, not a claim that the game fails on a WebGL-capable device. Current shader/visual validation must come from the repository's Geometry QA workflow and its captured images. No physical-device frame-rate or gamepad benchmark is claimed.

[Run 47010292530](https://github.com/dovvnloading/Endless-Sk8/actions/runs/47010292530) passed all 77 Node tests, the production build, shader diagnostics, all three graphics tiers, and desktop/mobile interaction checks. It produced 37 screenshots and a render-budget report. The captured full frames used at most 119 draw calls on Performance and 247 on Balanced/Cinematic; the world remains six blocks and twelve merged batches.

Visual inspection covered night streets, rainy asphalt, snow-covered roofs, autumn foliage, surface close-ups, the opening menu, the conditions dialog and all mobile layouts. It found two refinements beyond the automated pass: the compact portrait conditions card could hide the rider, and the coins needed more night visibility. The follow-up compacts that control on short portrait screens, keeps the dialog footer visible, and raises only the coins' night emission. A rider-clearance check guards the compact layout. Fixture captures and UI interaction checks now run in parallel CI jobs, retaining the same coverage and individual time limits. Final verification is recorded in [PR #5](https://github.com/dovvnloading/Endless-Sk8/pull/5).

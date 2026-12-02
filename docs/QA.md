# Verification record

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

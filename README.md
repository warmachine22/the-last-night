# The Last Night

A single-player, endless WebXR survival game for Quest Browser. The only game mode is Fight in Tight Space. Each run starts in Intake, with the 40 m arena selected by default. The other sizes are 16, 24 and 32 m. A saved size takes precedence after the first launch of version 3.

## A run

Six gates feed the room. A warning sounds three seconds before the walls shift, every 30 seconds. Intake, Furnace, Isolation, Blackout, Surge and The Sump rotate in shuffled sets of six. Each brings its own lighting, fog, wall density, enemy mix and pace. Enemy pressure rises with time and wave number. Holding the last enemy alive eventually brings reinforcements. Clearing a wave gives you 7.5 seconds to collect supplies.

Walk over supplies and upgrades. Equipment needs confirmation. Upgrades stack during the run, then reset. You get one life and a vest absorbs one hit. After death you can inspect the scene, replay the seed or start a new run. Replaying repeats the initial layout and room order. Movement and combat affect later encounters and which tiles are safe to raise.

The top ten times per size are saved in that browser, with kills breaking ties. Clearing site data clears the records. There is no account, online leaderboard, subscription service or server-side storage.

## Quest

Open the HTTPS site in Quest Browser and choose **Enter VR** with both Touch controllers connected. The game uses local-floor tracking. Use a clear play area and stay inside your physical boundary. The arena size describes the virtual space.

| In the headset | Control |
| --- | --- |
| Start or resume | Primary trigger |
| Change size on the title screen | X |
| Comfort settings on the title screen | Y, then X to advance and A to toggle |
| Movement and snap turn | Left and right sticks |
| Flashlight and beam width | Light-hand trigger and X |
| Collect equipment | Primary grip |
| Switch equipment | B |
| View the survival kit | Y |
| Switch between paused panels | B |
| End the run without a score | X on the pause menu |
| After death | Trigger for a new run, grip to replay, A to inspect, Y for home |

Use the flashlight-hand display to check elapsed time, wave, countdown and supplies. The display hides when you lift that hand to eye level. The title screen also has controls, a field guide and settings for desktop and touch.

## Build and host

Use Node.js 20 or later. From the project root run `npm ci`, then `npm run dev` for local development. Run `npm test && npm run build` to verify and produce the static site in `dist/`.

The existing `vercel.json` runs the same checks and publishes `dist/`. GitHub and Vercel need no additional integration, functions, environment variables, LFS, or new Actions jobs for this version. Keep source and baked assets in Git. Leave `dist/`, `node_modules/` and `.vercel/` untracked. A merge to the configured production branch, `main`, triggers the existing deployment. Review the build on a Quest before merging. Hosting usage depends on traffic and the terms of the hosting plan.

The build fingerprints the assets. It serves the entry page without caching, with long-lived caching for each release directory. Assets and the Anton typeface are self-hosted. Its license is in `assets/art/anton-license.txt`.

## Development

- `src/night.js` defines the six conditions, cast and time pressure. Gameplay and reinforcement rules live in `src/simulation.js`.
- `src/arena.js` handles wall formation, connectivity, collision and navigation. `src/presentation.js` manages rendering, lighting, animation playback and level of detail.
- The baked models and textures are checked in. Optional offline regeneration from the repository root uses `node scripts/cast.mjs` for characters and `node scripts/materials.mjs` for surface maps. The latter needs the ImageMagick `convert` executable. Neither script runs on Vercel.
- Append `?perf` to the game URL to view headset frame rate, 95th-percentile frame time, missed frames and active enemy count. The readout appears between gameplay notices and updates about every five seconds.

## Headset release check

1. Confirm both hands track in seated and standing play. Switch handedness, lower the flashlight to read the timer, and pause and resume with Y.
2. Play into multiple room changes. Check the countdown, visibility of enemies under low lighting, positional audio at each gate, and movement around newly raised walls.
3. Check frame pacing at the 18-enemy cap, with overlapping effects and during a shift. The target is 72 Hz, about 13.9 ms per frame. Record the headset model and browser version alongside results.
4. Check that tracking loss or an interrupted session pauses play. Finish a run, inspect the scene, replay the seed and verify that the best time persists after a page reload.

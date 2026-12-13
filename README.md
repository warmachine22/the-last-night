# The Last Night

A single-player, endless survival game built for standing VR on Quest, with a mouse-and-keyboard FPS view on PC. The only game mode is Fight in Tight Space. Each run starts in Intake, with the 40 m arena selected by default. The other sizes are 16, 24 and 32 m. A saved size takes precedence after the first launch of version 3.

## A run

Six gates feed the room. A warning sounds three seconds before the walls shift, every 30 seconds. Intake, Furnace, Isolation, Blackout, Surge and The Sump rotate in shuffled sets of six. Each brings its own lighting, fog, wall density, enemy mix and pace. Enemy pressure rises with time and wave number. Holding the last enemy alive eventually brings reinforcements. Clearing a wave gives you 7.5 seconds to collect supplies.

The ceiling lights are out until the first shift. Later, at most two fixtures can flicker in a room. Blackout stays dark. **Reduced flashes** replaces the flicker with dim, steady light. **Brighter night** lifts shadows without extending the flashlight itself.

Choose **Settings → Starting flashlight** to set the initial optics level for new runs on this browser. For a comparison after death, change **Next run flashlight** and choose **Same seed**. On Quest, press X on the results screen to cycle the level, then grip to replay. The starting level appears in Records under **Light**. Rankings still group runs by arena size.

Listen for the supply chime. If you have no optics at 17 seconds, a blue flashlight pickup appears nearby. Wave rewards include optics until you reach level three. The three blue bars on your VR wrist display track the upgrades. On PC, the HUD shows the current beam range. The beam fades before the distances below, and fog and walls can shorten visibility further.

| Optics | Wide | Focus |
| --- | ---: | ---: |
| 0 (default) | 1.65 m | 2 m |
| 1 | 3.4 m | 4.5 m |
| 2 | 5.8 m | 7.5 m |
| 3 | 9 m | 12 m |

Eight infected share three families. Listen for uneven steps and dragging feet. Hush wears a blindfold and freezes briefly the first time the light catches it on approach. Scuttler runs low and weaves until it commits to a sprint.

Walk over supplies and upgrades. Equipment needs confirmation. Upgrades stack during the run, then reset. You get one life and a vest absorbs one hit. After death you can inspect the scene, replay the seed or start a new run. Replaying repeats the initial layout and room order. Movement and combat affect later encounters and which tiles are safe to raise.

The top ten times per size are saved in that browser, with kills breaking ties. Clearing site data clears the records. There is no account, online leaderboard, subscription service or server-side storage.

## Zombie viewer

Select **Zombie viewer** beside Settings to inspect all eight infected without starting a run. The viewer uses the in-game models, clothing palettes and pose system. It loops each action in place under steady light. Stats show base values. Actual movement and attack timing vary with the wave, room and individual zombie.

- **On screen** use left and right to change zombies, up and down to cycle animations, or pick a move from the list. Drag to turn the model. Use Close-up, Pause and the playback speeds to study a motion. Drag the timeline to pause on a pose. Comma and period step backward and forward by 1/60 of a second. Replay restarts the action. Esc returns to the menu.
- **In standing VR** press B on the title screen to enter or leave. X changes zombies, A changes animations and Y changes outfits. Move the left stick horizontally for zombies or vertically for animations. Move the right stick horizontally to rotate the model or vertically to scrub the animation. The primary trigger pauses playback and the primary grip changes speed.

Each shrieker has a continuous run loop as well as the full burst with its warning and stop. Try **Veil → Run · Rush** for the run alone. For **Hit** and **Fall**, the direction names indicate where the impact came from.

## Standing Quest VR

Open the HTTPS site in Quest Browser and choose **Enter VR** with both Touch controllers connected. Stand up before entering VR. Tracking uses your actual height above the floor, including natural leaning and ducking. Use a clear play area and stay inside your physical boundary. The arena size describes the virtual space.

| In the headset | Control |
| --- | --- |
| Start or resume | Primary trigger |
| Change size on the title screen | X |
| Settings on the title screen | Y to open or return, A to cycle starting flashlight level, X to advance to other settings |
| Movement and snap turn | Left and right sticks |
| Flashlight and beam width | Light-hand trigger and X |
| Collect equipment | Primary grip |
| Switch equipment | B |
| View the survival kit | Y |
| Switch between paused panels | B |
| Leave VR and keep the run paused | Primary grip on the pause menu |
| End the run without a score | X on the pause menu |
| After death | X to change starting light, trigger for a new run, grip to replay, A to inspect, Y for home |

Use the flashlight-hand display to check elapsed time, wave, countdown and supplies. The display hides when you lift that hand to eye level. The title screen also has controls, a field guide and settings for desktop and touch.

## PC

Choose **Play on PC**. The same arena, shift timer, enemies, loot, difficulty and scoring rules apply. Adjust sensitivity, inverted mouse Y and vertical field of view in **Settings → PC controls and view** or from the pause menu.

| On screen | Control |
| --- | --- |
| Move and look | WASD and mouse |
| Walk slowly | Hold Shift |
| Focus the view | Hold right mouse |
| Flashlight and beam width | F and Q |
| Pick up gear | E |
| Cycle equipment | Mouse wheel in either direction, or Tab |
| Choose a slot | 1–5, in pickup order |
| Survival kit | M or I |
| Pause | Esc |

Click **Resume** to capture the mouse again after leaving the tab. If the browser denies mouse capture, drag to look. See **Controls** on the title screen for all input options.

## Switch views during a run

In a browser with an immersive WebXR headset connected, pause the PC game and choose **Continue in VR**. Stand in a clear space, then resume in the headset. To switch back, press Y for the kit, B for the pause menu, then use the primary grip to exit VR. The game stays paused until you choose **Resume**. Exiting through the headset system menu also pauses the run.

Switching views uses the current browser tab. A PC browser and the standalone Quest Browser are separate sessions and do not transfer runs or scores between devices.

## Build and host

Use Node.js 20 or later. From the project root run `npm ci`, then `npm run dev` for local development. Run `npm test && npm run build` to verify and produce the static site in `dist/`.

The existing `vercel.json` runs the same checks and publishes `dist/`. GitHub and Vercel need no additional integration, functions, environment variables, LFS, or new Actions jobs for this version. Keep source and baked assets in Git. Leave `dist/`, `node_modules/` and `.vercel/` untracked. A merge to the configured production branch, `main`, triggers the existing deployment. Review the build on a Quest before merging. Hosting usage depends on traffic and the terms of the hosting plan.

The build fingerprints the assets. It serves the entry page without caching, with long-lived caching for each release directory. Assets and the Anton typeface are self-hosted. Its license is in `assets/art/anton-license.txt`.

## Development

- `src/night.js` defines the six conditions, cast and time pressure. Gameplay and reinforcement rules live in `src/simulation.js`.
- `src/arena.js` handles wall formation, connectivity, collision and navigation. `src/presentation.js` manages rendering, lighting, animation playback and level of detail.
- `src/enemy-rigs.js` builds the 24-joint skeleton from `scripts/bind.json`. Rebuild the characters after changing the bind hierarchy or weights.
- `src/gaits.js` defines the step cycles. `src/actions.js` defines strikes, reactions and falls. Both use the pose solver in `src/kinematics.js`. `src/enemy-motion.js` compiles the clips at load time. The viewer and simulation use the same poses, and nearby rendered characters interpolate between simulation frames.
- The baked models and textures are checked in. Optional offline regeneration from the repository root uses `node scripts/cast.mjs` for characters and `node scripts/materials.mjs` for surface maps. The latter needs the ImageMagick `convert` executable. Neither script runs on Vercel.
- Append `?perf` to the game URL to view headset frame rate, 95th-percentile frame time, missed frames and active enemy count. The readout appears between gameplay notices and updates about every five seconds.

## Headset release check

1. Confirm both controllers track while standing and the camera follows your real height when you duck. Switch handedness, lower the flashlight to read the timer, and pause and resume with Y.
2. Play into multiple room changes. Check the countdown, visibility of enemies under low lighting, positional audio at each gate, and movement around newly raised walls.
3. Check frame pacing at the 18-enemy cap, with overlapping effects and during a shift. The target is 72 Hz, about 13.9 ms per frame. Record the headset model and browser version alongside results.
4. Check that tracking loss or an interrupted session pauses play. Finish a run, inspect the scene, replay the seed and verify that the best time persists after a page reload.
5. In a PC browser with WebXR available, pause, switch to VR, resume, then exit VR. Check position, heading, inventory and timer after each switch. Check mouse capture, field of view and quick slots after returning to PC.

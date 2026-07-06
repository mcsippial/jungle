# Jungle Roam — Pass 1

A pop-art toon jungle you can roam as a hot-magenta tiger. Built with Three.js / WebGL.

**Run it:** open `index.html` in any modern browser — double-click works, no server and no install needed (Three.js is vendored in `vendor/`, all geometry and textures are generated procedurally, zero asset loads).

**Controls:** click to play, then **WASD** move · **mouse** look · **Shift** sprint · **Space** jump · **V** toggles third-/first-person.

**Stubbed for later passes:** the health/hunger meters are display-only (hunger ticks down slowly so you'll see its fade-in; nothing eats or dies), ambient creatures (birds, butterflies) only wander and flee, and there are no missions, no eating, no day/night, and no camera obstruction handling yet.

**Layout:** `index.html` (HUD + overlay) · `game.js` (world, tiger, creatures, controls) · `vendor/three.min.js` (Three.js r158, MIT).

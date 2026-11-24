// Writes the room (patches + furniture volumes) as JSON for the Blender asset scripts.
// Run: node --experimental-strip-types scripts/export-room-json.ts > ../art/room.json
import { FURNITURE_FROM, PATCHES, PROPS, ROOM, UPPER_WALLS, paintHsl } from "../src/game/room.ts";

console.log(
  JSON.stringify(
    {
      room: ROOM,
      furnitureFrom: FURNITURE_FROM,
      upperWalls: UPPER_WALLS.map((w) => ({ ...w, hsl: paintHsl(w.color) })),
      props: PROPS,
      patches: PATCHES.map((p) => ({ ...p, hsl: paintHsl(p.color) })),
    },
    null,
    1,
  ),
);

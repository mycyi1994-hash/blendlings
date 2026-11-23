// Writes the room (patches + furniture volumes) as JSON for the Blender asset scripts.
// Run: node --experimental-strip-types scripts/export-room-json.ts > ../art/room.json
import { PATCHES, PROPS, ROOM, paintHsl } from "../src/game/room.ts";

console.log(
  JSON.stringify(
    {
      room: ROOM,
      props: PROPS,
      patches: PATCHES.map((p) => ({ ...p, hsl: paintHsl(p.color) })),
    },
    null,
    1,
  ),
);

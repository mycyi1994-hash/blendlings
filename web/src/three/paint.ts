// Paint textures shared by room surfaces and Blendlings: the same function draws both, so a match looks like a match.
import * as THREE from "three";
import { paintHsl } from "../game/room.ts";

const PAINT_PX = 512;
type PaintEntry = { canvas: HTMLCanvasElement; color: number; pattern: number; texture: THREE.Texture };
const texCache = new Map<string, PaintEntry>();
// Detail (multiply) and normal maps per pattern, made in Blender (art/surfaces.py). Shared by surfaces and skins.
const detailImages: (HTMLImageElement | null)[] = [null, null, null];
const normalBase: (THREE.Texture | null)[] = [null, null, null];
const normalCache = new Map<string, THREE.Texture>();
const PATTERN_FILES = ["plain", "stripes", "dots"];

function drawPaint(e: PaintEntry) {
  const g = e.canvas.getContext("2d")!;
  const [h, s, l] = paintHsl(e.color);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = `hsl(${h} ${s * 100}% ${l * 100}%)`;
  g.fillRect(0, 0, PAINT_PX, PAINT_PX);
  g.fillStyle = `hsl(${h} ${s * 100}% ${Math.max(0, l - 0.09) * 100}%)`;
  if (e.pattern === 1) for (let x = 0; x < PAINT_PX; x += 128) g.fillRect(x, 0, 56, PAINT_PX);
  if (e.pattern === 2)
    for (let y = 64; y < PAINT_PX + 128; y += 128)
      for (let x = 64; x < PAINT_PX + 128; x += 128)
        for (const [sx, sy] of [[0, 0], [-PAINT_PX, 0], [0, -PAINT_PX], [-PAINT_PX, -PAINT_PX]]) {
          g.beginPath();
          g.arc(x + ((y - 64) / 128) % 2 * 32 + sx, y + sy, 28, 0, Math.PI * 2);
          g.fill();
        }
  const detail = detailImages[e.pattern];
  if (detail) {
    g.globalCompositeOperation = "multiply";
    g.drawImage(detail, 0, 0, PAINT_PX, PAINT_PX);
    g.globalCompositeOperation = "source-over";
  }
  e.texture.needsUpdate = true;
}

/** Paint colour + pattern texture. Patches and Blendlings use the same function, so a match looks like a match. */
export function paintTexture(color: number, pattern: number, repeat = 1): THREE.Texture {
  const key = `${color}:${pattern}:${repeat}`;
  const hit = texCache.get(key);
  if (hit) return hit.texture;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PAINT_PX;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 8;
  const e = { canvas, color, pattern, texture };
  drawPaint(e);
  texCache.set(key, e);
  return texture;
}

export function normalFor(pattern: number, repeat: number): THREE.Texture | null {
  const base = normalBase[pattern];
  if (!base) return null;
  const key = `${pattern}:${repeat}`;
  let t = normalCache.get(key);
  if (!t) {
    t = base.clone();
    t.repeat.set(repeat, repeat);
    t.needsUpdate = true;
    normalCache.set(key, t);
  }
  return t;
}

const surfaceMats = new Set<{ m: THREE.MeshStandardMaterial; pattern: number; repeat: number }>();

export function surfaceMaterial(map: THREE.Texture, pattern = 0, repeat = 1) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0 });
  const n = normalFor(pattern, repeat);
  if (n) {
    m.normalMap = n;
    m.normalScale.set(0.6, 0.6);
  }
  surfaceMats.add({ m, pattern, repeat });
  return m;
}

/** Loads the pattern detail/normal maps and refreshes every surface painted so far. */
export async function loadSurfaceMaps(base: string) {
  const loader = new THREE.TextureLoader();
  await Promise.all(
    PATTERN_FILES.map(async (name, i) => {
      const img = new Image();
      img.src = new URL(`textures/detail-${name}.png`, base).href;
      await img.decode();
      detailImages[i] = img;
      const n = await loader.loadAsync(new URL(`textures/normal-${name}.png`, base).href);
      n.wrapS = n.wrapT = THREE.RepeatWrapping;
      normalBase[i] = n;
    }),
  );
  for (const e of texCache.values()) drawPaint(e);
  for (const s of surfaceMats) {
    const n = normalFor(s.pattern, s.repeat);
    if (n && !s.m.normalMap) {
      s.m.normalMap = n;
      s.m.normalScale.set(0.6, 0.6);
      s.m.needsUpdate = true;
    }
  }
}


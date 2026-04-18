const SCREEN = { width: 576, height: 288 };
const IMAGE = { width: 288, height: 144 };
const UI_SCALE = SCREEN.width / IMAGE.width;
const FOV = Math.PI / 3;
const MOVE_SPEED = 0.28;
const TURN_SPEED = Math.PI / 12;
const MAX_DEPTH = 18;
const BLOCKING_TILES = new Set(["#", "G"]);

const MAP = [
  "################",
  "#..............#",
  "#.######.#####.#",
  "#.#....#.....#.#",
  "#.#.##.#####.#.#",
  "#...##...#...#.#",
  "###.####.#.###.#",
  "#...#....#...#.#",
  "#.###.######.#.#",
  "#.#...#....#.#.#",
  "#.#.###.##.#.#.#",
  "#.#.....##.#...#",
  "#.#####.##.###.#",
  "#.....#....R...#",
  "#.###.######.#G#",
  "################",
];

const TILE_MESSAGES = {
  G: "sealed gate // the lock is silent",
  R: "ember rift // heat without flame",
};

const SPAWN = {
  x: 1.5,
  y: 1.5,
  angle: 0,
};

const state = {
  x: SPAWN.x,
  y: SPAWN.y,
  angle: SPAWN.angle,
  note: "vault zero // cold stone",
  hp: 111,
  sp: 60,
  bridge: null,
  displayReady: false,
  imageUpdateInFlight: false,
  pendingImageBatch: null,
  lastQueuedImageBatch: null,
};

const EVENT_CONTAINER = {
  containerID: 1,
  containerName: "events",
  xPosition: 0,
  yPosition: 0,
  width: SCREEN.width,
  height: SCREEN.height,
  borderWidth: 0,
  borderColor: 0,
  borderRadius: 0,
  paddingLength: 0,
  isEventCapture: 1,
};

const IMAGE_CONTAINERS = [
  { containerID: 2, containerName: "imgtl", xPosition: 0, yPosition: 0, width: IMAGE.width, height: IMAGE.height },
  { containerID: 3, containerName: "imgtr", xPosition: IMAGE.width, yPosition: 0, width: IMAGE.width, height: IMAGE.height },
  { containerID: 4, containerName: "imgbl", xPosition: 0, yPosition: IMAGE.height, width: IMAGE.width, height: IMAGE.height },
  { containerID: 5, containerName: "imgbr", xPosition: IMAGE.width, yPosition: IMAGE.height, width: IMAGE.width, height: IMAGE.height },
];

const previewCanvas = document.querySelector("#preview");
const previewCtx = previewCanvas.getContext("2d", { alpha: false });
previewCtx.imageSmoothingEnabled = false;

const frameCanvas = document.createElement("canvas");
frameCanvas.width = SCREEN.width;
frameCanvas.height = SCREEN.height;
const frameCtx = frameCanvas.getContext("2d", { alpha: false });
frameCtx.imageSmoothingEnabled = false;
const tileCanvases = IMAGE_CONTAINERS.map(() => {
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE.width;
  canvas.height = IMAGE.height;
  return canvas;
});

const textures = buildAssets();
const sprites = collectSprites();
let pendingForwardClick = null;

function log(message) {
  console.log(`[game] ${message}`);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function fract(value) {
  return value - Math.floor(value);
}

function noise(x, y, seed = 0) {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 91.3) * 43758.5453123;
  return fract(value);
}

function cellAt(x, y) {
  const row = MAP[Math.floor(y)];
  if (!row) return "#";
  return row[Math.floor(x)] ?? "#";
}

function isBlocking(x, y) {
  return BLOCKING_TILES.has(cellAt(x, y));
}

function findNearestOpenTile(startX, startY) {
  const originX = Math.floor(startX);
  const originY = Math.floor(startY);

  for (let radius = 0; radius < Math.max(MAP.length, MAP[0]?.length ?? 0); radius += 1) {
    for (let y = originY - radius; y <= originY + radius; y += 1) {
      for (let x = originX - radius; x <= originX + radius; x += 1) {
        if (cellAt(x, y) === ".") {
          return { x: x + 0.5, y: y + 0.5 };
        }
      }
    }
  }

  return { x: 1.5, y: 1.5 };
}

function ensureValidSpawn() {
  if (!isBlocking(state.x, state.y)) return;
  const next = findNearestOpenTile(state.x, state.y);
  state.x = next.x;
  state.y = next.y;
}

function normalizeAngle(angle) {
  const turn = Math.PI * 2;
  let value = angle % turn;
  if (value < 0) value += turn;
  return value;
}

function makeTexture(size, painter) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { alpha: true });
  const image = ctx.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a = 255] = painter(x, y, size);
      const index = (y * size + x) * 4;
      image.data[index] = r;
      image.data[index + 1] = g;
      image.data[index + 2] = b;
      image.data[index + 3] = a;
    }
  }

  ctx.putImageData(image, 0, 0);
  return { canvas, size, data: image.data };
}

function makeSpriteCanvas(kind) {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");

  if (kind === "rift") {
    const floorGlow = ctx.createRadialGradient(16, 24, 2, 16, 24, 14);
    floorGlow.addColorStop(0, "rgba(255, 240, 160, 0.95)");
    floorGlow.addColorStop(0.35, "rgba(255, 110, 0, 0.9)");
    floorGlow.addColorStop(0.75, "rgba(160, 0, 0, 0.55)");
    floorGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = floorGlow;
    ctx.fillRect(0, 10, 32, 22);

    ctx.fillStyle = "rgba(30, 20, 16, 0.9)";
    ctx.beginPath();
    ctx.ellipse(17, 18, 5, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(60, 48, 40, 0.68)";
    ctx.beginPath();
    ctx.ellipse(10, 18, 4, 6, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(15, 15, 15, 0.35)";
    ctx.beginPath();
    ctx.ellipse(20, 10, 5, 8, 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

function sampleTexture(texture, x, y) {
  const size = texture.size;
  const tx = ((Math.floor(x) % size) + size) % size;
  const ty = ((Math.floor(y) % size) + size) % size;
  const index = (ty * size + tx) * 4;
  return [
    texture.data[index],
    texture.data[index + 1],
    texture.data[index + 2],
    texture.data[index + 3],
  ];
}

function applyFog(r, g, b, amount) {
  const fog = clamp(amount, 0, 1);
  const fogColor = [5, 8, 12];
  return [
    Math.round(r + (fogColor[0] - r) * fog),
    Math.round(g + (fogColor[1] - g) * fog),
    Math.round(b + (fogColor[2] - b) * fog),
  ];
}

function buildAssets() {
  const wall = makeTexture(64, (x, y, size) => {
    const brickH = 12;
    const brickW = 18;
    const row = Math.floor(y / brickH);
    const offset = row % 2 === 0 ? 0 : Math.floor(brickW / 2);
    const localX = (x + offset) % brickW;
    const localY = y % brickH;
    const mortar = localX < 2 || localY < 2;

    if (mortar) {
      return [30, 26, 28, 255];
    }

    const cellX = Math.floor((x + offset) / brickW);
    const stone = 74 + noise(cellX, row, 1) * 30 + noise(x, y, 4) * 20;
    const crack = noise(x * 0.35, y * 0.9, 7) > 0.83 ? -18 : 0;
    return [
      clamp(Math.round(stone * 0.9 + crack), 20, 160),
      clamp(Math.round(stone * 0.95 + crack), 20, 170),
      clamp(Math.round(stone * 1.08 + crack + 8), 24, 185),
      255,
    ];
  });

  const floor = makeTexture(64, (x, y) => {
    const tile = 16;
    const seam = x % tile < 2 || y % tile < 2;
    if (seam) {
      return [40, 28, 24, 255];
    }

    const n = 78 + noise(x, y, 11) * 28;
    const stain = noise(Math.floor(x / tile), Math.floor(y / tile), 12) > 0.86 ? 20 : 0;
    return [
      clamp(Math.round(n * 0.8 + stain), 30, 180),
      clamp(Math.round(n * 0.92 + stain), 34, 190),
      clamp(Math.round(n * 1.15 + stain + 8), 40, 210),
      255,
    ];
  });

  const ceiling = makeTexture(64, (x, y) => {
    const tile = 16;
    const seam = x % tile < 2 || y % tile < 2;
    if (seam) {
      return [54, 24, 24, 255];
    }

    const n = 56 + noise(x, y, 20) * 18;
    return [
      clamp(Math.round(n * 0.7), 20, 120),
      clamp(Math.round(n * 0.85), 24, 130),
      clamp(Math.round(n * 1.08 + 16), 30, 150),
      255,
    ];
  });

  const gate = makeTexture(64, (x, y) => {
    const frame = x < 4 || x > 59 || y < 4 || y > 59;
    const bar = x % 10 < 3;
    const cross = y > 16 && y < 21;
    const gear = noise(x, y, 31) > 0.985;

    if (frame) {
      return [60, 34, 24, 255];
    }

    if (bar || cross) {
      const iron = 52 + noise(x, y, 32) * 24;
      return [iron, iron, iron + 10, 255];
    }

    if (gear) {
      return [120, 38, 20, 255];
    }

    const back = 16 + noise(x, y, 33) * 10;
    return [back, back, back + 8, 255];
  });

  return {
    wall,
    floor,
    ceiling,
    gate,
    rift: makeSpriteCanvas("rift"),
  };
}

function collectSprites() {
  const found = [];

  for (let y = 0; y < MAP.length; y += 1) {
    for (let x = 0; x < MAP[y].length; x += 1) {
      const tile = MAP[y][x];
      if (tile === "R") {
        found.push({ x: x + 0.5, y: y + 0.5, kind: "rift", tile });
      }
    }
  }

  return found;
}

function updateNote() {
  const here = cellAt(state.x, state.y);
  if (TILE_MESSAGES[here]) {
    state.note = TILE_MESSAGES[here];
    return;
  }

  const aheadX = state.x + Math.cos(state.angle) * 0.9;
  const aheadY = state.y + Math.sin(state.angle) * 0.9;
  const ahead = cellAt(aheadX, aheadY);
  if (TILE_MESSAGES[ahead]) {
    state.note = TILE_MESSAGES[ahead];
    return;
  }

  state.note = "vault zero // cold stone";
}

function castWallRay(originX, originY, rayDirX, rayDirY) {
  let mapX = Math.floor(originX);
  let mapY = Math.floor(originY);

  const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
  const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);

  let stepX = 0;
  let stepY = 0;
  let sideDistX = 0;
  let sideDistY = 0;

  if (rayDirX < 0) {
    stepX = -1;
    sideDistX = (originX - mapX) * deltaDistX;
  } else {
    stepX = 1;
    sideDistX = (mapX + 1 - originX) * deltaDistX;
  }

  if (rayDirY < 0) {
    stepY = -1;
    sideDistY = (originY - mapY) * deltaDistY;
  } else {
    stepY = 1;
    sideDistY = (mapY + 1 - originY) * deltaDistY;
  }

  let side = 0;
  let tile = "#";
  let hit = false;

  while (!hit) {
    if (sideDistX < sideDistY) {
      sideDistX += deltaDistX;
      mapX += stepX;
      side = 0;
    } else {
      sideDistY += deltaDistY;
      mapY += stepY;
      side = 1;
    }

    tile = cellAt(mapX, mapY);
    if (BLOCKING_TILES.has(tile)) {
      hit = true;
    }
  }

  const distance =
    side === 0
      ? (mapX - originX + (1 - stepX) / 2) / rayDirX
      : (mapY - originY + (1 - stepY) / 2) / rayDirY;

  const wallX =
    side === 0
      ? originY + distance * rayDirY
      : originX + distance * rayDirX;

  return {
    distance: Math.max(distance, 0.0001),
    wallX: wallX - Math.floor(wallX),
    side,
    tile,
  };
}

function renderFloorAndCeiling(dirX, dirY, planeX, planeY) {
  const width = SCREEN.width;
  const height = SCREEN.height;
  const half = Math.floor(height / 2);
  const image = frameCtx.createImageData(width, height);
  const pixels = image.data;

  const rayDirX0 = dirX - planeX;
  const rayDirY0 = dirY - planeY;
  const rayDirX1 = dirX + planeX;
  const rayDirY1 = dirY + planeY;

  for (let y = half; y < height; y += 1) {
    const p = y - half || 1;
    const rowDistance = (0.5 * height) / p;
    const stepX = (rowDistance * (rayDirX1 - rayDirX0)) / width;
    const stepY = (rowDistance * (rayDirY1 - rayDirY0)) / width;
    let floorX = state.x + rowDistance * rayDirX0;
    let floorY = state.y + rowDistance * rayDirY0;

    for (let x = 0; x < width; x += 1) {
      const cellX = Math.floor(floorX);
      const cellY = Math.floor(floorY);
      const tx = Math.floor((floorX - cellX) * textures.floor.size);
      const ty = Math.floor((floorY - cellY) * textures.floor.size);

      let [fr, fg, fb] = sampleTexture(textures.floor, tx, ty);
      let [cr, cg, cb] = sampleTexture(textures.ceiling, tx, ty);

      [fr, fg, fb] = applyFog(fr, fg, fb, (rowDistance - 1.2) / MAX_DEPTH);
      [cr, cg, cb] = applyFog(cr, cg, cb, rowDistance / (MAX_DEPTH * 0.85));

      const floorIndex = (y * width + x) * 4;
      pixels[floorIndex] = fr;
      pixels[floorIndex + 1] = fg;
      pixels[floorIndex + 2] = fb;
      pixels[floorIndex + 3] = 255;

      const ceilingY = height - y - 1;
      const ceilingIndex = (ceilingY * width + x) * 4;
      pixels[ceilingIndex] = cr;
      pixels[ceilingIndex + 1] = cg;
      pixels[ceilingIndex + 2] = cb;
      pixels[ceilingIndex + 3] = 255;

      floorX += stepX;
      floorY += stepY;
    }
  }

  frameCtx.putImageData(image, 0, 0);
}

function renderWalls(dirX, dirY, planeX, planeY) {
  const width = SCREEN.width;
  const height = SCREEN.height;
  const zBuffer = new Float32Array(width);

  for (let x = 0; x < width; x += 1) {
    const cameraX = (2 * x) / width - 1;
    const rayDirX = dirX + planeX * cameraX;
    const rayDirY = dirY + planeY * cameraX;
    const hit = castWallRay(state.x, state.y, rayDirX, rayDirY);

    zBuffer[x] = hit.distance;

    const lineHeight = Math.min(
      height * 2,
      Math.floor(height / Math.max(hit.distance, 0.0001))
    );
    const drawStart = Math.max(0, Math.floor(-lineHeight / 2 + height / 2));
    const drawEnd = Math.min(height - 1, Math.floor(lineHeight / 2 + height / 2));
    const texture = hit.tile === "G" ? textures.gate : textures.wall;

    let texX = Math.floor(hit.wallX * texture.size);
    if ((hit.side === 0 && rayDirX > 0) || (hit.side === 1 && rayDirY < 0)) {
      texX = texture.size - texX - 1;
    }

    frameCtx.drawImage(
      texture.canvas,
      texX,
      0,
      1,
      texture.size,
      x,
      drawStart,
      1,
      drawEnd - drawStart + 1
    );

    const shade = clamp(hit.distance / MAX_DEPTH + hit.side * 0.14, 0, 0.86);
    frameCtx.fillStyle = `rgba(4, 6, 10, ${shade})`;
    frameCtx.fillRect(x, drawStart, 1, drawEnd - drawStart + 1);
  }

  return zBuffer;
}

function renderSprites(zBuffer, dirX, dirY, planeX, planeY) {
  const width = SCREEN.width;
  const height = SCREEN.height;
  const ordered = sprites
    .map((sprite) => ({
      ...sprite,
      distance:
        (state.x - sprite.x) * (state.x - sprite.x) +
        (state.y - sprite.y) * (state.y - sprite.y),
    }))
    .sort((a, b) => b.distance - a.distance);

  for (const sprite of ordered) {
    const relX = sprite.x - state.x;
    const relY = sprite.y - state.y;
    const invDet = 1 / (planeX * dirY - dirX * planeY);
    const transformX = invDet * (dirY * relX - dirX * relY);
    const transformY = invDet * (-planeY * relX + planeX * relY);

    if (transformY <= 0.12) continue;

    const spriteScreenX = Math.floor((width / 2) * (1 + transformX / transformY));
    const spriteHeight = Math.abs(Math.floor(height / transformY));
    const verticalOffset = Math.floor(height * 0.12 / transformY);
    const drawStartY = Math.max(
      0,
      Math.floor(-spriteHeight / 2 + height / 2 + verticalOffset)
    );
    const drawEndY = Math.min(
      height - 1,
      Math.floor(spriteHeight / 2 + height / 2 + verticalOffset)
    );
    const spriteWidth = spriteHeight;
    const drawStartX = Math.max(0, Math.floor(-spriteWidth / 2 + spriteScreenX));
    const drawEndX = Math.min(width - 1, Math.floor(spriteWidth / 2 + spriteScreenX));
    const texture = textures[sprite.kind];

    for (let stripe = drawStartX; stripe <= drawEndX; stripe += 1) {
      const texX = Math.floor(
        ((stripe - (-spriteWidth / 2 + spriteScreenX)) * texture.width) /
          spriteWidth
      );

      if (transformY >= zBuffer[stripe]) continue;

      frameCtx.drawImage(
        texture,
        texX,
        0,
        1,
        texture.height,
        stripe,
        drawStartY,
        1,
        drawEndY - drawStartY + 1
      );

      const fog = clamp((Math.sqrt(sprite.distance) - 1) / MAX_DEPTH, 0, 0.72);
      frameCtx.fillStyle = `rgba(4, 6, 10, ${fog})`;
      frameCtx.fillRect(stripe, drawStartY, 1, drawEndY - drawStartY + 1);
    }
  }
}

function drawBar(x, y, label, value, max, color) {
  const width = 58 * UI_SCALE;
  const height = 6 * UI_SCALE;
  frameCtx.fillStyle = "rgba(0, 0, 0, 0.5)";
  frameCtx.fillRect(x - 2 * UI_SCALE, y - 2 * UI_SCALE, width + 24 * UI_SCALE, height + 4 * UI_SCALE);

  frameCtx.fillStyle = "rgba(30, 30, 30, 0.9)";
  frameCtx.fillRect(x, y, width, height);
  frameCtx.fillStyle = color;
  frameCtx.fillRect(x, y, Math.round((width * value) / max), height);
  frameCtx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  frameCtx.strokeRect(x - 0.5, y - 0.5, width + 1, height + 1);

  frameCtx.fillStyle = "#f5f5f5";
  frameCtx.font = `${6 * UI_SCALE}px monospace`;
  frameCtx.fillText(`${label} ${value}/${max}`, x + 2 * UI_SCALE, y - 9 * UI_SCALE);
}

function drawMiniMap() {
  const tileSize = 6 * UI_SCALE;
  const mapRadius = 4;
  const startX = SCREEN.width - tileSize * (mapRadius * 2 + 1) - 10 * UI_SCALE;
  const startY = 8 * UI_SCALE;

  frameCtx.fillStyle = "rgba(0, 0, 0, 0.48)";
  frameCtx.fillRect(startX - 3 * UI_SCALE, startY - 3 * UI_SCALE, tileSize * 9 + 6 * UI_SCALE, tileSize * 9 + 6 * UI_SCALE);

  for (let my = -mapRadius; my <= mapRadius; my += 1) {
    for (let mx = -mapRadius; mx <= mapRadius; mx += 1) {
      const wx = Math.floor(state.x) + mx;
      const wy = Math.floor(state.y) + my;
      const tile = cellAt(wx, wy);
      const px = startX + (mx + mapRadius) * tileSize;
      const py = startY + (my + mapRadius) * tileSize;

      frameCtx.strokeStyle = "rgba(255, 255, 255, 0.08)";
      frameCtx.strokeRect(px, py, tileSize, tileSize);

      if (tile === "#") {
        frameCtx.fillStyle = "#727f95";
        frameCtx.fillRect(px + 1 * UI_SCALE, py + 1 * UI_SCALE, tileSize - 2 * UI_SCALE, tileSize - 2 * UI_SCALE);
      } else if (tile === "G") {
        frameCtx.fillStyle = "#7a3a26";
        frameCtx.fillRect(px + 1 * UI_SCALE, py + 1 * UI_SCALE, tileSize - 2 * UI_SCALE, tileSize - 2 * UI_SCALE);
      } else if (tile === "R") {
        frameCtx.fillStyle = "#c93318";
        frameCtx.fillRect(px + 2 * UI_SCALE, py + 2 * UI_SCALE, tileSize - 4 * UI_SCALE, tileSize - 4 * UI_SCALE);
      }
    }
  }

  const playerX = startX + mapRadius * tileSize + tileSize / 2;
  const playerY = startY + mapRadius * tileSize + tileSize / 2;
  frameCtx.fillStyle = "#ff4b3a";
  frameCtx.beginPath();
  frameCtx.arc(playerX, playerY, 2 * UI_SCALE, 0, Math.PI * 2);
  frameCtx.fill();

  frameCtx.strokeStyle = "#ff4b3a";
  frameCtx.beginPath();
  frameCtx.moveTo(playerX, playerY);
  frameCtx.lineTo(
    playerX + Math.cos(state.angle) * 5 * UI_SCALE,
    playerY + Math.sin(state.angle) * 5 * UI_SCALE
  );
  frameCtx.stroke();
}

function drawCaption() {
  const text = state.note;
  frameCtx.font = `${7 * UI_SCALE}px monospace`;
  const width = frameCtx.measureText(text).width + 12 * UI_SCALE;
  const x = Math.max(8 * UI_SCALE, (SCREEN.width - width) / 2);
  const y = SCREEN.height - 14 * UI_SCALE;

  frameCtx.fillStyle = "rgba(0, 0, 0, 0.45)";
  frameCtx.fillRect(x, y - 1 * UI_SCALE, width, 10 * UI_SCALE);
  frameCtx.fillStyle = "#efe6cc";
  frameCtx.fillText(text, x + 6 * UI_SCALE, y + 1 * UI_SCALE);
}

function drawVignette() {
  const gradient = frameCtx.createRadialGradient(
    SCREEN.width / 2,
    SCREEN.height / 2,
    SCREEN.height * 0.12,
    SCREEN.width / 2,
    SCREEN.height / 2,
    SCREEN.height * 0.7
  );
  gradient.addColorStop(0, "rgba(0, 0, 0, 0)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0.42)");
  frameCtx.fillStyle = gradient;
  frameCtx.fillRect(0, 0, SCREEN.width, SCREEN.height);
}

function drawHud() {
  drawBar(8 * UI_SCALE, 8 * UI_SCALE, "HP", state.hp, 111, "#da5151");
  drawBar(8 * UI_SCALE, 22 * UI_SCALE, "SP", state.sp, 60, "#6cb7ff");
  drawMiniMap();
  drawCaption();
  drawVignette();
}

function blitPreview() {
  previewCtx.clearRect(0, 0, SCREEN.width, SCREEN.height);
  previewCtx.drawImage(frameCanvas, 0, 0, SCREEN.width, SCREEN.height);
}

async function dataUrlToBytes(dataUrl) {
  const response = await fetch(dataUrl);
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

async function buildImageBatch() {
  return Promise.all(IMAGE_CONTAINERS.map(async (container, index) => {
    const tileCanvas = tileCanvases[index];
    const tileCtx = tileCanvas.getContext("2d", { alpha: false });
    tileCtx.fillStyle = "#000000";
    tileCtx.fillRect(0, 0, IMAGE.width, IMAGE.height);
    tileCtx.drawImage(
      frameCanvas,
      container.xPosition,
      container.yPosition,
      IMAGE.width,
      IMAGE.height,
      0,
      0,
      IMAGE.width,
      IMAGE.height
    );
    return dataUrlToBytes(tileCanvas.toDataURL("image/png"));
  }));
}

function sameBatch(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function queueImageBatch(batch) {
  if (!batch || batch.length !== IMAGE_CONTAINERS.length) return;
  state.pendingImageBatch = batch;
  void flushImageQueue();
}

async function flushImageQueue() {
  if (
    state.imageUpdateInFlight ||
    !state.pendingImageBatch ||
    !state.bridge ||
    !state.displayReady
  ) {
    return;
  }

  const batch = state.pendingImageBatch;
  state.pendingImageBatch = null;
  state.imageUpdateInFlight = true;

  try {
    for (let i = 0; i < IMAGE_CONTAINERS.length; i += 1) {
      const container = IMAGE_CONTAINERS[i];
      const result = await state.bridge.updateImageRawData({
        containerID: container.containerID,
        containerName: container.containerName,
        imageData: batch[i],
      });

      if (result !== 0) {
        log(`image update result: ${container.containerName} ${result}`);
      }
    }
  } catch (error) {
    log(`image update failed: ${error.message}`);
  } finally {
    state.imageUpdateInFlight = false;
    if (state.pendingImageBatch && !sameBatch(state.pendingImageBatch, batch)) {
      void flushImageQueue();
    }
  }
}

function render() {
  updateNote();
  frameCtx.clearRect(0, 0, SCREEN.width, SCREEN.height);

  const dirX = Math.cos(state.angle);
  const dirY = Math.sin(state.angle);
  const planeScale = Math.tan(FOV / 2);
  const planeX = -dirY * planeScale;
  const planeY = dirX * planeScale;

  renderFloorAndCeiling(dirX, dirY, planeX, planeY);
  const zBuffer = renderWalls(dirX, dirY, planeX, planeY);
  renderSprites(zBuffer, dirX, dirY, planeX, planeY);
  drawHud();
  blitPreview();

  if (state.displayReady) {
    void buildImageBatch().then(queueImageBatch).catch((error) => {
      log(`image batch build failed: ${error.message}`);
    });
  }
}

function tryMove(distance) {
  const nx = state.x + Math.cos(state.angle) * distance;
  const ny = state.y + Math.sin(state.angle) * distance;
  const radius = 0.18;

  if (
    !isBlocking(nx + radius, state.y) &&
    !isBlocking(nx - radius, state.y) &&
    !isBlocking(nx, state.y + radius) &&
    !isBlocking(nx, state.y - radius)
  ) {
    state.x = nx;
  }

  if (
    !isBlocking(state.x + radius, ny) &&
    !isBlocking(state.x - radius, ny) &&
    !isBlocking(state.x, ny + radius) &&
    !isBlocking(state.x, ny - radius)
  ) {
    state.y = ny;
  }

  render();
}

function turn(delta) {
  state.angle = normalizeAngle(state.angle + delta);
  render();
}

function handleForwardClick() {
  if (pendingForwardClick) {
    clearTimeout(pendingForwardClick);
  }

  pendingForwardClick = setTimeout(() => {
    pendingForwardClick = null;
    tryMove(MOVE_SPEED);
  }, 220);
}

function handleBackwardDoubleClick() {
  if (pendingForwardClick) {
    clearTimeout(pendingForwardClick);
    pendingForwardClick = null;
  }

  tryMove(-MOVE_SPEED);
}

async function ensureDisplay(bridge) {
  const payload = {
    containerTotalNum: 1 + IMAGE_CONTAINERS.length,
    textObject: [{ ...EVENT_CONTAINER, content: " " }],
    imageObject: IMAGE_CONTAINERS,
  };

  const startResult = await bridge.createStartUpPageContainer(payload);
  if (startResult === 0) {
    state.displayReady = true;
    log("display ready");
    return;
  }

  log(`startup create returned ${startResult}, trying rebuild`);
  state.displayReady = !!(await bridge.rebuildPageContainer(payload));
  log(state.displayReady ? "display rebuilt" : "display rebuild failed");
}

function handleEvenEventFactory(OsEventTypeList) {
  return (event) => {
    const source = event.textEvent || event.sysEvent;
    if (!source) return;

    switch (source.eventType) {
      case OsEventTypeList.DOUBLE_CLICK_EVENT:
        handleBackwardDoubleClick();
        break;
      case OsEventTypeList.SCROLL_TOP_EVENT:
        turn(-TURN_SPEED);
        break;
      case OsEventTypeList.SCROLL_BOTTOM_EVENT:
        turn(TURN_SPEED);
        break;
      case OsEventTypeList.CLICK_EVENT:
      case undefined:
      case null:
        handleForwardClick();
        break;
    }
  };
}

async function initBridge() {
  let sdk;

  ensureValidSpawn();

  try {
    sdk = await import("./sdk.js");
  } catch (error) {
    log(`sdk unavailable: ${error.message}`);
    return;
  }

  const { waitForEvenAppBridge, OsEventTypeList } = sdk;
  if (!waitForEvenAppBridge) return;

  try {
    log("waiting for bridge...");
    state.bridge = await waitForEvenAppBridge();
    log("bridge ready");
  } catch (error) {
    log(`bridge failed: ${error.message}`);
    return;
  }

  await ensureDisplay(state.bridge);
  if (!state.displayReady) return;

  state.bridge.onEvenHubEvent(handleEvenEventFactory(OsEventTypeList));
  render();
}

ensureValidSpawn();
render();
void initBridge();

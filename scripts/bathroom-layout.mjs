// Prints both Bubble Bathroom layouts as JSON for scripts/blender/bathroom.py, so the
// baked light maps always use the same fixture positions as the game.
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, hmr: false },
  appType: 'custom',
});
try {
  const { ARENA_MAPS, getArenaVariants } = await server.ssrLoadModule('/src/arena.ts');
  const { bathroomWindows, furnish, MAT_DYES } = await server.ssrLoadModule('/src/render3d/bathroomLayout.ts');
  const rooms = getArenaVariants(ARENA_MAPS.find((a) => a.bath)).map((arena) => ({
    size: arena.size,
    width: arena.width,
    height: arena.height,
    windows: bathroomWindows(arena),
    mats: arena.bath.mats.map((mat, i) => ({ ...mat, dye: MAT_DYES[i % MAT_DYES.length] })),
    furniture: furnish(arena),
  }));
  console.log(JSON.stringify(rooms));
} finally {
  await server.close();
}

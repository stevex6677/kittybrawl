// Where the trailer's working files live. Everything heavy (tools, clips, renders) stays outside the repo.
//   KB_TMP     work folder, default /private/tmp/kb-trailer
//   KB_CHROME  chrome-headless-shell binary, default: the one trailer/setup.sh put in $KB_TMP/browsers
import path from 'node:path';
import { createRequire } from 'node:module';
export const KB = process.env.KB_TMP ?? '/private/tmp/kb-trailer';
export const TOOLS = path.join(KB, 'tools');
export const FFMPEG = path.join(TOOLS, 'node_modules/ffmpeg-static/ffmpeg');
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(KB, 'browsers');
export const launch = (args) => createRequire(TOOLS + '/')('playwright-core').chromium.launch({ executablePath: process.env.KB_CHROME, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...args] });

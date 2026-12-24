// Real qualifier matches used in the film, filmed in the game's own replay viewer.
//   file   path under tournament/results/s1 (git-ignored; capture.mjs keeps a copy of each filmed match in replays/)
//   from   match second where filming starts; len = film seconds (the final KO's slow motion runs past the recording)
//   cam    limits for the close camera: { ids } only frames these cats (red 0 2 4, blue 1 3 5), { min, max } bound the zoom (1 = whole room)
const R1 = '01-qualifiers/replays/2026-12-24T', R2 = '02-qualifiers-r2/replays/2026-12-24T';
export const SHOTS = {
  hook1: { file: R1 + '08-22-18_living-room_claude-opus-5-6_vs_gemini-carbon_67b76d79.replay.json', from: 6.6, len: 3.4, cam: { max: 0.42 } },
  hook2: { file: R2 + '09-39-27_bedroom_claude-opus-5-5_vs_gemini-carbon_f70bb341.replay.json', from: 9, len: 4, cam: { max: 0.42 } },
  code: { file: R1 + '08-25-33_living-room_gemini-neon_vs_gemini-helium_02e2eca6.replay.json', from: 27.6, len: 4, cam: { max: 0.5 } },
  games: { file: R1 + '08-23-37_treehouse_claude-sonnet-5-6_vs_gemini-neon_d890899e.replay.json', from: 17, len: 4.2, cam: { max: 0.45 } },
  // Opus 5.6 is down to one cat against three, and that cat wins
  onevthree: { file: R2 + '09-41-13_snow-backyard_claude-opus-5-6_vs_gemini-neon_47042682.replay.json', from: 32, len: 6.5 },
  // Helium's last cat knocks out all three of Opus 5.5 within 0.55 s
  triple: { file: R1 + '08-21-48_treehouse_claude-opus-5-5_vs_gemini-helium_ccb52db5.replay.json', from: 24, len: 6 },
  // Carbon wins 0.48 s before the 90 s limit, on 2 and 4 health
  buzzer: { file: R2 + '09-43-57_kitchen_gpt-6-2-sol_vs_gemini-carbon_b127b0fe.replay.json', from: 85, len: 6.5, cam: { ids: [0, 1, 5] } },
  // Last place beats first place
  upset: { file: R1 + '08-24-30_bathroom_deepseek-v4-1-flash_vs_gpt-6-3-astra_f2a735aa.replay.json', from: 24.5, len: 6.5 },
};

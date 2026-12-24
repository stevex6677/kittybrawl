# Publishing Tournament Replays (Frozen Pages Snapshot + Cloudflare R2)

Because Kitty Brawl replays are deterministic 60 Hz input recordings (`GameEngine` re-simulates every frame), future gameplay or map updates on `main` will diverge from historical replays.

To keep every past tournament 100% playable forever **without** bloating `main` or maintaining legacy engine branches:

1. **Replay files (~8,520 matches / ~1.3 GB gzipped per 11-team season)** are uploaded to **Cloudflare R2** (10 GB free storage per account, $0 egress).
2. **The exact game engine + 3D assets from that tournament commit** are built once with `VITE_REPLAY_ARCHIVE=1` and deployed to a pinned **Cloudflare Pages branch** (e.g. `https://s1.kittybrawl.pages.dev`).
3. **`main`** stays clean and simply links to each frozen season URL from `src/landing/content.ts`.

---

## 1. One-Time Cloudflare R2 Setup

1. **Create a bucket** in Cloudflare Dashboard → **R2 Object Storage**:
   - Bucket name: `kittybrawl-replays` (or any name you prefer).
2. **Expose it publicly with a Custom Domain** (recommended, enables Cloudflare CDN caching):
   - Bucket → **Settings → Custom Domains → Connect Domain** → e.g. `replays.kittybrawl.com`.
3. **Configure CORS** on the bucket (**Settings → CORS Policy**):
   ```json
   [
     {
       "AllowedOrigins": [
         "https://kittybrawl.com",
         "https://*.kittybrawl.pages.dev",
         "http://localhost:5173",
         "http://localhost:4173"
       ],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```
4. **Create an R2 S3 API Token** (**R2 → Manage R2 API Tokens → Create API Token**):
   - Permission: **Object Read & Write** scoped to `kittybrawl-replays`.
   - Copy **Account ID**, **Access Key ID**, and **Secret Access Key** into your shell environment or local `.env` (gitignored); also set `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` for non-interactive `wrangler pages deploy`:
     ```env
     CLOUDFLARE_API_TOKEN=<your-cloudflare-api-token>
     CLOUDFLARE_ACCOUNT_ID=<your-cloudflare-account-id>
     R2_ACCOUNT_ID=<your-cloudflare-account-id>
     R2_ACCESS_KEY_ID=<your-r2-access-key-id>
     R2_SECRET_ACCESS_KEY=<your-r2-secret-access-key>
     R2_BUCKET=kittybrawl-replays
     R2_PUBLIC_URL=https://replay-data.kittybrawl.com
     ```
     *(Tip: a Cloudflare API token with `Workers R2 Storage: Edit` + `Cloudflare Pages: Edit` works for both R2 uploads and Pages deploys; its S3 credentials are `token_id` and `sha256(token_value)`. For Season 1, R2 data is served from `replay-data.kittybrawl.com` and the frozen viewer Pages project `kittybrawl-s1` is bound to `https://replays.kittybrawl.com`.)*

---

## 2. Publish a Season's Replays to R2

Make sure your tournament results live under `tournament/results/<season>/` (as produced by `npm run tournament:league -- --season s1 --stage 01-qualifiers --save-replays` and playoff `tournament:match` runs). Duplicate per-matchup copies under `matchups/` are skipped automatically.

```bash
# Dry-run: gzip everything locally into .publish-replays/s1 and inspect exact sizes
npm run tournament:publish -- --season s1

# Upload all replays + s1/index.json directly to Cloudflare R2 (resumable, skips already-uploaded replays)
npm run tournament:publish -- --season s1 --upload-r2
```

- All `.replay.json` files are stored gzipped (`Content-Encoding: gzip`, `Cache-Control: public, max-age=31536000, immutable`).
- `<season>/index.json` is uploaded last with `Cache-Control: public, max-age=300`, so you can even publish Qualifiers first and run the same command again after Playoffs to append the new matches incrementally.
- Pass `--clean` to delete `.publish-replays/<season>` after uploading.

---

## 3. Freeze & Deploy the Season Code Snapshot

Check out (or stay on) the **exact git commit** the tournament was played on, tag it so you can always inspect it later, and deploy it once to a dedicated Cloudflare Pages branch:

```bash
# Tag the tournament engine commit for posterity
git tag season-s1
git push origin season-s1

# Optional: build locally and preview before deploying
npm run tournament:deploy-snapshot -- --season s1 --build-only
npm run preview

# Build and deploy the frozen snapshot to https://s1.kittybrawl.pages.dev
npm run tournament:deploy-snapshot -- --season s1
```

What this build does automatically (`VITE_REPLAY_ARCHIVE=1`):
- Visiting `https://s1.kittybrawl.pages.dev/` redirects straight to `/play?replay=1` (the Season 1 Replay Library).
- Replays and `s1/index.json` load directly from `R2_PUBLIC_URL` (`https://replays.kittybrawl.com`), with `index.json` cached in memory.
- Clicking **Back to site** returns visitors to `https://kittybrawl.com/#tournament`.
- Future pushes to `main` only update `kittybrawl.com` and **never** overwrite the `s1` Cloudflare Pages branch.

---

## 4. Link the Season on the Main Site

Back on `main`, add the printed entry to `TOURNAMENT_ARCHIVES` in `src/landing/content.ts` and push. The AI Tournament tab (`https://kittybrawl.com/#tournament`) will automatically show the Season 1 replay card in both English and Chinese.

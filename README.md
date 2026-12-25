# IslandGuessr

A daily Maldives island silhouette guessing game with an offline island database and interactive map.

## Play locally

Open `index.html` directly, or serve the folder for offline caching and the most consistent browser storage:

```powershell
cd C:\Users\faris\Documents\Sandbox\IslandGuessr
python -m http.server 8000
```

Visit **http://localhost:8000**. No install, build, API keys, external fonts, map tiles, analytics, or runtime dependencies. The Python server is just a local preview, not a deployment requirement.

## Free GitHub Pages hosting

1. Create a **public** repository named `IslandGuessr` on GitHub.
2. Upload the **contents of this folder** to the repository root, including `.github/workflows/pages.yml` and `.nojekyll`. With Git, push to `main`.
3. Open **Settings → Pages → Build and deployment → Source → GitHub Actions**.
4. Open **Actions → Publish IslandGuessr → Run workflow** if the initial push happened before Pages was enabled.
5. The completed deployment provides `https://YOUR-USERNAME.github.io/IslandGuessr/`.

The included workflow checks the game and deploys only the static app files. All asset URLs are relative, so repository subpaths work. Alternatively, choose **Deploy from a branch**, `main`, `/ (root)` in Pages settings. The workflow assumes this folder is the repository root, not a nested folder in another repository.

[GitHub’s Pages setup documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) explains the free public-repository option. No scheduled action or daily backend job is needed.

## Game and data

One daily challenge at midnight Maldives time (UTC+5), unlimited practice, six guesses, three clues and browser-local stats. Completed days before the switch to v2 carry over. The current round restarts under the new schedule. Each cycle shuffles all 1,131 named records once. Keep their order stable or version the schedule and saved games together.

The offline guide includes all 1,560 records in the bundled OneMap snapshot. Search using Latin or Dhivehi names, or regions. Filter by registry category or browse records with no names. [Data notes](data/README.md) describe coverage, limitations and attribution. The game makes no requests to a map provider. Source links need internet access.

Run python tools/build-data.py to rebuild the database locally. Increment the cache version in sw.js when shipping changes. Close old tabs and reopen to activate the new cache.

## Verify

```powershell
node tools/check.cjs
python tools/build-data.py
```

An optional dependency-free Chrome smoke test covers desktop/mobile rendering, search, clues, win/loss, practice isolation, persistence, guide and offline reload:

```powershell
node tools/browser-check.cjs
```

It requires Node 22+ and a local Chrome installation. Screenshots go to ignored `test-artifacts/`. It runs its own temporary preview server and headless browser.

Application code is MIT licensed. Fredoka, Nunito and [Dhivehi Muraka](https://github.com/Viennnaa/dhivehi-muraka) are bundled under the SIL Open Font License in fonts/. The game prefers installed Faruma, MV Waheed or MV Boli for Thaana text. Island data from the Geomatics Department of Ministry of Infrastructure, Housing and Urban Development is covered by the [Data Usage License](https://readme.onemap.mv/pdf/Data%20Usage%20License.pdf).

Interface icons from [Heroicons](https://heroicons.com), 24px outline set, version 2.2.0. The inline SVG sprite in index.html includes the license notices.

## Explore the map

After a round the map zooms out from the answer to numbered misses in guess order. A gold star marks the answer. Choose any stop for the full shoreline, or Maldives for the whole country. In the guide, Explore the Maldives opens a map without game pins. Find on map opens an individual guide entry at its geographic location.

Drag to pan. Use the zoom buttons or focus the map for arrow keys, plus, minus and mouse wheel zoom. The equator and scale bar provide geographic context. The map is bundled for offline use.

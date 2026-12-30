# <img src="public/logo/logo.svg" width="40" alt=""> Eye in orbit

**[eye.tripolilabs.com](https://eye.tripolilabs.com)**

Ten years of Tripoli, Lebanon, seen by free satellites: brown water at the river mouths, fires, night lights, lost green, new land and heat. In Arabic and English. It also suggests where [Atrigrid](https://atrigrid.com)'s next air sensors would tell us the most.

A project by [TripoliLabs](https://tripolilabs.com).

## Run the site

```sh
pnpm install
pnpm dev
```

The results are already in `public/data`, so you don't need to download any satellite data.

| Path | What it is |
|---|---|
| `src/overview.ts` | the first page: everything at a glance, and the downloads |
| `src/main.ts`, `src/view.ts` | the map with its chapters |
| `src/copy.ts` | every word, in both languages |
| `pipeline/` | fetches the pictures and works everything out |
| `scripts/logo.py`, `scripts/pages.py`, `scripts/share.mjs` | draw the logo, write the html files, take the picture used when the link is shared |

## Update the data

```sh
./scripts/update.sh
```

This needs [uv](https://docs.astral.sh/uv/). The first run downloads about 6 GB into `cache/`. After that it only fetches what is new. No accounts or keys.

GitHub does this every day and publishes the site ([publish.yml](.github/workflows/publish.yml)). Every push to `main` goes live too.

## Check it

```sh
uv run pytest                               # the rules and the results
pnpm build && pnpm preview &                # then:
node scripts/try.mjs                        # uses the site like a person would
node scripts/shots.mjs phone,ar-laptop      # takes pictures of it
```

## Use the data

Free to use, no account. Please credit "Eye in orbit, TripoliLabs". The [site](https://eye.tripolilabs.com/#data) has every file as CSV or GeoJSON, and [one zip with all of them](https://eye.tripolilabs.com/data/download/eye-in-orbit.zip). They are also in [public/data/download](public/data/download), with a README that explains each column.

The site itself reads the JSON files in `public/data`. You can too, from any website:

| File | What is in it |
|---|---|
| `sea.json` | every clear day: brown and cloudy water in hectares, their outlines, rain before it |
| `fires.json` | every hot spot since 2012, days per year, smoke direction |
| `flames.json` | small daytime fires, not confirmed |
| `nights.json` | light leaving the city, by month |
| `land.json` | green lost and gained, new land, with outlines |
| `heat.json` | how hot each neighbourhood gets, against the average |
| `spots.json` | suggested places for sensors, and Atrigrid's sensors |

[docs/method.md](docs/method.md) explains how each number is made and what it can't tell you.

## Licence

Code: AGPL-3.0. Contains modified Copernicus Sentinel data. The sensor suggestions use building heights from GlobalBuildingAtlas (CC BY-NC 4.0), so that part is for non-commercial use.

# How it works

Every number on the site comes from [pipeline/analyse.py](../pipeline/analyse.py). This page says the same in words, with the checks we did and what each part can't tell you.

All pictures are placed on one grid of 10 metre squares, 1377 by 1225, over Tripoli, El Mina, Beddaoui and Deir Ammar.

## Where the data comes from

| What | Source | Detail |
|---|---|---|
| Pictures, sea, green, small fires | Copernicus Sentinel-2 L2A, from Earth Search on AWS | 10 to 20 m, every few days, from 2017 |
| Fires | NASA FIRMS yearly files for Lebanon, and NASA GIBS for the current year (VIIRS) | 375 m, a few passes a day, from 2012 |
| Night lights | NASA Black Marble, from NASA GIBS | about 500 m, every third night, from 2012 |
| Heat | Landsat 8 and 9 surface temperature, from Microsoft Planetary Computer | about 100 m, summers |
| Rain and wind | ERA5, from Open-Meteo | hourly |
| Buildings | GlobalBuildingAtlas, through tripolilabs.com | CC BY-NC |

None of them needs an account.

## Sea

Clean sea reflects very little red light, and mud reflects a lot. For each picture we take the red light, remove sun glint (using infrared, which water swallows), and compare it with that same spot on calm summer days.

- **Cloudy water**: clearly more red than normal, and greener than it is blue. The second part leaves out haze and thin smoke.
- **Brown water**: cloudy, and almost as red as it is green.
- Patches under 3 hectares are ignored. They are mostly waves and boats.
- A day only counts if at least 70% of the sea around both river mouths was free of cloud.

Colour can't say what is in the water. Waves, sand and algae cloud it too.

## Fires

The fire satellites report hot spots. We count days, not detections, so one fire seen five times is one day. A second satellite joined in 2018, so each year is counted with one satellite only (Suomi NPP before 2018, NOAA-20 after). Otherwise 2018 would look worse than it was.

Checked: on 10 of 10 days in 2025, the yearly file and the daily tiles gave the same detections.

The area by the sea highway was looked up in detailed pictures (Esri Wayback, photos from 2020, 2024 and 2025). They show scrap yards with black ground. **We don't know what burns there.** A hot spot can be a few hundred metres off.

Smoke direction uses the wind from a weather model with squares of roughly 10 to 25 km. It says which way the air was moving, not what people breathed.

**Small daytime fires** are spots that glow much more in long infrared than in short. The same spot more than three times is a roof or a chimney, and is left out. Only one matched a hot spot seen the same day, which is what chance alone would give. By eye, almost all look like small open fires in fields and along roads. So: likely, not confirmed. Counts per year also depend on how many clear pictures there were.

## Night lights

The average of all squares within 2.6 km of the centre, as a monthly median. The published pictures stop at 38.2 units, so the brightest squares are cut off there and big changes are probably larger than they look.

Suomi NPP stopped in November 2026. NOAA-20 reads about 7% darker, so from then on we use NOAA-20, scaled by the months when both were working. Expect a few percent of error across that change.

## Green and land

How green a spot gets is the best of its four seasonal medians in a year. A year only counts if every season has at least three clear pictures. *Lost* means clearly green in 2018 or 2019 and clearly not in either of the last two years, over at least 0.3 hectares. *New land* was sea in 2017 and isn't now, over at least 2 hectares. Smaller patches in the port turned out to be moored ships.

Checked by eye in December 2026: of the six largest lost patches, five are built on or dug up. One could not be confirmed. The largest new land patch is real.

## Heat

The median of clear summer pictures from the last three years, each compared with the city average of that day. They are taken in the late morning. This is how hot roofs and ground are, not the air, and it says nothing about nights.

## Where to put air sensors

Each built-up place is ranked from 0 to 100 on four things: how much is built around it, surface heat, lack of green within 150 m, and how much burning was seen nearby since 2023. The score is their plain average. The four weigh the same because we have no reason yet to say one matters more. Suggestions are at least 800 m apart.

## Alerts

- **Brown water:** at least 3 hectares on a clear picture. Two to five days a year so far. Clouds hide many days, so silence doesn't mean clean water. It arrives after the satellite's picture is published, not while it happens.
- **Heat:** any hot spot except around the Deir Ammar power plant, where heat is normal. 14 to 46 days a year since 2023. It may be a fire, burning waste or something else hot. This is not a fire alarm: we look once a day, so it can arrive a day late.
- **Heavy rain:** at least 20 mm forecast for tomorrow by [Open-Meteo](https://open-meteo.com), and no such alert in the three days before. About six times a year. Rain is only a hint of brown water: of 13 such days with a clear picture soon after, 5 were clearly cloudy and 2 brown.

## Mistakes we caught

- Six pictures from early 2025 say in their own label that a brightness correction is still needed, when it was already done. Doing it twice made the sea black and 2025 look 12 points greener. The code now checks the numbers instead of trusting the label.
- 2018 first looked half as green because a single winter picture stood in for a whole season.
- Ships that never leave the port were counted as new land.

## Rules we keep

- Never name or accuse anyone from a satellite picture.
- Say what a picture can't show, next to what it does.
- Esri Wayback pictures are used to check, and linked to, but not copied. Their licence doesn't allow it.

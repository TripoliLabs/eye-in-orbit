Eye in orbit: Tripoli, Lebanon, from space
https://eye.tripolilabs.com

Free to use. Please credit "Eye in orbit, TripoliLabs".
Contains modified Copernicus Sentinel data. Fires and night lights: NASA. Heat: USGS and NASA.
sensor-places.csv uses building heights from GlobalBuildingAtlas (CC BY-NC 4.0), so it is for non-commercial use.
How every number is made, and what it can't tell you:
https://github.com/TripoliLabs/eye-in-orbit/blob/main/docs/method.md

sea.csv             Every day when both river mouths were free of cloud. Areas in hectares. cloudy_ha does
                    not include brown_ha. rain_5_days_mm is the rain in the five days before the picture.
sea-outlines.geojson  The outline of that water, on days with enough of it to draw.
fires.csv           Every hot spot seen by two satellites since 2012. power_mw is how strongly it glowed.
                    A place is right to within a few hundred metres. From 2018 there are two satellites,
                    so count days, or one satellite, when you compare years. wind_from is in degrees.
small-fires.csv     Places that glowed like a small open fire by day. Not confirmed by another satellite.
night-lights.csv    Light leaving the city by month, in nW/cm2/sr. at_limit_percent is the share of the
                    city that was brighter than the scale can show.
green.csv           Green share of the land within 4.5 km of the centre, by year.
land.geojson        Green lost, newly green, and sea that became land.
heat.csv            Summer surface heat of each neighbourhood against the city average, in degrees C.
sensor-places.csv   Where another air sensor would tell the most. Each part is a rank from 0 to 100.
pictures.csv        The pictures shown on the site, with links.

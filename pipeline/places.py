"""Named places around Tripoli. Positions from OpenStreetMap (ODbL)."""

NEIGHBOURHOODS = [
    ("mina", "El Mina", "الميناء", 35.8165, 34.4500),
    ("maarad", "Maarad", "المعرض", 35.8270, 34.4385),
    ("tell", "Al-Tall", "التل", 35.8385, 34.4369),
    ("zahrieh", "Zahrieh", "الزاهرية", 35.8439, 34.4390),
    ("old", "Old city", "المدينة القديمة", 35.8440, 34.4340),
    ("tabbaneh", "Bab al-Tabbaneh", "باب التبانة", 35.8508, 34.4442),
    ("mohsen", "Jabal Mohsen", "جبل محسن", 35.8570, 34.4431),
    ("qobbeh", "Qobbeh", "القبة", 35.8563, 34.4355),
    ("samra", "Abou Samra", "أبي سمراء", 35.8437, 34.4228),
    ("beddawi", "Beddaoui", "البداوي", 35.8653, 34.4511),
    ("wadi", "Wadi Nahle", "وادي النحلة", 35.8729, 34.4504),
    ("ramel", "Bab al-Ramel", "باب الرمل", 35.8400, 34.4285),
    ("bahsas", "Bahsas", "البحصاص", 35.8257, 34.4169),
]

RIVER_MOUTHS = {"abu_ali": (35.8420, 34.4600), "bahsas": (35.8204, 34.4180)}

# Hot spots that keep coming back, and how far around them a detection counts (m).
# VIIRS places a hot spot to within a few hundred metres, never to a building.
HOT = {
    "highway": (35.8487, 34.4520, 500),
    "landfill": (35.8395, 34.4555, 500),
    "plant": (35.8940, 34.4650, 1000),
}

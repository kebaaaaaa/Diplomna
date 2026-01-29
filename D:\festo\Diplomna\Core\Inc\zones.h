#ifndef ZONES_H
#define ZONES_H

#include <stdint.h>
#include <stddef.h>

/* Auto-generated from zones.json (GeoJSON Polygon). */
/* Coordinates: x=longitude, y=latitude in microdegrees (deg * 1e6). */

typedef struct { int32_t x; int32_t y; } point_t;
typedef struct { const char *type; const point_t *points; size_t count; } zone_t;

/* ================= ZONE 0 ================= */
/* id: TZwwfMr3O0Ri4lafU3XQi  type: one */

static const point_t zone0_pts[] = {
    {23314137, 42672554},
    {23314159, 42672532},
    {23314232, 42672569},
    {23314210, 42672591},
    {23314137, 42672554}
};

/* ================= ZONE 1 ================= */
/* id: 86gVeCb0_XSUiqCn0Mhw5  type: zero */

static const point_t zone1_pts[] = {
    {23314211, 42672599},
    {23314239, 42672565},
    {23314298, 42672602},
    {23314264, 42672623},
    {23314211, 42672599}
};

/* ================= ZONE 2 ================= */
/* id: KEkWr8KXsmxrFyWPgXU7p  type: one */

static const point_t zone2_pts[] = {
    {23315432, 42673792},
    {23315348, 42673787},
    {23315265, 42673771},
    {23315188, 42673744},
    {23315118, 42673708},
    {23315058, 42673664},
    {23315009, 42673613},
    {23314973, 42673556},
    {23314951, 42673496},
    {23314944, 42673433},
    {23314951, 42673371},
    {23314973, 42673310},
    {23315009, 42673253},
    {23315058, 42673202},
    {23315118, 42673158},
    {23315188, 42673122},
    {23315265, 42673095},
    {23315348, 42673079},
    {23315432, 42673074},
    {23315517, 42673079},
    {23315600, 42673095},
    {23315677, 42673122},
    {23315747, 42673158},
    {23315807, 42673202},
    {23315856, 42673253},
    {23315892, 42673310},
    {23315914, 42673371},
    {23315921, 42673433},
    {23315914, 42673496},
    {23315892, 42673556},
    {23315856, 42673613},
    {23315807, 42673664},
    {23315747, 42673708},
    {23315677, 42673744},
    {23315600, 42673771},
    {23315517, 42673787},
    {23315432, 42673792}
};

/* ================= ZONE 3 ================= */
/* id: orf-I8leSUuEsegfDrbgm  type: one */

static const point_t zone3_pts[] = {
    {23301646, 42696307},
    {23302719, 42696307},
    {23302719, 42695960},
    {23301646, 42695960},
    {23301646, 42696307}
};

static const zone_t ZONES[] = {
    { "one",  zone0_pts, sizeof(zone0_pts)/sizeof(zone0_pts[0]) },
    { "zero",  zone1_pts, sizeof(zone1_pts)/sizeof(zone1_pts[0]) },
    { "one",  zone2_pts, sizeof(zone2_pts)/sizeof(zone2_pts[0]) },
    { "one",  zone3_pts, sizeof(zone3_pts)/sizeof(zone3_pts[0]) }
};

static const size_t ZONE_COUNT = sizeof(ZONES)/sizeof(ZONES[0]);

/* ================= POINT IN POLYGON (Ray Casting) ================= */

static int point_in_polygon(int32_t x, int32_t y, const point_t *poly, size_t n)
{
    int inside = 0;
    for (size_t i = 0, j = n - 1; i < n; j = i++)
    {
        int32_t xi = poly[i].x, yi = poly[i].y;
        int32_t xj = poly[j].x, yj = poly[j].y;

        int intersect = ((yi > y) != (yj > y)) &&
            (x < (int64_t)(xj - xi) * (y - yi) / (yj - yi) + xi);

        if (intersect) inside = !inside;
    }
    return inside;
}

static int find_zone(int32_t lon, int32_t lat)
{
    for (size_t i = 0; i < ZONE_COUNT; i++)
        if (point_in_polygon(lon, lat, ZONES[i].points, ZONES[i].count))
            return (int)i;
    return -1;
}

#endif /* ZONES_H */

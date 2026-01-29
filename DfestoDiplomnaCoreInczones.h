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
/* id: RgTzrnUdyD_vZGeNjw_Wx  type: one */

static const point_t zone2_pts[] = {
    {23315280, 42673394},
    {23315392, 42673571},
    {23315671, 42673445},
    {23315414, 42673303},
    {23315280, 42673394}
};

static const zone_t ZONES[] = {
    { "one",  zone0_pts, sizeof(zone0_pts)/sizeof(zone0_pts[0]) },
    { "zero",  zone1_pts, sizeof(zone1_pts)/sizeof(zone1_pts[0]) },
    { "one",  zone2_pts, sizeof(zone2_pts)/sizeof(zone2_pts[0]) }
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

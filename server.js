import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { fileURLToPath } from "url";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { nanoid } from "nanoid";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 3000;
const dataFile = path.join(__dirname, "zones.json");
const publicDir = path.join(__dirname, "public");

app.use(cors({ origin: true, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: "2mb" }));

// Protect admin.html - must be authenticated (must be before static middleware)
app.get("/admin.html", (req, res) => {
	const provided = req.cookies?.adminToken || req.header("X-Admin-Token") || "";
	const expected = process.env.ADMIN_TOKEN || "";
	if (!expected) {
		return res.status(500).send("ADMIN_TOKEN not configured on server");
	}
	if (provided !== expected) {
		// Redirect to login page with next parameter
		return res.redirect(`/login.html?next=${encodeURIComponent("/admin.html")}`);
	}
	res.sendFile(path.join(publicDir, "admin.html"));
});

// Static file serving - exclude admin.html since it's handled above
const staticMiddleware = express.static(publicDir, { 
	extensions: ["html"],
	index: false
});
app.use((req, res, next) => {
	// Don't serve admin.html via static middleware - it's protected by route handler above
	if (req.path.includes("admin.html") || req.path.endsWith("/admin.html")) {
		return next();
	}
	staticMiddleware(req, res, next);
});

function loadZones() {
	const exists = fs.existsSync(dataFile);
	if (!exists) {
		return { zones: [] };
	}
	const raw = fs.readFileSync(dataFile, "utf8");
	try {
		return JSON.parse(raw);
	} catch (e) {
		console.error("Failed to parse zones.json, starting empty.", e);
		return { zones: [] };
	}
}

function saveZones(zones) {
	const payload = JSON.stringify(zones, null, 2);
	fs.writeFileSync(dataFile, payload, "utf8");
	// Auto-generate zones.h for C code
	generateZonesHeader(zones);
}

function generateZonesHeader(zones) {
	const headerPath = process.env.ZONES_H_PATH;
	
	// Skip generation if ZONES_H_PATH is not set (e.g., on Render)
	if (!headerPath) {
		console.log(`[zones.h] ZONES_H_PATH not set, skipping header generation`);
		return;
	}
	
	console.log(`[zones.h] Starting generation to: ${headerPath}`);
	console.log(`[zones.h] Zones count: ${zones?.zones?.length || 0}`);
	
	try {
		if (!zones || !zones.zones || !Array.isArray(zones.zones)) {
			throw new Error("Invalid zones structure - expected { zones: [...] }");
		}
		
		// Ensure directory exists
		const headerDir = path.dirname(headerPath);
		console.log(`[zones.h] Ensuring directory exists: ${headerDir}`);
		if (!fs.existsSync(headerDir)) {
			fs.mkdirSync(headerDir, { recursive: true });
			console.log(`[zones.h] Created directory: ${headerDir}`);
		}
		let content = `#ifndef ZONES_H
#define ZONES_H

#include <stdint.h>
#include <stddef.h>

/* Auto-generated from zones.json (GeoJSON Polygon). */
/* Coordinates: x=longitude, y=latitude in microdegrees (deg * 1e6). */

typedef struct { int32_t x; int32_t y; } point_t;
typedef struct { const char *type; const point_t *points; size_t count; } zone_t;

`;

		// Generate zone arrays
		zones.zones.forEach((zone, index) => {
			const ring = zone.polygon.coordinates[0];
			content += `/* ================= ZONE ${index} ================= */\n`;
			content += `/* id: ${zone.id}  type: ${zone.type} */\n\n`;
			content += `static const point_t zone${index}_pts[] = {\n`;
			
			ring.forEach((coord, i) => {
				const lng = Math.round(coord[0] * 1e6);
				const lat = Math.round(coord[1] * 1e6);
				const comma = i < ring.length - 1 ? "," : "";
				content += `    {${lng}, ${lat}}${comma}\n`;
			});
			
			content += `};\n\n`;
		});

		// Generate ZONES array
		content += `static const zone_t ZONES[] = {\n`;
		zones.zones.forEach((zone, index) => {
			const comma = index < zones.zones.length - 1 ? "," : "";
			content += `    { "${zone.type}",  zone${index}_pts, sizeof(zone${index}_pts)/sizeof(zone${index}_pts[0]) }${comma}\n`;
		});
		content += `};\n\n`;
		content += `static const size_t ZONE_COUNT = sizeof(ZONES)/sizeof(ZONES[0]);\n\n`;

		// Add point-in-polygon functions
		content += `/* ================= POINT IN POLYGON (Ray Casting) ================= */\n\n`;
		content += `static int point_in_polygon(int32_t x, int32_t y, const point_t *poly, size_t n)\n`;
		content += `{\n`;
		content += `    int inside = 0;\n`;
		content += `    for (size_t i = 0, j = n - 1; i < n; j = i++)\n`;
		content += `    {\n`;
		content += `        int32_t xi = poly[i].x, yi = poly[i].y;\n`;
		content += `        int32_t xj = poly[j].x, yj = poly[j].y;\n\n`;
		content += `        int intersect = ((yi > y) != (yj > y)) &&\n`;
		content += `            (x < (int64_t)(xj - xi) * (y - yi) / (yj - yi) + xi);\n\n`;
		content += `        if (intersect) inside = !inside;\n`;
		content += `    }\n`;
		content += `    return inside;\n`;
		content += `}\n\n`;
		content += `static int find_zone(int32_t lon, int32_t lat)\n`;
		content += `{\n`;
		content += `    for (size_t i = 0; i < ZONE_COUNT; i++)\n`;
		content += `        if (point_in_polygon(lon, lat, ZONES[i].points, ZONES[i].count))\n`;
		content += `            return (int)i;\n`;
		content += `    return -1;\n`;
		content += `}\n\n`;
		content += `#endif /* ZONES_H */\n`;

		console.log(`[zones.h] Writing file...`);
		try {
			fs.writeFileSync(headerPath, content, "utf8");
			console.log(`✓ Generated zones.h at ${headerPath} with ${zones.zones.length} zones`);
			
			// Verify file was written
			if (fs.existsSync(headerPath)) {
				const stats = fs.statSync(headerPath);
				console.log(`✓ File verified: ${stats.size} bytes written`);
			} else {
				console.error(`✗ File was not created at ${headerPath}`);
			}
		} catch (writeError) {
			if (writeError.code === 'EPERM' || writeError.code === 'EBUSY' || writeError.code === 'EACCES') {
				console.error(`✗ Cannot write to ${headerPath} - file is locked or in use`);
				console.error(`  Please close zones.h in STM32CubeIDE (or any other editor) and try again.`);
				console.error(`  You can manually regenerate it by calling: POST /api/admin/regenerate-header`);
			} else {
				throw writeError;
			}
		}
	} catch (error) {
		console.error(`✗ Failed to generate zones.h at ${headerPath}:`, error.message);
		if (error.code !== 'EPERM' && error.code !== 'EBUSY' && error.code !== 'EACCES') {
			console.error(`✗ Error stack:`, error.stack);
		}
		// Don't throw - allow server to continue even if header generation fails
	}
}

let store = loadZones();
// Generate zones.h on startup if zones exist
if (store.zones && store.zones.length > 0) {
	generateZonesHeader(store);
}

function requireAdmin(req, res, next) {
	// Check cookie first, then header (for backward compatibility)
	const provided = req.cookies?.adminToken || req.header("X-Admin-Token") || "";
	const expected = process.env.ADMIN_TOKEN || "";
	if (!expected) {
		return res.status(500).json({ error: "ADMIN_TOKEN not configured on server" });
	}
	if (provided !== expected) {
		return res.status(401).json({ error: "Unauthorized" });
	}
	next();
}

// Return config needed by frontend (no secrets)
app.get("/api/config", (req, res) => {
	res.json({
		googleMapsApiKey: process.env.GMAPS_API_KEY || null
	});
});

// Zones API
app.get("/api/zones", (req, res) => {
	res.json(store);
});

app.post("/api/zones", requireAdmin, (req, res) => {
	const { type, name, polygon } = req.body;
	if (!type || !["one", "zero"].includes(type)) {
		return res.status(400).json({ error: "type must be 'one' or 'zero'" });
	}
	if (!polygon || polygon.type !== "Polygon" || !Array.isArray(polygon.coordinates)) {
		return res.status(400).json({ error: "polygon must be a GeoJSON Polygon" });
	}
	const id = nanoid();
	const zone = { id, type, name: name || "", polygon };
	store.zones.push(zone);
	saveZones(store);
	res.status(201).json(zone);
});

app.put("/api/zones/:id", requireAdmin, (req, res) => {
	const { id } = req.params;
	const idx = store.zones.findIndex((z) => z.id === id);
	if (idx === -1) return res.status(404).json({ error: "Zone not found" });
	const { type, name, polygon } = req.body;
	if (type && !["one", "zero"].includes(type)) {
		return res.status(400).json({ error: "type must be 'one' or 'zero'" });
	}
	if (polygon && (polygon.type !== "Polygon" || !Array.isArray(polygon.coordinates))) {
		return res.status(400).json({ error: "polygon must be a GeoJSON Polygon" });
	}
	const updated = { ...store.zones[idx], ...req.body };
	store.zones[idx] = updated;
	saveZones(store);
	res.json(updated);
});

app.delete("/api/zones/:id", requireAdmin, (req, res) => {
	const { id } = req.params;
	const before = store.zones.length;
	store.zones = store.zones.filter((z) => z.id !== id);
	if (store.zones.length === before) {
		return res.status(404).json({ error: "Zone not found" });
	}
	saveZones(store);
	res.json({ ok: true });
});

// Login endpoint - sets cookie
app.post("/api/admin/login", (req, res) => {
	const { token } = req.body || {};
	const expected = process.env.ADMIN_TOKEN || "";
	if (!expected) {
		return res.status(500).json({ error: "ADMIN_TOKEN not configured on server" });
	}
	if (token !== expected) {
		return res.status(401).json({ error: "Invalid token" });
	}
	// Set HTTP-only cookie (secure in production with HTTPS)
	const cookieOptions = {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
	};
	res.cookie("adminToken", token, cookieOptions);
	res.json({ ok: true });
});

// Logout endpoint - clears cookie
app.post("/api/admin/logout", (req, res) => {
	res.clearCookie("adminToken");
	res.json({ ok: true });
});

// Simple admin token validation
app.get("/api/admin/check", requireAdmin, (req, res) => {
	res.json({ ok: true });
});

// Manually regenerate zones.h (admin only)
app.post("/api/admin/regenerate-header", requireAdmin, (req, res) => {
	try {
		console.log("[API] Manual zones.h regeneration requested");
		generateZonesHeader(store);
		res.json({ ok: true, message: "zones.h regenerated successfully", path: process.env.ZONES_H_PATH || "D:\\festo\\Diplomna\\Core\\Inc\\zones.h" });
	} catch (error) {
		console.error("[API] Error regenerating zones.h:", error);
		res.status(500).json({ error: error.message, stack: error.stack });
	}
});

// Debug endpoint: test coordinates and show zone info
app.get("/api/debug/check", (req, res) => {
	const lat = parseFloat(req.query.lat);
	const lng = parseFloat(req.query.lng);
	
	if (Number.isNaN(lat) || Number.isNaN(lng)) {
		return res.status(400).json({ error: "Provide lat and lng as query parameters" });
	}
	
	const point = { type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] } };
	const results = [];
	
	for (const z of store.zones) {
		const poly = { type: "Feature", geometry: z.polygon };
		const isInside = booleanPointInPolygon(point, poly);
		
		// Calculate approximate center (average of coordinates)
		const coords = z.polygon.coordinates[0];
		const avgLng = coords.reduce((sum, [lng]) => sum + lng, 0) / coords.length;
		const avgLat = coords.reduce((sum, [, lat]) => sum + lat, 0) / coords.length;
		
		// Calculate bounds
		const lngs = coords.map(([lng]) => lng);
		const lats = coords.map(([, lat]) => lat);
		const minLng = Math.min(...lngs);
		const maxLng = Math.max(...lngs);
		const minLat = Math.min(...lats);
		const maxLat = Math.max(...lats);
		
		// Calculate distance from point to center (rough estimate in meters)
		const dLat = (lat - avgLat) * 111320; // meters per degree latitude
		const dLng = (lng - avgLng) * 111320 * Math.cos(avgLat * Math.PI / 180); // meters per degree longitude at this latitude
		const distanceMeters = Math.sqrt(dLat * dLat + dLng * dLng);
		
		results.push({
			zoneId: z.id,
			type: z.type,
			inside: isInside,
			center: {
				lat: avgLat,
				lng: avgLng
			},
			bounds: {
				minLat,
				maxLat,
				minLng,
				maxLng
			},
			pointCount: coords.length,
			distanceFromCenter: Math.round(distanceMeters),
			pointIsInBounds: lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng
		});
	}
	
	res.json({
		testPoint: { lat, lng },
		zones: results,
		summary: {
			totalZones: store.zones.length,
			zonesChecked: results.length,
			insideAny: results.some(r => r.inside)
		}
	});
});

// Point check: returns 1 for 'one' zone, 0 for 'zero' zone, "out of bounds" if none.
app.post("/api/check", (req, res) => {
	const { lat, lng } = req.body || {};
	if (typeof lat !== "number" || typeof lng !== "number") {
		return res.status(400).json({ error: "lat and lng must be numbers" });
	}
	
	// Debug logging
	console.log(`[CHECK] Received point: lat=${lat}, lng=${lng}`);
	console.log(`[CHECK] Total zones: ${store.zones.length}`);
	
	// Turf expects [lng, lat]
	const point = { type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] } };
	
	// Evaluate 'one' zones first
	for (const z of store.zones.filter((z) => z.type === "one")) {
		const poly = { type: "Feature", geometry: z.polygon };
		const isInside = booleanPointInPolygon(point, poly);
		console.log(`[CHECK] Zone ${z.id} (type: ${z.type}): inside=${isInside}`);
		if (isInside) {
			console.log(`[CHECK] ✓ Point is in zone ${z.id} (type: ${z.type})`);
			return res.json({ result: 1, zoneId: z.id, type: z.type });
		}
	}
	for (const z of store.zones.filter((z) => z.type === "zero")) {
		const poly = { type: "Feature", geometry: z.polygon };
		const isInside = booleanPointInPolygon(point, poly);
		console.log(`[CHECK] Zone ${z.id} (type: ${z.type}): inside=${isInside}`);
		if (isInside) {
			console.log(`[CHECK] ✓ Point is in zone ${z.id} (type: ${z.type})`);
			return res.json({ result: 0, zoneId: z.id, type: z.type });
		}
	}
	console.log(`[CHECK] ✗ Point is out of bounds`);
	res.json({ result: "out of bounds" });
});

// Redirect root to login page
app.get("/", (req, res) => {
	res.redirect("/login.html");
});

app.listen(port, () => {
	console.log(`Server running on port ${port}`);
	console.log(`Login page available at /login.html`);
});



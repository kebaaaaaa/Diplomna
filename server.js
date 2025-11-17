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
app.use(express.static(publicDir, { extensions: ["html"] }));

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
}

let store = loadZones();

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

// Point check: returns 1 for 'one' zone, 0 for 'zero' zone, "out of bounds" if none.
app.post("/api/check", (req, res) => {
	const { lat, lng } = req.body || {};
	if (typeof lat !== "number" || typeof lng !== "number") {
		return res.status(400).json({ error: "lat and lng must be numbers" });
	}
	// Turf expects [lng, lat]
	const point = { type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] } };
	// Evaluate 'one' zones first
	for (const z of store.zones.filter((z) => z.type === "one")) {
		const poly = { type: "Feature", geometry: z.polygon };
		if (booleanPointInPolygon(point, poly)) {
			return res.json({ result: 1, zoneId: z.id, type: z.type });
		}
	}
	for (const z of store.zones.filter((z) => z.type === "zero")) {
		const poly = { type: "Feature", geometry: z.polygon };
		if (booleanPointInPolygon(point, poly)) {
			return res.json({ result: 0, zoneId: z.id, type: z.type });
		}
	}
	res.json({ result: "out of bounds" });
});

// Serve root to client map by default
app.get("/", (req, res) => {
	res.sendFile(path.join(publicDir, "client.html"));
});

app.listen(port, () => {
	console.log(`Server running on http://localhost:${port}`);
});



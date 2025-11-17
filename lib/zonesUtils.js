import fs from "fs";
import path from "path";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, "..");

const zonesFile = path.join(rootDir, "zones.json");
const historyFile = path.join(rootDir, "checks.json");

export function loadZones() {
	if (!fs.existsSync(zonesFile)) {
		console.error("zones.json not found. Create zones via the admin UI first.");
		process.exit(1);
	}
	try {
		const raw = fs.readFileSync(zonesFile, "utf8");
		const parsed = JSON.parse(raw);
		if (!parsed || !Array.isArray(parsed.zones)) {
			throw new Error("Invalid zones.json structure");
		}
		return parsed.zones;
	} catch (err) {
		console.error("Failed to parse zones.json:", err.message);
		process.exit(1);
	}
}

export function classifyPoint(lat, lng, zones) {
	const point = { type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] } };
	for (const z of zones.filter((zone) => zone.type === "one")) {
		if (booleanPointInPolygon(point, { type: "Feature", geometry: z.polygon })) {
			return { result: 1, zoneId: z.id, type: z.type };
		}
	}
	for (const z of zones.filter((zone) => zone.type === "zero")) {
		if (booleanPointInPolygon(point, { type: "Feature", geometry: z.polygon })) {
			return { result: 0, zoneId: z.id, type: z.type };
		}
	}
	return { result: "out of bounds" };
}

export function appendHistory(entry) {
	let history = [];
	if (fs.existsSync(historyFile)) {
		try {
			const raw = fs.readFileSync(historyFile, "utf8");
			history = JSON.parse(raw);
			if (!Array.isArray(history)) {
				history = [];
			}
		} catch (err) {
			console.warn("Failed to parse existing checks.json, starting fresh.", err.message);
			history = [];
		}
	}
	history.push(entry);
	fs.writeFileSync(historyFile, JSON.stringify(history, null, 2), "utf8");
}



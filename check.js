#!/usr/bin/env node

/**
 * CLI tool to check if coordinates are within zones (offline)
 * Usage: node check.js <lat> <lng>
 * Example: node check.js 42.6977 23.3219
 *
 * Reads zone definitions from zones.json and writes check history to checks.json
 */

import { loadZones, classifyPoint, appendHistory } from "./lib/zonesUtils.js";

const args = process.argv.slice(2);

if (args.length < 2) {
	console.error("Usage: node check.js <lat> <lng>");
	console.error("Example: node check.js 42.6977 23.3219");
	process.exit(1);
}

const lat = parseFloat(args[0]);
const lng = parseFloat(args[1]);

if (Number.isNaN(lat) || Number.isNaN(lng)) {
	console.error("Error: lat and lng must be valid numbers");
	process.exit(1);
}

const zones = loadZones();
const outcome = classifyPoint(lat, lng, zones);

console.log(outcome.result);

appendHistory({
	timestamp: new Date().toISOString(),
	lat,
	lng,
	...outcome
});

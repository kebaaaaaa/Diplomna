#!/usr/bin/env node

/**
 * Generate random coordinates within the bounding box of all zones
 * and report whether they fall inside zone type 'one', 'zero', or out of bounds.
 *
 * Usage:
 *   node random-checks.js [count] [--log]
 *
 *   count  Number of random samples to generate (default 100)
 *   --log  Append each sample to checks.json (same as check.js)
 */

import { loadZones, classifyPoint, appendHistory } from "./lib/zonesUtils.js";

const args = process.argv.slice(2);
let count = 100;
let logResults = false;

for (const arg of args) {
	if (arg === "--log") {
		logResults = true;
	} else if (!Number.isNaN(Number(arg))) {
		count = parseInt(arg, 10);
	}
}

if (count <= 0) {
	console.error("Count must be a positive integer.");
	process.exit(1);
}

const zones = loadZones();

if (zones.length === 0) {
	console.error("No zones found in zones.json.");
	process.exit(1);
}

function computeBoundingBox(zonesList) {
	let minLat = Infinity;
	let maxLat = -Infinity;
	let minLng = Infinity;
	let maxLng = -Infinity;

	for (const zone of zonesList) {
		const rings = zone.polygon?.coordinates || [];
		for (const ring of rings) {
			for (const [lng, lat] of ring) {
				if (lat < minLat) minLat = lat;
				if (lat > maxLat) maxLat = lat;
				if (lng < minLng) minLng = lng;
				if (lng > maxLng) maxLng = lng;
			}
		}
	}

	if (!isFinite(minLat) || !isFinite(minLng)) {
		throw new Error("Unable to compute bounding box from provided zones.");
	}

	return { minLat, maxLat, minLng, maxLng };
}

const bbox = computeBoundingBox(zones);

function randomBetween(min, max) {
	return min + Math.random() * (max - min);
}

const summary = { ones: 0, zeros: 0, outOfBounds: 0 };

for (let i = 0; i < count; i++) {
	const lat = randomBetween(bbox.minLat, bbox.maxLat);
	const lng = randomBetween(bbox.minLng, bbox.maxLng);
	const outcome = classifyPoint(lat, lng, zones);
	if (outcome.result === 1) {
		summary.ones += 1;
	} else if (outcome.result === 0) {
		summary.zeros += 1;
	} else {
		summary.outOfBounds += 1;
	}

	console.log(`${lat.toFixed(6)}, ${lng.toFixed(6)} -> ${outcome.result}`);

	if (logResults) {
		appendHistory({
			timestamp: new Date().toISOString(),
			lat,
			lng,
			source: "random-checks",
			...outcome
		});
	}
}

console.log("\nSummary:");
console.log(`  Zone 'one' (1): ${summary.ones}`);
console.log(`  Zone 'zero' (0): ${summary.zeros}`);
console.log(`  Out of bounds: ${summary.outOfBounds}`);



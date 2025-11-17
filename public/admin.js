const MAPS_BASE = "https://maps.googleapis.com/maps/api/js";

async function loadGoogleMaps(apiKey, libraries = "") {
	return new Promise((resolve, reject) => {
		const s = document.createElement("script");
		const params = new URLSearchParams({
			key: apiKey,
			libraries
		});
		s.src = `${MAPS_BASE}?${params.toString()}`;
		s.async = true;
		s.defer = true;
		s.onload = () => resolve();
		s.onerror = reject;
		document.head.appendChild(s);
	});
}

async function getApiKey() {
	const res = await fetch("/api/config");
	const json = await res.json();
	return json.googleMapsApiKey;
}

function colorForType(type) {
	return type === "one"
		? { fillColor: "#009688", strokeColor: "#00695C" }
		: { fillColor: "#F44336", strokeColor: "#B71C1C" };
}

function toGeoJsonPolygonFromPath(pathArr) {
	// Ensure the polygon is closed
	const coords = pathArr.map((p) => [p.lng(), p.lat()]);
	const first = coords[0];
	const last = coords[coords.length - 1];
	if (first[0] !== last[0] || first[1] !== last[1]) {
		coords.push(first);
	}
	return {
		type: "Polygon",
		coordinates: [coords]
	};
}

function toPathFromGeoJsonPolygon(polygon) {
	const ring = polygon.coordinates[0];
	// Skip the duplicated last point if closed
	const points = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
		? ring.slice(0, -1)
		: ring;
	return points.map(([lng, lat]) => ({ lat, lng }));
}

function rectangleToPolygon(rectangle) {
	const bounds = rectangle.getBounds();
	const ne = bounds.getNorthEast();
	const sw = bounds.getSouthWest();
	const nw = new google.maps.LatLng(ne.lat(), sw.lng());
	const se = new google.maps.LatLng(sw.lat(), ne.lng());
	const path = [nw, ne, se, sw];
	return toGeoJsonPolygonFromPath(path);
}

function circleToPolygon(circle, numSides = 36) {
	const center = circle.getCenter();
	const radiusMeters = circle.getRadius();
	// Approximate circle into polygon using turf around center
	const centerPoint = turf.point([center.lng(), center.lat()]);
	const options = { steps: numSides, units: "meters" };
	const turfCircle = turf.circle(centerPoint, radiusMeters, options);
	return turfCircle.geometry;
}

function intersectsAny(existingPolygons, candidatePolygon) {
	const candidate = turf.feature(candidatePolygon);
	for (const poly of existingPolygons) {
		const target = turf.feature(poly);
		if (turf.booleanIntersects(candidate, target)) {
			return true;
		}
	}
	return false;
}

function shiftUntilNoOverlap(existingPolygons, polygon, maxSteps = 300, stepMeters = 2) {
	// Move minimally away from the first intersecting polygon along centroid->centroid vector.
	let candidate = polygon;
	if (!intersectsAny(existingPolygons, candidate)) return candidate;

	// Find the first overlapping polygon to compute direction
	const candidateFeat = turf.feature(candidate);
	const candCentroid = turf.centroid(candidateFeat);
	let overlapTarget = null;
	for (const poly of existingPolygons) {
		if (turf.booleanIntersects(candidateFeat, turf.feature(poly))) {
			overlapTarget = poly;
			break;
		}
	}
	// Fallback to radial search if none found (shouldn't happen since we already intersect)
	if (!overlapTarget) overlapTarget = existingPolygons[0];

	const targetCentroid = turf.centroid(turf.feature(overlapTarget));
	const dx = candCentroid.geometry.coordinates[0] - targetCentroid.geometry.coordinates[0];
	const dy = candCentroid.geometry.coordinates[1] - targetCentroid.geometry.coordinates[1];
	// Convert vector to bearing (degrees from north, clockwise). turf.bearing expects [lng, lat].
	let bearing = turf.bearing(targetCentroid, candCentroid);
	// If degenerate (same centroid), just pick an arbitrary direction
	if (!isFinite(bearing)) bearing = 0;

	// Step outward until we clear intersection
	let moved = turf.feature(candidate);
	for (let i = 1; i <= maxSteps; i++) {
		moved = turf.transformTranslate(moved, stepMeters, bearing, { units: "meters" });
		if (!intersectsAny(existingPolygons, moved.geometry)) {
			// Now walk back slightly to be as close as possible
			let back = moved;
			for (let j = 0; j < 5; j++) {
				const test = turf.transformTranslate(back, 0.5, (bearing + 180) % 360, { units: "meters" });
				if (intersectsAny(existingPolygons, test.geometry)) break;
				back = test;
			}
			return back.geometry;
		}
	}
	// If we couldn't separate within maxSteps, return original
	return candidate;
}

async function init() {
	// Check if authenticated via cookie
	const authCheck = await fetch("/api/admin/check", {
		credentials: "include" // Send cookies
	});
	if (!authCheck.ok) {
		const next = encodeURIComponent("/admin.html");
		window.location.href = `/login.html?next=${next}`;
		return;
	}
	const apiKey = await getApiKey();
	if (!apiKey) {
		alert("Missing GMAPS_API_KEY on server. Set it and restart the server.");
		return;
	}
	await loadGoogleMaps(apiKey, "drawing");

	const center = { lat: 42.6977, lng: 23.3219 };
	const map = new google.maps.Map(document.getElementById("map"), {
		center,
		zoom: 12,
		mapTypeControl: true,
		streetViewControl: false
	});

	const drawingManager = new google.maps.drawing.DrawingManager({
		drawingMode: null,
		drawingControl: false,
		polygonOptions: {
			fillColor: "#009688",
			fillOpacity: 0.35,
			strokeColor: "#00695C",
			strokeOpacity: 0.9,
			strokeWeight: 2,
			editable: true
		}
	});
	drawingManager.setMap(map);

	let currentPolygon = null;
	let selectedOverlay = null;
	let existingPolygons = []; // GeoJSON polygons for overlap checks

	function applyTypeStyle(polygon, type) {
		const style = colorForType(type);
		polygon.setOptions({
			fillColor: style.fillColor,
			strokeColor: style.strokeColor
		});
	}

	function clearCurrentPolygon() {
		if (currentPolygon) {
			currentPolygon.setMap(null);
			currentPolygon = null;
		}
	}

	function makeSelectable(polygon, zone) {
		polygon.addListener("click", () => {
			if (selectedOverlay) {
				selectedOverlay.setEditable(false);
			}
			selectedOverlay = polygon;
			polygon.setEditable(true);
			polygon.__zoneId = zone.id;
			polygon.__zoneType = zone.type;
		});
	}

	// Load existing zones
	const zonesRes = await fetch("/api/zones");
	const { zones } = await zonesRes.json();
	for (const z of zones) {
		const style = colorForType(z.type);
		const paths = z.polygon.coordinates[0].map(([lng, lat]) => ({ lat, lng }));
		const poly = new google.maps.Polygon({
			map,
			paths,
			fillColor: style.fillColor,
			fillOpacity: 0.35,
			strokeColor: style.strokeColor,
			strokeOpacity: 0.9,
			strokeWeight: 2,
			editable: false
		});
		makeSelectable(poly, z);
		existingPolygons.push(z.polygon);
	}

	// UI controls
	const zoneTypeEl = document.getElementById("zoneType");
	const drawBtn = document.getElementById("drawPolyBtn");
	const drawRectBtn = document.getElementById("drawRectBtn");
	const drawCircleBtn = document.getElementById("drawCircleBtn");
	const cancelBtn = document.getElementById("cancelDrawBtn");
	const saveBtn = document.getElementById("savePolyBtn");
	const deleteBtn = document.getElementById("deleteSelectedBtn");
	const adminTokenEl = document.getElementById("adminToken");
	// Hide token input since we use cookies now
	if (adminTokenEl) {
		adminTokenEl.style.display = "none";
		const label = adminTokenEl.previousElementSibling;
		if (label && label.tagName === "LABEL") {
			label.style.display = "none";
		}
	}

	drawBtn.addEventListener("click", () => {
		clearCurrentPolygon();
		drawingManager.setDrawingMode(google.maps.drawing.OverlayType.POLYGON);
	});
	drawRectBtn.addEventListener("click", () => {
		clearCurrentPolygon();
		drawingManager.setDrawingMode(google.maps.drawing.OverlayType.RECTANGLE);
	});
	drawCircleBtn.addEventListener("click", () => {
		clearCurrentPolygon();
		drawingManager.setDrawingMode(google.maps.drawing.OverlayType.CIRCLE);
	});

	cancelBtn.addEventListener("click", () => {
		drawingManager.setDrawingMode(null);
		clearCurrentPolygon();
	});

	google.maps.event.addListener(drawingManager, "overlaycomplete", (event) => {
		drawingManager.setDrawingMode(null);
		let polygonGeo = null;
		let overlay = null;
		if (event.type === google.maps.drawing.OverlayType.POLYGON) {
			overlay = event.overlay;
			polygonGeo = toGeoJsonPolygonFromPath(overlay.getPath().getArray());
		} else if (event.type === google.maps.drawing.OverlayType.RECTANGLE) {
			overlay = event.overlay;
			polygonGeo = rectangleToPolygon(overlay);
			overlay.setMap(null);
			const paths = toPathFromGeoJsonPolygon(polygonGeo);
			overlay = new google.maps.Polygon({ map, paths, editable: true });
		} else if (event.type === google.maps.drawing.OverlayType.CIRCLE) {
			overlay = event.overlay;
			polygonGeo = circleToPolygon(overlay);
			overlay.setMap(null);
			const paths = toPathFromGeoJsonPolygon(polygonGeo);
			overlay = new google.maps.Polygon({ map, paths, editable: true });
		}
		if (!polygonGeo || !overlay) return;
		// Shift if overlapping existing polygons
		const adjusted = shiftUntilNoOverlap(existingPolygons, polygonGeo);
		if (adjusted !== polygonGeo) {
			const paths = toPathFromGeoJsonPolygon(adjusted);
			overlay.setPath(paths);
			alert("New zone overlapped existing zones and was shifted automatically.");
		}
		currentPolygon = overlay;
		applyTypeStyle(currentPolygon, zoneTypeEl.value);
	});

	saveBtn.addEventListener("click", async () => {
		if (!currentPolygon) {
			alert("Draw a polygon first.");
			return;
		}
		const path = currentPolygon.getPath().getArray();
		if (path.length < 3) {
			alert("Polygon must have at least 3 points.");
			return;
		}
		const polygon = toGeoJsonPolygonFromPath(path);
		const type = zoneTypeEl.value;
		const res = await fetch("/api/zones", {
			method: "POST",
			headers: {
				"Content-Type": "application/json"
			},
			credentials: "include", // Send cookies
			body: JSON.stringify({ type, polygon })
		});
		if (!res.ok) {
			const err = await res.json().catch(() => ({}));
			alert("Failed to save zone: " + (err.error || res.statusText));
			return;
		}
		const saved = await res.json();
		// Convert currentPolygon into a non-editable, selectable polygon
		currentPolygon.setEditable(false);
		currentPolygon.__zoneId = saved.id;
		currentPolygon.__zoneType = saved.type;
		makeSelectable(currentPolygon, saved);
		existingPolygons.push(saved.polygon);
		currentPolygon = null;
		alert("Zone saved.");
	});

	deleteBtn.addEventListener("click", async () => {
		if (!selectedOverlay || !selectedOverlay.__zoneId) {
			alert("Select an existing zone to delete (click on it).");
			return;
		}
		const id = selectedOverlay.__zoneId;
		const res = await fetch(`/api/zones/${id}`, {
			method: "DELETE",
			credentials: "include" // Send cookies
		});
		if (!res.ok) {
			const err = await res.json().catch(() => ({}));
			alert("Failed to delete zone: " + (err.error || res.statusText));
			return;
		}
		selectedOverlay.setMap(null);
		selectedOverlay = null;
		alert("Zone deleted.");
	});

	// Logout button
	const logoutBtn = document.getElementById("logoutBtn");
	if (logoutBtn) {
		logoutBtn.addEventListener("click", async () => {
			await fetch("/api/admin/logout", {
				method: "POST",
				credentials: "include"
			});
			window.location.href = "/login.html";
		});
	}
}

init().catch(console.error);



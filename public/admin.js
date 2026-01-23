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

// Toast notification system
function showToast(message, type = "info", duration = 3000) {
	const container = document.getElementById("toastContainer");
	if (!container) return;

	const toast = document.createElement("div");
	toast.className = `toast ${type}`;
	
	const content = document.createElement("div");
	content.className = "toast-content";
	content.textContent = message;
	
	const closeBtn = document.createElement("button");
	closeBtn.className = "toast-close";
	closeBtn.textContent = "×";
	closeBtn.setAttribute("aria-label", "Close");
	
	toast.appendChild(content);
	toast.appendChild(closeBtn);
	container.appendChild(toast);
	
	// Auto-dismiss after duration
	const timeoutId = setTimeout(() => {
		dismissToast(toast);
	}, duration);
	
	// Manual close
	closeBtn.addEventListener("click", () => {
		clearTimeout(timeoutId);
		dismissToast(toast);
	});
	
	return toast;
}

function dismissToast(toast) {
	toast.classList.add("fade-out");
	setTimeout(() => {
		toast.remove();
	}, 300);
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
		showToast("Missing GMAPS_API_KEY on server. Set it and restart the server.", "error", 5000);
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
	let movementLocked = true; // Start with movement locked
	let zonePolygonMap = new Map(); // Map zone IDs to their polygon objects
	let zoneIdToIndexMap = new Map(); // Map zone IDs to their index in existingPolygons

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
		polygon.__zoneId = zone.id;
		polygon.__zoneType = zone.type;
		zonePolygonMap.set(zone.id, polygon);
		
		// Update draggable state based on lock
		polygon.setDraggable(!movementLocked);
		
		polygon.addListener("click", () => {
			if (selectedOverlay) {
				selectedOverlay.setEditable(false);
			}
			selectedOverlay = polygon;
			polygon.setEditable(true);
		});
		
		// Listen for dragend to save updated coordinates
		polygon.addListener("dragend", async () => {
			if (!polygon.__zoneId) return;
			
			const path = polygon.getPath().getArray();
			const updatedPolygon = toGeoJsonPolygonFromPath(path);
			
			// Update the zone on the server
			const res = await fetch(`/api/zones/${polygon.__zoneId}`, {
				method: "PUT",
				headers: {
					"Content-Type": "application/json"
				},
				credentials: "include",
				body: JSON.stringify({ polygon: updatedPolygon })
			});
			
			if (!res.ok) {
				const err = await res.json().catch(() => ({}));
				showToast("Failed to update zone: " + (err.error || res.statusText), "error");
				// Reload the zone to revert the change
				const zonesRes = await fetch("/api/zones");
				const { zones } = await zonesRes.json();
				const zone = zones.find(z => z.id === polygon.__zoneId);
				if (zone) {
					const paths = zone.polygon.coordinates[0].map(([lng, lat]) => ({ lat, lng }));
					polygon.setPath(paths);
					// Update existingPolygons at the correct index
					const idx = zoneIdToIndexMap.get(polygon.__zoneId);
					if (idx !== undefined) {
						existingPolygons[idx] = zone.polygon;
					}
				}
				return;
			}
			
			// Update existingPolygons array at the correct index
			const idx = zoneIdToIndexMap.get(polygon.__zoneId);
			if (idx !== undefined) {
				existingPolygons[idx] = updatedPolygon;
			}
		});
	}

	// Load existing zones
	const zonesRes = await fetch("/api/zones");
	const { zones } = await zonesRes.json();
	for (let i = 0; i < zones.length; i++) {
		const z = zones[i];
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
			editable: false,
			draggable: !movementLocked
		});
		makeSelectable(poly, z);
		existingPolygons.push(z.polygon);
		zoneIdToIndexMap.set(z.id, i);
	}

	// Menu toggle
	const toolbar = document.getElementById("toolbar");
	const toolbarOverlay = document.getElementById("toolbarOverlay");
	const menuToggle = document.getElementById("menuToggle");
	const menuClose = document.getElementById("menuClose");
	
	function openMenu() {
		toolbar.classList.add("open");
		toolbarOverlay.classList.add("active");
	}
	
	function closeMenu() {
		toolbar.classList.remove("open");
		toolbarOverlay.classList.remove("active");
	}
	
	menuToggle.addEventListener("click", (e) => {
		e.stopPropagation();
		openMenu();
	});
	
	menuClose.addEventListener("click", () => {
		closeMenu();
	});
	
	toolbarOverlay.addEventListener("click", () => {
		closeMenu();
	});

	// UI controls
	const zoneTypeEl = document.getElementById("zoneType");
	const drawBtn = document.getElementById("drawPolyBtn");
	const drawRectBtn = document.getElementById("drawRectBtn");
	const drawCircleBtn = document.getElementById("drawCircleBtn");
	const cancelBtn = document.getElementById("cancelDrawBtn");
	const saveBtn = document.getElementById("savePolyBtn");
	const deleteBtn = document.getElementById("deleteSelectedBtn");
	const lockUnlockBtn = document.getElementById("lockUnlockBtn");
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
		closeMenu();
	});
	drawRectBtn.addEventListener("click", () => {
		clearCurrentPolygon();
		drawingManager.setDrawingMode(google.maps.drawing.OverlayType.RECTANGLE);
		closeMenu();
	});
	drawCircleBtn.addEventListener("click", () => {
		clearCurrentPolygon();
		drawingManager.setDrawingMode(google.maps.drawing.OverlayType.CIRCLE);
		closeMenu();
	});

	// After selecting a zone type: only close the dropdown (keep the slide menu open)
	zoneTypeEl.addEventListener("change", () => {
		zoneTypeEl.blur();
	});

	cancelBtn.addEventListener("click", () => {
		drawingManager.setDrawingMode(null);
		clearCurrentPolygon();
	});

	// ESC key to cancel zone creation
	document.addEventListener("keydown", (event) => {
		// Don't hijack keys while using form controls (select/input/etc.)
		const tag = document.activeElement?.tagName;
		if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) {
			return;
		}

		// Enter key: save polygon
		if (event.key === "Enter") {
			// Only save if we have an unsaved polygon and not currently drawing
			if (currentPolygon && drawingManager.getDrawingMode() === null) {
				event.preventDefault();
				saveBtn.click();
			}
			return;
		}

		// Delete key: delete selected zone
		if (event.key === "Delete" || event.key === "Backspace" || event.keyCode === 46 || event.keyCode === 8) {
			if (selectedOverlay && selectedOverlay.__zoneId) {
				event.preventDefault();
				deleteSelectedZone();
			}
			return;
		}

		if (event.key === "Escape" || event.keyCode === 27) {
			// Cancel drawing mode if active
			if (drawingManager.getDrawingMode() !== null) {
				drawingManager.setDrawingMode(null);
			}
			// Clear current polygon if it exists (unsaved)
			if (currentPolygon) {
				clearCurrentPolygon();
			}
		}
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
			showToast("New zone overlapped existing zones and was shifted automatically.", "warning");
		}
		currentPolygon = overlay;
		applyTypeStyle(currentPolygon, zoneTypeEl.value);
	});

	saveBtn.addEventListener("click", async () => {
		if (!currentPolygon) {
			showToast("Draw a polygon first.", "warning");
			return;
		}
		const path = currentPolygon.getPath().getArray();
		if (path.length < 3) {
			showToast("Polygon must have at least 3 points.", "warning");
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
			showToast("Failed to save zone: " + (err.error || res.statusText), "error");
			return;
		}
		const saved = await res.json();
		// Convert currentPolygon into a non-editable, selectable polygon
		currentPolygon.setEditable(false);
		currentPolygon.setDraggable(!movementLocked);
		currentPolygon.__zoneId = saved.id;
		currentPolygon.__zoneType = saved.type;
		makeSelectable(currentPolygon, saved);
		const newIndex = existingPolygons.length;
		existingPolygons.push(saved.polygon);
		zoneIdToIndexMap.set(saved.id, newIndex);
		currentPolygon = null;
		showToast("Zone saved successfully.", "success");
	});

	// Delete zone function (reusable for button and keyboard)
	async function deleteSelectedZone() {
		if (!selectedOverlay || !selectedOverlay.__zoneId) {
			showToast("Select an existing zone to delete (click on it).", "warning");
			return;
		}
		const id = selectedOverlay.__zoneId;
		const res = await fetch(`/api/zones/${id}`, {
			method: "DELETE",
			credentials: "include" // Send cookies
		});
		if (!res.ok) {
			const err = await res.json().catch(() => ({}));
			showToast("Failed to delete zone: " + (err.error || res.statusText), "error");
			return;
		}
		zonePolygonMap.delete(id);
		const idx = zoneIdToIndexMap.get(id);
		if (idx !== undefined) {
			existingPolygons.splice(idx, 1);
			zoneIdToIndexMap.delete(id);
			// Update indices for zones after the deleted one
			zoneIdToIndexMap.forEach((index, zoneId) => {
				if (index > idx) {
					zoneIdToIndexMap.set(zoneId, index - 1);
				}
			});
		}
		selectedOverlay.setMap(null);
		selectedOverlay = null;
		showToast("Zone deleted successfully.", "success");
	}

	deleteBtn.addEventListener("click", deleteSelectedZone);

	// Lock/Unlock movement toggle
	lockUnlockBtn.addEventListener("click", () => {
		movementLocked = !movementLocked;
		
		// Update all polygons' draggable state
		zonePolygonMap.forEach((polygon) => {
			polygon.setDraggable(!movementLocked);
		});
		
		// Also update currentPolygon if it exists
		if (currentPolygon) {
			currentPolygon.setDraggable(!movementLocked);
		}
		
		// Update button text
		if (movementLocked) {
			lockUnlockBtn.textContent = "Unlock Figure";
		} else {
			lockUnlockBtn.textContent = "Lock Figure";
		}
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



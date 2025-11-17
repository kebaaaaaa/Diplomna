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

async function init() {
	const apiKey = await getApiKey();
	if (!apiKey) {
		alert("Missing GMAPS_API_KEY on server. Set it and restart the server.");
		return;
	}
	await loadGoogleMaps(apiKey);

	const center = { lat: 42.6977, lng: 23.3219 }; // Sofia default
	const map = new google.maps.Map(document.getElementById("map"), {
		center,
		zoom: 12,
		mapTypeControl: true,
		streetViewControl: false
	});

	const res = await fetch("/api/zones");
	const { zones } = await res.json();
	for (const z of zones) {
		const style = colorForType(z.type);
		const paths = z.polygon.coordinates[0].map(([lng, lat]) => ({ lat, lng }));
		new google.maps.Polygon({
			map,
			paths,
			fillColor: style.fillColor,
			fillOpacity: 0.35,
			strokeColor: style.strokeColor,
			strokeOpacity: 0.9,
			strokeWeight: 2,
			clickable: false
		});
	}
}

init().catch(console.error);


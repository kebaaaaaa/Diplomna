function getNext(fallback = "/admin.html") {
	const url = new URL(window.location.href);
	return url.searchParams.get("next") || fallback;
}

async function loginWithToken(token) {
	const res = await fetch("/api/admin/login", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		credentials: "include", // Important for cookies
		body: JSON.stringify({ token })
	});
	return res.ok;
}

async function init() {
	const roleButtons = document.querySelectorAll(".role-toggle button");
	const adminFields = document.getElementById("adminFields");
	const tokenInput = document.getElementById("token");
	const loginBtn = document.getElementById("loginBtn");
	const errorEl = document.getElementById("error");

	let role = "client";

	function updateUI() {
		adminFields.classList.toggle("hidden", role !== "admin");
		if (role !== "admin") {
			tokenInput.value = "";
		}
	}

	function setRole(newRole) {
		role = newRole;
		roleButtons.forEach((b) => b.classList.toggle("active", b.dataset.role === role));
		updateUI();
	}

	roleButtons.forEach((btn) => {
		btn.addEventListener("click", () => {
			setRole(btn.dataset.role);
		});
	});

	// Press Enter to log in (same as clicking Continue)
	document.addEventListener("keydown", (e) => {
		if (e.key !== "Enter") return;
		// Avoid interfering with role toggle button focus/activation
		if (document.activeElement && document.activeElement.tagName === "BUTTON") return;
		e.preventDefault();
		loginBtn.click();
	});

	// Auto-select role based on next parameter or stored preference
	const nextUrl = getNext("/");
	const isAdminRedirect = nextUrl.includes("admin.html");
	const storedRole = localStorage.getItem("lastRole");
	
	if (isAdminRedirect) {
		setRole("admin");
	} else if (storedRole === "admin" || storedRole === "client") {
		setRole(storedRole);
	} else {
		setRole("client");
	}

	loginBtn.addEventListener("click", async () => {
		errorEl.textContent = "";
		if (role === "client") {
			// Clear any admin cookie if switching to client
			await fetch("/api/admin/logout", { method: "POST", credentials: "include" });
			localStorage.setItem("lastRole", "client");
			window.location.href = getNext("/client.html");
			return;
		}

		const token = tokenInput.value.trim();
		if (!token) {
			errorEl.textContent = "Please enter a token.";
			return;
		}
		const ok = await loginWithToken(token);
		if (!ok) {
			errorEl.textContent = "Invalid token.";
			return;
		}
		localStorage.setItem("lastRole", "admin");
		window.location.href = getNext("/admin.html");
	});
}

init().catch(console.error);



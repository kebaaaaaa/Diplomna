## Google Maps Zones Server

Roles:
- Admin: draw and manage two zone types on a Google Map. Type 'one' yields 1, type 'zero' yields 0 for point checks.
- Client: view-only map with zones.

### Setup
1. Install Node.js 18+.
2. In this folder, run:
   - `npm install`
3. Configure environment variables:
   - `PORT` (optional, default 3000)
   - `ADMIN_TOKEN` (required for admin operations)
   - `GMAPS_API_KEY` (Google Maps JavaScript API key; restrict by HTTP referrer)
4. Start server:
   - `npm start`
5. Open:
   - Client: `http://localhost:3000/`
   - Login: `http://localhost:3000/login.html`
   - Admin: `http://localhost:3000/admin.html` (redirects to login if not authenticated)

### Authentication
- **Cookie-based sessions**: Admin authentication uses HTTP-only cookies (secure, not accessible via JavaScript)
- **Session duration**: 7 days
- **Login**: POST `/api/admin/login` with `{ token: string }` - sets cookie
- **Logout**: POST `/api/admin/logout` - clears cookie
- **Backward compatibility**: `X-Admin-Token` header still works for API calls

### Endpoints
- GET `/api/config` -> `{ googleMapsApiKey: string | null }`
- GET `/api/zones` -> `{ zones: Zone[] }`
- POST `/api/admin/login` -> `{ token: string }` - sets admin cookie
- POST `/api/admin/logout` -> clears admin cookie
- GET `/api/admin/check` (admin) -> `{ ok: true }` if authenticated (checks cookie or header)
- POST `/api/zones` (admin, requires cookie or `X-Admin-Token` header)
  - Body: `{ type: "one" | "zero", name?: string, polygon: GeoJSON Polygon }`
- PUT `/api/zones/:id` (admin) -> same shape as POST to update
- DELETE `/api/zones/:id` (admin)
- POST `/api/check`
  - Body: `{ lat: number, lng: number }`
  - Returns:
    - `{ result: 1, zoneId, type }` if inside a type 'one' zone
    - `{ result: 0, zoneId, type }` if inside a type 'zero' zone
    - `{ result: "out of bounds" }` if not in any zone

### Terminal Usage
- Single coordinate check (offline, uses `zones.json`):
  ```bash
  node check.js <lat> <lng>
  ```
  Example:
  ```bash
  node check.js 42.6977 23.3219
  ```
  Output: `1`, `0`, or `out of bounds`. Each run appends to `checks.json`.
- Random sampling within zone bounds:
  ```bash
  node random-checks.js [count] [--log]
  ```
  Default `count` is 100. `--log` appends every sample to `checks.json`.

### Data Storage
- Zones are persisted in `zones.json` as GeoJSON polygons with IDs.
- Terminal checks are logged in `checks.json`.

### Notes
- The login page lets you choose Client (view-only) or Admin (requires token) and redirects accordingly.
- The Google Maps JS API key is safe to serve to clients when restricted by HTTP referrer in Google Cloud Console.
- If a point lies in multiple zones, type 'one' takes priority (returns 1).



# BioEnviro Backend Notes

## Run
1. Install Node.js 18+.
2. Install dependencies:
   npm install
3. Set environment variables (PowerShell examples):
   $env:ADMIN_KEY="choose-a-strong-key"
   $env:DATA_DIR="d:\conference_website\data"
   $env:SMTP_HOST="smtp.example.com"
   $env:SMTP_PORT="587"
   $env:SMTP_USER="user@example.com"
   $env:SMTP_PASS="password"
   $env:SMTP_SECURE="false"
   $env:EMAIL_FROM="user@example.com"
   $env:EMAIL_TO="organizer@example.com"
4. Start server:
   npm start
5. Open:
   http://localhost:3000
   http://localhost:3000/admin.html

## Admin Authentication
- `POST /api/admin/login` with body `{ "key": "ADMIN_KEY" }`
- Server sets `admin_session` HttpOnly cookie (8-hour sliding session)
- `POST /api/admin/logout` clears the session
- `GET /api/admin/session` checks whether admin is authenticated

## Registration APIs
- `GET /api/health`
- `POST /api/registrations`
- `GET /api/registrations`
  - Requires admin session cookie
  - Optional filters:
    - `status` = `pending|approved|rejected`
    - `category` = text contains filter
    - `from` = `YYYY-MM-DD`
    - `to` = `YYYY-MM-DD`
- `PATCH /api/registrations/:id/status`
  - Requires admin session cookie
  - Body: `{ "status": "pending|approved|rejected" }`
- `GET /api/registrations.csv`
  - Requires admin session cookie
  - Supports same filters as `GET /api/registrations`

## Storage
- Registrations are stored in `DATA_DIR/registrations.json` (defaults to `./data/registrations.json`)
- Each submission now includes `status` (default `pending`)

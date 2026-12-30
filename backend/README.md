# Golden Skills — Backend

Node.js + Express REST API backed by MongoDB and Redis.

## Prerequisites

- Node.js 18+
- MongoDB (local or Atlas)
- Redis (optional; used for caching and token blacklisting)

## Setup

```bash
cd backend
npm install
cp .env.example .env
```

Configure the required variables in `.env`:

| Variable | Description |
|----------|-------------|
| `NODE_ENV` | `development` or `production` |
| `PORT` | HTTP port (default `5000`) |
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Signing secret (64+ characters recommended) |
| `FRONTEND_URL` | Allowed CORS origin |
| `ADMIN_USERNAME` | Admin login username |
| `ADMIN_PASSWORD` | Admin login password |
| `EMAIL_USER` | Gmail address for OTP/transactional emails |
| `EMAIL_PASS` | Gmail App Password |
| `REDIS_HOST` | Redis host (default `localhost`) |
| `REDIS_PORT` | Redis port (default `6379`) |
| `LOG_LEVEL` | Winston log level (`error`, `warn`, `info`, `debug`) |
| `MAX_FILE_SIZE` | Upload limit in bytes |

## Scripts

| Command | Description |
|---------|-------------|
| `npm start` | Start production server (`node server.js`) |
| `npm run dev` | Start development server with `nodemon` |
| `npm run seed:user-tasks` | Seed initial user tasks |
| `npm run seed:course-plans` | Seed initial course plans |

## Architecture

- `server.js` — Express app bootstrap, security middleware (`helmet`, `cors`, rate limiters), route mounting, MongoDB connection
- `config/redis.js` — Redis client and cache/blacklist helpers
- `middleware/` — JWT authentication (`authenticateUser`, `authenticateAdmin`) and rate limiting
- `models/` — Mongoose schemas (`User`, `Course`, `CoursePlan`, `CourseLinkAssignment`, `Plan`, `Task`, `UserTask`, `Promotion`, `UserPromotion`, `FraudReport`, `AccountDetails`, `SiteSettings`, `SearchTracking`, `Blacklist`)
- `controllers/` — Request handlers and business logic
- `routes/` — Express route definitions mounted under `/api/*`
- `validators/` — Joi request validation schemas
- `utils/` — Winston logger and PDF certificate generator (`pdfkit`)
- `ecosystem.config.cjs` — PM2 process configuration

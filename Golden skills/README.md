# Golden Skills — Frontend

React + Vite web application serving both the public-facing portal and the admin dashboard.

## Prerequisites

- Node.js 18+
- npm

## Setup

```bash
cd "Golden skills"
npm install
```

Copy `.env.example` to `.env` for production builds (development defaults to `http://localhost:5000` via `src/config/apiConfig.js`):

```env
VITE_API_BASE_URL=https://goldenskills.online
```

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Vite development server (`http://localhost:5173`) |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview production build locally |

## Architecture

- `src/config/apiConfig.js` — Base URL and endpoint registry (`API_ENDPOINTS`)
- `src/config/adminApi.js` — `adminFetch` wrapper attaching `credentials: 'include'` for httpOnly cookie auth and handling `401` redirects
- `src/pages/` — Public user pages (Home, BankDetails, UserTaskSubmission, UserTaskData, UserCourseData, TeamVerification, UserPromotion, ReportFraud)
- `src/components/` — Shared layout/landing components and `Admin Panel/` modules (Dashboard, Users, TasksManager, Courses, PromotionsManager, AccountDetails, ReferralSystem, TeamManagement, FraudReports, SiteSettings, SearchTracking)
- `src/App.jsx` — Application route definitions

## Tech Stack

- React 19
- Vite 7
- React Router 7
- Axios
- Bootstrap 5 & React Icons

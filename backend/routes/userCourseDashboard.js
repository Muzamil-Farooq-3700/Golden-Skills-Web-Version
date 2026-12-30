import express from 'express';
import { getUserCourseDashboard, getCourseStatus } from '../controllers/userCourseDashboardController.js';

const router = express.Router();

// GET /api/user-course-dashboard/:email/:userId
// Mobile app calls this with user's email + userId
router.get('/:email/:userId', getUserCourseDashboard);

// GET /api/user-course-dashboard/course-status/:userId/:coursePlanId
// Unified course status API for mobile app
router.get('/course-status/:userId/:coursePlanId', getCourseStatus);

export default router;

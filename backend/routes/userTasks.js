import express from 'express';
import { assignTaskToUser, assignTaskToAll, getAllUserTasks, updateUserTaskStatus, deleteUserTask, getTaskCompletionStats, getUserTaskEarnings } from '../controllers/userTaskController.js';
import { authenticateAdmin, authenticateUser } from '../middleware/authMiddleware.js';

const router = express.Router();

// PUBLIC — Get total earnings for a user by email
// MUST be at the top — before any /:id routes to avoid conflict
router.get('/earnings/:email', getUserTaskEarnings);

// MOBILE APP — Get my completed tasks (approved + completed)
router.get('/my-completed-tasks', authenticateUser, async (req, res) => {
  try {
    const { default: User } = await import('../models/User.js');
    const { default: UserTask } = await import('../models/UserTask.js');

    const user = await User.findById(req.user.id).select('email').lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const tasks = await UserTask.find({
      userEmail: user.email,
      status: { $in: ['completed', 'approved'] }
    })
      .select('-__v')
      .sort({ completedAt: -1 })
      .lean();

    res.json({
      success: true,
      count: tasks.length,
      tasks
    });

  } catch (error) {
    console.error('Get my completed tasks error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch completed tasks', error: error.message });
  }
});

// ADMIN — Referral task verification data
router.get('/:id/referral-verification', authenticateAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { default: UserTask } = await import('../models/UserTask.js');
    const { default: User } = await import('../models/User.js');

    const task = await UserTask.findById(id).lean();
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    if (!task.isReferralTask) {
      return res.status(400).json({ success: false, message: 'Not a referral task' });
    }

    const taskOwner = await User.findOne({
      email: task.userEmail.toLowerCase()
    }).select('_id fullName email myReferralCode').lean();

    if (!taskOwner) {
      return res.status(404).json({ success: false, message: 'Task owner not found' });
    }

    const referredUsers = await User.find({ referredBy: taskOwner._id })
      .select('fullName email city hasActivatedPlan createdAt')
      .sort({ createdAt: -1 })
      .lean();

    const totalJoined = referredUsers.length;
    const totalPurchased = referredUsers.filter(u => u.hasActivatedPlan).length;

    res.json({
      success: true,
      task: {
        _id: task._id,
        taskTitle: task.taskTitle,
        referralTarget: task.referralTarget,
        referralProgress: task.referralProgress,
        status: task.status,
        assignedAt: task.assignedAt,
        completedAt: task.completedAt
      },
      owner: {
        name: taskOwner.fullName,
        email: taskOwner.email,
        referralCode: taskOwner.myReferralCode
      },
      summary: {
        target: task.referralTarget,
        totalJoined,
        totalPurchased,
        targetMet: totalPurchased >= task.referralTarget
      },
      referredUsers: referredUsers.map((u, i) => ({
        serial: i + 1,
        name: u.fullName,
        email: u.email,
        city: u.city || '—',
        joinedAt: u.createdAt,
        hasPurchasedPlan: u.hasActivatedPlan
      }))
    });

  } catch (error) {
    console.error('Referral verification error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch referral verification data',
      error: error.message
    });
  }
});

router.get('/leaderboard', async (req, res) => {
  try {
    const { default: UserTask } = await import('../models/UserTask.js');

    const limit = parseInt(req.query.limit) || 5;

    const leaderboard = await UserTask.aggregate([
      {
        $match: {
          status: { $in: ['completed', 'approved'] }
        }
      },
      {
        $group: {
          _id: '$userEmail',
          userName: { $first: '$userName' },
          userEmail: { $first: '$userEmail' },
          completedTasks: { $sum: 1 },
          approvedTasks: {
            $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] }
          },
          // Total points
          totalPoints: { $sum: '$taskPoints' },
          // Last task complete kab hua
          lastCompletedAt: { $max: '$completedAt' }
        }
      },
      { $sort: { completedTasks: -1, totalPoints: -1 } },
      { $limit: limit },
      {
        $group: {
          _id: null,
          users: { $push: '$$ROOT' }
        }
      },
      {
        $unwind: { path: '$users', includeArrayIndex: 'users.rankIndex' }
      },
      {
        $replaceRoot: {
          newRoot: {
            $mergeObjects: [
              '$users',
              { rank: { $add: ['$users.rankIndex', 1] } }
            ]
          }
        }
      },
      {
        $project: {
          _id: 0,
          rankIndex: 0
        }
      }
    ]);

    return res.json({
      success: true,
      total: leaderboard.length,
      leaderboard
    });

  } catch (error) {
    console.error('Leaderboard error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch leaderboard',
      error: error.message
    });
  }
});

// Admin routes (protected)
router.post('/assign', authenticateAdmin, assignTaskToUser);
router.post('/assign-all', authenticateAdmin, assignTaskToAll);
router.get('/', authenticateAdmin, getAllUserTasks);
router.get('/stats', authenticateAdmin, getTaskCompletionStats);

router.put('/:id', authenticateAdmin, updateUserTaskStatus);
router.delete('/:id', authenticateAdmin, deleteUserTask);

// MOBILE APP — Get MY tasks (JWT token required)
// Returns tasks split into:
//   activeTasks   → assigned, in-progress  (user can act on these)
//   pendingReview → completed              (submitted, waiting admin)
//   history       → approved, rejected     (done/closed)
router.get('/my-tasks', authenticateUser, async (req, res) => {
  try {
    const { default: User } = await import('../models/User.js');
    const { default: UserTask } = await import('../models/UserTask.js');
    const { default: UserPlanSubmission } = await import('../models/UserPlanSubmission.js');

    const user = await User.findById(req.user.id).select('email').lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const latestApprovedSubmission = await UserPlanSubmission.findOne({
      userEmail: user.email,
      status: 'approved'
    })
      .sort({ createdAt: -1 })  // latest pehle
      .select('_id planTitle planPrice')
      .lean();

    if (!latestApprovedSubmission) {
      return res.json({
        success: true,
        email: user.email,
        currentPlan: null,
        counts: { active: 0, pendingReview: 0, history: 0, total: 0 },
        activeTasks: [],
        pendingReview: [],
        history: []
      });
    }

    const tasks = await UserTask.find({
      userPlanSubmissionId: latestApprovedSubmission._id   // ← submission ID se filter
    })
      .select('-__v')
      .sort({ assignedAt: -1 })
      .lean();

    const activeTasks   = tasks.filter(t => ['assigned', 'in-progress'].includes(t.status));
    const pendingReview = tasks.filter(t => t.status === 'completed');
    const allHistory    = tasks.filter(t => ['approved', 'rejected'].includes(t.status));

    const hasActiveOrPending = activeTasks.length > 0 || pendingReview.length > 0;
    const history = hasActiveOrPending ? [] : allHistory;

    const taskOwnerForRef = await User.findOne({ email: user.email }).select('_id').lean();
    let liveReferralCount = 0;
    if (taskOwnerForRef) {
      liveReferralCount = await User.countDocuments({
        referredBy: taskOwnerForRef._id,
        hasActivatedPlan: true
      });
    }

    // Inject live progress into referral tasks — snapshot-based
    const enrichTask = (t) => {
      if (!t.isReferralTask) return t;

      if (['approved', 'rejected'].includes(t.status)) {
        return {
          ...t,
          liveProgressSynced: false  // mobile app ko pata chale ke ye frozen hai
        };
      }

      const base = t.referralBaseCount || 0;
      const actualProgress = Math.max(0, liveReferralCount - base);
      return {
        ...t,
        referralProgress: actualProgress,
        remaining: Math.max(0, t.referralTarget - actualProgress),
        liveProgressSynced: true
      };
    };

    res.json({
      success: true,
      email: user.email,
      currentPlan: {
        submissionId: latestApprovedSubmission._id,
        planTitle:    latestApprovedSubmission.planTitle,
        planPrice:    latestApprovedSubmission.planPrice
      },
      counts: {
        active:        activeTasks.length,
        pendingReview: pendingReview.length,
        history:       history.length,
        total:         tasks.length
      },
      activeTasks:    activeTasks.map(enrichTask),
      pendingReview:  pendingReview.map(enrichTask),
      history:        history.map(enrichTask)
    });

  } catch (error) {
    console.error('Get my tasks error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch tasks',
      error: error.message
    });
  }
});

// LEGACY — Get tasks by email (kept for backward compatibility)
// ⚠️  Deprecated: Mobile app should use /my-tasks instead
// Now uses same logic as /my-tasks — latest approved submission only
// Token required — URL email parameter is ignored for security
router.get('/user/:email', authenticateUser, async (req, res) => {
  try {
    const { default: User } = await import('../models/User.js');
    const { default: UserTask } = await import('../models/UserTask.js');
    const { default: UserPlanSubmission } = await import('../models/UserPlanSubmission.js');

    // Token se verified email — URL parameter ignore (security)
    const user = await User.findById(req.user.id).select('email').lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const latestApprovedSubmission = await UserPlanSubmission.findOne({
      userEmail: user.email,
      status: 'approved'
    })
      .sort({ createdAt: -1 })
      .select('_id planTitle planPrice')
      .lean();

    if (!latestApprovedSubmission) {
      return res.json({
        success: true,
        tasks: [],
        activeTasks: [],
        pendingReview: [],
        history: [],
        currentPlan: null
      });
    }

    const tasks = await UserTask.find({
      userPlanSubmissionId: latestApprovedSubmission._id
    })
      .select('-__v')
      .sort({ assignedAt: -1 })
      .lean();

    // Split by status — same as /my-tasks
    const activeTasks   = tasks.filter(t => ['assigned', 'in-progress'].includes(t.status));
    const pendingReview = tasks.filter(t => t.status === 'completed');
    const allHistory    = tasks.filter(t => ['approved', 'rejected'].includes(t.status));

    const hasActiveOrPending = activeTasks.length > 0 || pendingReview.length > 0;
    const history = hasActiveOrPending ? [] : allHistory;

    res.json({
      success: true,
      currentPlan: {
        submissionId: latestApprovedSubmission._id,
        planTitle:    latestApprovedSubmission.planTitle,
        planPrice:    latestApprovedSubmission.planPrice
      },
      tasks,
      // New split format
      activeTasks,
      pendingReview,
      history
    });
  } catch (error) {
    console.error('Get user tasks error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch tasks',
      error: error.message
    });
  }
});

// PUBLIC — Get completed task count by userId
router.get('/user/:userId/completed-count', async (req, res) => {
  try {
    const { userId } = req.params;
    const { default: UserTask } = await import('../models/UserTask.js');
    const { default: UserPlanSubmission } = await import('../models/UserPlanSubmission.js');

    const submission = await UserPlanSubmission.findOne({ userId }).select('_id').lean();

    if (!submission) {
      return res.json({ success: true, userId, completedTasks: 0 });
    }

    const completedTasks = await UserTask.countDocuments({
      userPlanSubmissionId: submission._id,
      status: { $in: ['completed', 'approved'] }
    });

    res.json({
      success: true,
      userId,
      completedTasks
    });

  } catch (error) {
    console.error('Get completed count error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch completed task count',
      error: error.message
    });
  }
});

// MOBILE APP — Get MY completed tasks with details (JWT token required)
//   tasks           → har task ki poori details (title, description, dates, etc.)
//
router.get('/my-completed-tasks', authenticateUser, async (req, res) => {
  try {
    const { default: User } = await import('../models/User.js');
    const { default: UserTask } = await import('../models/UserTask.js');
    const { default: UserPlanSubmission } = await import('../models/UserPlanSubmission.js');

    const user = await User.findById(req.user.id).select('email fullName').lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const latestApprovedSubmission = await UserPlanSubmission.findOne({
      userEmail: user.email,
      status: 'approved'
    })
      .sort({ createdAt: -1 })
      .select('_id planTitle planPrice')
      .lean();

    if (!latestApprovedSubmission) {
      return res.json({
        success: true,
        userName: user.fullName,
        email: user.email,
        currentPlan: null,
        completedCount: 0,
        tasks: []
      });
    }

    const completedTasks = await UserTask.find({
      userPlanSubmissionId: latestApprovedSubmission._id,
      status: { $in: ['completed', 'approved'] }
    })
      .select('taskTitle taskDescription taskPoints status assignedAt startedAt completedAt approvedAt isCustomTask isReferralTask referralTarget referralProgress referralReward userNotes adminNotes')
      .sort({ completedAt: -1 })   // sabse pehle woh jo haal mein complete hua
      .lean();

    const formattedTasks = completedTasks.map((task, index) => ({
      serialNo:       index + 1,
      taskId:         task._id,
      title:          task.taskTitle,
      description:    task.taskDescription,
      points:         task.taskPoints,
      status:         task.status,                   // 'completed' ya 'approved'
      isApproved:     task.status === 'approved',    // quick boolean check
      taskType:       task.isReferralTask ? 'referral' : task.isCustomTask ? 'custom' : 'standard',
      // Referral task extra info
      referralInfo: task.isReferralTask ? {
        target:   task.referralTarget,
        achieved: task.referralProgress,
        reward:   task.referralReward
      } : null,
      // Dates
      assignedAt:     task.assignedAt,
      startedAt:      task.startedAt   || null,
      completedAt:    task.completedAt || null,
      approvedAt:     task.approvedAt  || null,
      // Notes
      userNotes:      task.userNotes   || '',
      adminNotes:     task.adminNotes  || ''
    }));

    res.json({
      success: true,
      userName:       user.fullName,
      email:          user.email,
      currentPlan: {
        submissionId: latestApprovedSubmission._id,
        planTitle:    latestApprovedSubmission.planTitle,
        planPrice:    latestApprovedSubmission.planPrice
      },
      completedCount:   formattedTasks.length,
      approvedCount:    formattedTasks.filter(t => t.isApproved).length,
      pendingApproval:  formattedTasks.filter(t => !t.isApproved).length,
      tasks:            formattedTasks
    });

  } catch (error) {
    console.error('Get my completed tasks error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch completed tasks',
      error: error.message
    });
  }
});

// Public: Check promotion eligibility by email (3 approved/completed tasks required)
router.get('/check-eligibility/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const { default: UserTask } = await import('../models/UserTask.js');

    // Count tasks that are completed or approved
    const completedCount = await UserTask.countDocuments({
      userEmail: email.toLowerCase(),
      status: { $in: ['completed', 'approved'] }
    });

    const REQUIRED_TASKS = 3;
    const isEligible = completedCount >= REQUIRED_TASKS;

    res.json({
      success: true,
      completedTasks: completedCount,
      requiredTasks: REQUIRED_TASKS,
      isEligible,
      remaining: isEligible ? 0 : REQUIRED_TASKS - completedCount
    });
  } catch (error) {
    console.error('Check eligibility error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to check eligibility',
      error: error.message
    });
  }
});

// MOBILE APP — Referral task progress sync (CHECK ONLY — NO AUTO-SUBMIT)
//              tab "Submit Task" button enable karega.
router.post('/:id/sync-referral-progress', authenticateUser, async (req, res) => {
  try {
    const { id } = req.params;
    const { default: User } = await import('../models/User.js');
    const { default: UserTask } = await import('../models/UserTask.js');

    const user = await User.findById(req.user.id).select('email myReferralCode').lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const task = await UserTask.findById(id);
    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found' });
    }

    if (task.userEmail.toLowerCase() !== user.email.toLowerCase()) {
      return res.status(403).json({ success: false, message: 'Not authorized to sync this task' });
    }

    if (!task.isReferralTask) {
      return res.status(400).json({ success: false, message: 'This is not a referral task' });
    }

    if (task.status === 'completed' || task.status === 'approved') {
      return res.json({
        success: true,
        message: 'Task already submitted for review',
        referralProgress: task.referralProgress,
        referralTarget: task.referralTarget,
        remaining: 0,
        readyToSubmit: false,   // already submitted — button na dikhao
        task
      });
    }

    const referredAndPurchased = await User.countDocuments({
      referredBy: user._id,
      hasActivatedPlan: true
    });

    // ── Snapshot-based progress ──────────────────────────────────────────
    const base = task.referralBaseCount || 0;
    const actualProgress = Math.max(0, referredAndPurchased - base);

    const previousProgress = task.referralProgress;
    task.referralProgress = actualProgress;

    if (actualProgress > 0 && task.status === 'assigned') {
      task.status = 'in-progress';
      task.startedAt = task.startedAt || new Date();
    }

    await task.save();

    const remaining = Math.max(0, task.referralTarget - actualProgress);
    const readyToSubmit = actualProgress >= task.referralTarget;

    res.json({
      success: true,
      message: readyToSubmit
        ? `🎉 Target complete! ${actualProgress}/${task.referralTarget} referrals done. Ab Submit button dabao.`
        : `Progress updated: ${actualProgress}/${task.referralTarget} referrals done. ${remaining} baaki hain.`,
      progressChanged: actualProgress !== previousProgress,
      referralProgress: actualProgress,
      referralTarget: task.referralTarget,
      remaining,
      readyToSubmit,
      task
    });

  } catch (error) {
    console.error('Sync referral progress error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to sync referral progress',
      error: error.message
    });
  }
});

// MOBILE APP — Smart Submit Button Endpoint
//
//
//   REFERRAL TASK:
//
//   NORMAL / CUSTOM TASK:
//
//   ALREADY SUBMITTED / APPROVED:
//     → Block with message
router.post('/:id/submit', authenticateUser, async (req, res) => {
  try {
    const { id } = req.params;
    const { submissionData, submissionImage, userNotes } = req.body;

    const { default: UserTask } = await import('../models/UserTask.js');
    const { default: User } = await import('../models/User.js');

    const user = await User.findById(req.user.id).select('email _id').lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const task = await UserTask.findById(id);
    if (!task) {
      return res.status(404).json({
        success: false,
        message: 'Task not found'
      });
    }

    if (task.userEmail.toLowerCase() !== user.email.toLowerCase()) {
      return res.status(403).json({
        success: false,
        message: 'Not authorized to submit this task'
      });
    }

    // ── Already submitted / approved check ───────────────────────────────
    if (task.status === 'completed') {
      return res.status(400).json({
        success: false,
        canSubmit: false,
        reason: 'already_submitted',
        message: 'Task already submitted. Please wait for admin review.',
        task
      });
    }

    if (task.status === 'approved') {
      return res.status(400).json({
        success: false,
        canSubmit: false,
        reason: 'already_approved',
        message: 'Task already approved by admin.',
        task
      });
    }

    if (task.isReferralTask) {
      const referredAndPurchased = await User.countDocuments({
        referredBy: user._id,
        hasActivatedPlan: true
      });

      // ── Snapshot-based progress ────────────────────────────────────────
      const base = task.referralBaseCount || 0;
      const actualProgress = Math.max(0, referredAndPurchased - base);

      task.referralProgress = actualProgress;

      const remaining = task.referralTarget - actualProgress;

      if (actualProgress < task.referralTarget) {
        if (actualProgress > 0 && task.status === 'assigned') {
          task.status = 'in-progress';
          task.startedAt = task.startedAt || new Date();
        }
        await task.save();

        return res.status(400).json({
          success: false,
          canSubmit: false,
          reason: 'referral_incomplete',
          message: `Please complete the task first. You need ${remaining} more referral(s) who must purchase a package.`,
          referralProgress: actualProgress,
          referralTarget: task.referralTarget,
          remaining,
          task
        });
      }

      task.status = 'completed';
      task.completedAt = new Date();
      task.submissionData = submissionData || '';
      task.submissionImage = submissionImage || '';
      task.userNotes = userNotes || '';
      await task.save();

      return res.json({
        success: true,
        canSubmit: true,
        message: 'Task submitted successfully. Admin review karega.',
        task
      });
    }

    if (!task.isReferralTask) {
      if (task.status === 'assigned') {
        return res.status(400).json({
          success: false,
          canSubmit: false,
          reason: 'task_not_started',
          message: 'Please complete the task first before submitting.',
          task
        });
      }
    }

    // ── SUBMIT ────────────────────────────────────────────────────────────
    task.status = 'completed';
    task.completedAt = new Date();
    task.submissionData = submissionData || '';
    task.submissionImage = submissionImage || '';
    task.userNotes = userNotes || '';

    await task.save();

    res.json({
      success: true,
      canSubmit: true,
      message: 'Task submitted successfully. Admin review karega.',
      task
    });

  } catch (error) {
    console.error('Submit task error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to submit task',
      error: error.message
    });
  }
});

export default router;
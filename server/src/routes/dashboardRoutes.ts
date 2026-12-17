import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getUserAuditLogs } from '../services/auditLogService.js';
import { getDashboardOverview, getSecurityNotifications } from '../services/dashboardService.js';

export const dashboardRouter = Router();

dashboardRouter.get('/overview', requireAuth, async (req, res, next) => {
  try {
    const overview = await getDashboardOverview(req.user!.id);
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

dashboardRouter.get('/logs', requireAuth, async (req, res, next) => {
  try {
    const limitParam = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50;
    const resultParam =
      req.query.result === 'success' || req.query.result === 'denied'
        ? req.query.result
        : undefined;
    const eventTypeParam =
      typeof req.query.eventType === 'string' && req.query.eventType.trim()
        ? req.query.eventType.trim()
        : undefined;

    const logs = await getUserAuditLogs(req.user!.id, {
      limit,
      result: resultParam,
      eventType: eventTypeParam,
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

dashboardRouter.get('/notifications', requireAuth, async (req, res, next) => {
  try {
    const notifications = await getSecurityNotifications(req.user!.id);
    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

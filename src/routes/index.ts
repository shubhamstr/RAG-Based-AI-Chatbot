import { Router } from 'express';
import { config } from '../config';
import uploadRoutes from './upload.routes';
import chatRoutes from './chat.routes';
import viewRoutes from './view.routes';
import authRoutes from './auth.routes';

const router = Router();

// Health check endpoint
router.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'Server is running',
    vectorDb: config.vectorDb.provider,
    timestamp: new Date().toISOString(),
  });
});

router.use('/api/auth', authRoutes);
router.use('/api', uploadRoutes);
router.use('/api', chatRoutes);
router.use('/', viewRoutes);

export default router;

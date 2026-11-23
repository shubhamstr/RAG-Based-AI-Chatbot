import { Router, Request, Response } from 'express';
import path from 'path';
import { config } from '../config';

const router = Router();

// Fallback / root route serving upload landing page
router.get('/', (req: Request, res: Response) => {
  res.sendFile(path.join(config.publicDir, 'index.html'));
});

// Chat page route
router.get('/chat', (req: Request, res: Response) => {
  res.sendFile(path.join(config.publicDir, 'chat.html'));
});

// Password login page route
router.get('/login', (req: Request, res: Response) => {
  res.sendFile(path.join(config.publicDir, 'login.html'));
});

// Logout route
router.get('/logout', (req: Request, res: Response) => {
  res.setHeader('Set-Cookie', 'rag_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  res.redirect('/login');
});

export default router;


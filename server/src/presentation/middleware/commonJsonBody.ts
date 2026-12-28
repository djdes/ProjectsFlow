import express, { type RequestHandler } from 'express';

// Routes with their own, larger body limit; they parse the body after authentication
// (or rate-limiting for public intake submissions with base64 screenshots).
const OWN_BODY_PATHS = [
  '/api/ai/stt',
  '/api/ai/transcribe',
  '/api/agent/stt',
  '/api/agent/transcribe',
  '/api/ai/text-jobs',
  '/api/admin/seo/records',
  '/api/admin/seo/report-file',
  '/api/public/intake',
];
const json = express.json({ limit: '256kb' });

export const commonJsonBody: RequestHandler = (req, res, next) => {
  const path = req.path;
  if (OWN_BODY_PATHS.some((own) => path === own || path.startsWith(`${own}/`))) return next();
  json(req, res, next);
};

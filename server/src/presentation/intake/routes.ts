import express, { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  MAX_INTAKE_FIELDS,
  MAX_INTAKE_SCREENSHOTS,
  MAX_INTAKE_SCREENSHOT_BYTES,
  buildIntakePublicUrl,
  type IntakeExtraFieldValue,
} from '../../domain/intake/IntakeForm.js';
import { IntakeAttachmentInvalidError } from '../../domain/intake/errors.js';
import type { ManageIntakeForms, IntakeFormWithMeta } from '../../application/intake/ManageIntakeForms.js';
import type {
  IntakeScreenshotInput,
  SubmitIntakeForm,
} from '../../application/intake/SubmitIntakeForm.js';
import type { TrackIntakeSubmission } from '../../application/intake/TrackIntakeSubmission.js';
import type { InMemoryRateLimiter } from '../../infrastructure/ratelimit/InMemoryRateLimiter.js';
import { requireAuth } from '../middleware/requireAuth.js';

const fieldSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  type: z.enum(['text', 'textarea', 'select']),
  required: z.boolean().optional(),
  placeholder: z.string().trim().max(160).optional(),
  options: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
});

const createFormSchema = z.object({
  title: z.string().trim().min(1).max(160),
  slug: z.string().trim().max(80).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
  enabled: z.boolean().optional(),
  autoTriageAi: z.boolean().optional(),
  fields: z.array(fieldSchema).max(MAX_INTAKE_FIELDS).optional(),
});

const updateFormSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  slug: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(2000).optional().nullable(),
  enabled: z.boolean().optional(),
  autoTriageAi: z.boolean().optional(),
  fields: z.array(fieldSchema).max(MAX_INTAKE_FIELDS).optional(),
});

const base64ScreenshotSchema = z.object({
  filename: z.string().max(200).optional(),
  mimeType: z.string().min(1).max(100),
  dataBase64: z.string().min(1),
});

const extraFieldValueSchema = z.object({
  label: z.string().trim().min(1).max(120),
  value: z.string().trim().max(2000),
});

const jsonSubmitSchema = z.object({
  title: z.string(),
  details: z.string(),
  submitterName: z.string().optional().nullable(),
  submitterEmail: z.string().optional().nullable(),
  extraFields: z.array(extraFieldValueSchema).max(MAX_INTAKE_FIELDS).optional(),
  pageUrl: z.string().optional().nullable(),
  website: z.unknown().optional(),
  honeypot: z.unknown().optional(),
  screenshots: z.array(base64ScreenshotSchema).max(MAX_INTAKE_SCREENSHOTS + 1).optional(),
});

function serializeForm(form: IntakeFormWithMeta) {
  return {
    id: form.id,
    projectId: form.projectId,
    slug: form.slug,
    title: form.title,
    description: form.description,
    enabled: form.enabled,
    autoTriageAi: form.autoTriageAi,
    fields: form.fields,
    submissionCount: form.submissionCount,
    publicUrl: form.publicUrl,
    widgetSnippet: form.widgetSnippet,
    createdAt: form.createdAt.toISOString(),
    updatedAt: form.updatedAt.toISOString(),
  };
}

export function projectIntakeRouter(deps: { readonly manage: ManageIntakeForms }): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/:projectId/intake-forms', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const projectId = String(req.params.projectId);
      const forms = await deps.manage.list(projectId, req.user!.id);
      res.json({ forms: forms.map(serializeForm) });
    } catch (e) {
      next(e);
    }
  });

  router.post('/:projectId/intake-forms', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const projectId = String(req.params.projectId);
      const body = createFormSchema.parse(req.body);
      const form = await deps.manage.create({
        projectId,
        userId: req.user!.id,
        title: body.title,
        slug: body.slug,
        description: body.description,
        enabled: body.enabled,
        autoTriageAi: body.autoTriageAi,
        fields: body.fields,
      });
      res.status(201).json({ form: serializeForm(form) });
    } catch (e) {
      next(e);
    }
  });

  router.patch(
    '/:projectId/intake-forms/:formId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = String(req.params.projectId);
        const formId = String(req.params.formId);
        const body = updateFormSchema.parse(req.body);
        const form = await deps.manage.update({
          projectId,
          userId: req.user!.id,
          formId,
          title: body.title,
          slug: body.slug,
          description: body.description,
          enabled: body.enabled,
          autoTriageAi: body.autoTriageAi,
          fields: body.fields,
        });
        res.json({ form: serializeForm(form) });
      } catch (e) {
        next(e);
      }
    },
  );

  router.delete(
    '/:projectId/intake-forms/:formId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = String(req.params.projectId);
        const formId = String(req.params.formId);
        await deps.manage.remove(projectId, req.user!.id, formId);
        res.status(204).end();
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}

type PublicIntakeRouterDeps = {
  readonly manage: ManageIntakeForms;
  readonly submit: SubmitIntakeForm;
  readonly track: TrackIntakeSubmission;
  readonly rateLimiter: InMemoryRateLimiter;
  readonly appUrl: string;
};

const SUBMIT_LIMIT_PER_SLUG_WINDOW = 5;
const SUBMIT_WINDOW_MS = 10 * 60 * 1000;
const SUBMIT_LIMIT_PER_IP_HOUR = 20;
const SUBMIT_HOUR_MS = 60 * 60 * 1000;
const TRACK_LIMIT_PER_MINUTE = 60;
const TRACK_MINUTE_MS = 60 * 1000;

const uploadScreenshots = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_INTAKE_SCREENSHOT_BYTES,
    files: MAX_INTAKE_SCREENSHOTS,
    fields: 30,
    fieldSize: 32 * 1024,
  },
}).array('screenshots', MAX_INTAKE_SCREENSHOTS);

const largeJsonParser = express.json({ limit: '16mb' });

function parseBodyForSubmit(req: Request, res: Response, next: NextFunction): void {
  const ct = (req.headers['content-type'] ?? '').toLowerCase();
  if (ct.startsWith('multipart/form-data')) {
    uploadScreenshots(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      next();
    });
    return;
  }
  largeJsonParser(req, res, next);
}

function decodeBase64Screenshots(
  items: ReadonlyArray<{ readonly filename?: string; readonly mimeType: string; readonly dataBase64: string }>,
): IntakeScreenshotInput[] {
  return items.map((item, idx) => {
    const rawBase64 = item.dataBase64.replace(/^data:[^;]+;base64,/i, '').trim();
    const estimatedBytes = Math.floor((rawBase64.length * 3) / 4);
    if (estimatedBytes > MAX_INTAKE_SCREENSHOT_BYTES + 1024) {
      throw new IntakeAttachmentInvalidError(
        'too_large',
        `Размер скриншота превышает ${Math.round(MAX_INTAKE_SCREENSHOT_BYTES / 1024 / 1024)} МБ`,
      );
    }
    const data = Buffer.from(rawBase64, 'base64');
    return {
      filename: item.filename?.trim() || `screenshot-${idx + 1}.png`,
      mimeType: item.mimeType,
      data,
    };
  });
}

function parseExtraFieldsFromMultipart(raw: unknown): readonly IntakeExtraFieldValue[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    const checked = z.array(extraFieldValueSchema).max(MAX_INTAKE_FIELDS).safeParse(parsed);
    return checked.success ? checked.data : [];
  } catch {
    return [];
  }
}

function resolveWidgetOrigin(req: Request, configuredAppUrl: string): string {
  const host = req.get('host');
  if (host && configuredAppUrl.includes('localhost')) {
    return `${req.protocol}://${host}`;
  }
  return configuredAppUrl.replace(/\/+$/, '');
}

function buildWidgetScript(formUrl: string, defaultLabel: string): string {
  const urlLit = JSON.stringify(formUrl);
  const labelLit = JSON.stringify(defaultLabel);
  return `(function(){
  var FORM_URL=${urlLit};
  var DEFAULT_LABEL=${labelLit};
  var KEY='__pfIntakeWidget:'+FORM_URL;
  if(window[KEY])return;
  window[KEY]=true;
  var scriptEl=document.currentScript;
  var label=(scriptEl&&scriptEl.getAttribute('data-label'))||DEFAULT_LABEL||'Обратная связь';
  var accent=(scriptEl&&scriptEl.getAttribute('data-color'))||'#0F77D4';
  var pos=(scriptEl&&scriptEl.getAttribute('data-position'))==='left'?'left':'right';
  function mount(){
    var root=document.createElement('div');
    root.setAttribute('data-pf-intake-widget','1');
    var btn=document.createElement('button');
    btn.type='button';
    btn.textContent=label;
    btn.setAttribute('aria-label',label);
    btn.style.cssText='position:fixed;bottom:20px;'+pos+':20px;z-index:2147483000;border:0;border-radius:999px;padding:10px 18px;font:500 14px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#fff;background:'+accent+';box-shadow:0 8px 24px rgba(0,0,0,0.2);cursor:pointer;';
    var overlay=document.createElement('div');
    overlay.style.cssText='position:fixed;inset:0;z-index:2147483001;display:none;align-items:flex-end;justify-content:'+(pos==='left'?'flex-start':'flex-end')+';padding:20px;background:rgba(15,23,42,0.45);';
    var panel=document.createElement('div');
    panel.style.cssText='position:relative;width:min(440px,100%);height:min(680px,calc(100vh - 40px));background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.28);display:flex;flex-direction:column;';
    var closeBtn=document.createElement('button');
    closeBtn.type='button';
    closeBtn.textContent='×';
    closeBtn.setAttribute('aria-label','Закрыть');
    closeBtn.style.cssText='position:absolute;top:10px;right:10px;z-index:2;width:30px;height:30px;border:0;border-radius:999px;background:rgba(0,0,0,0.08);color:#111;font-size:20px;line-height:1;cursor:pointer;';
    var iframe=document.createElement('iframe');
    iframe.title=label;
    iframe.style.cssText='width:100%;height:100%;border:0;background:transparent;';
    var loaded=false;
    function open(){
      if(!loaded){
        var sep=FORM_URL.indexOf('?')===-1?'?':'&';
        iframe.src=FORM_URL+sep+'embed=1&page='+encodeURIComponent(window.location.href);
        loaded=true;
      }
      overlay.style.display='flex';
    }
    function close(){overlay.style.display='none';}
    btn.addEventListener('click',open);
    closeBtn.addEventListener('click',close);
    overlay.addEventListener('click',function(ev){if(ev.target===overlay)close();});
    document.addEventListener('keydown',function(ev){if(ev.key==='Escape'&&overlay.style.display==='flex')close();});
    panel.appendChild(closeBtn);
    panel.appendChild(iframe);
    overlay.appendChild(panel);
    root.appendChild(btn);
    root.appendChild(overlay);
    document.body.appendChild(root);
  }
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',mount);}else{mount();}
})();
`;
}

export function publicIntakeRouter(deps: PublicIntakeRouterDeps): Router {
  const router = Router();

  router.get('/:slug', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const slug = String(req.params.slug ?? '');
      const form = await deps.manage.getPublicForm(slug);
      if (!form) {
        res.status(404).json({ error: 'intake_form_not_found', message: 'Форма не найдена' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ form });
    } catch (e) {
      next(e);
    }
  });

  router.post(
    '/:slug/submit',
    (req: Request, res: Response, next: NextFunction) => {
      const slug = String(req.params.slug ?? '').trim().toLowerCase();
      const ip = req.ip ?? 'unknown';
      const slugAllowed = deps.rateLimiter.hit(
        `intake-sub:slug:${ip}:${slug}`,
        SUBMIT_LIMIT_PER_SLUG_WINDOW,
        SUBMIT_WINDOW_MS,
      );
      const ipAllowed = deps.rateLimiter.hit(
        `intake-sub:ip:${ip}`,
        SUBMIT_LIMIT_PER_IP_HOUR,
        SUBMIT_HOUR_MS,
      );
      if (!slugAllowed || !ipAllowed) {
        res.status(429).json({
          error: 'rate_limited',
          message: 'Слишком много отправок. Попробуйте чуть позже.',
        });
        return;
      }
      next();
    },
    parseBodyForSubmit,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const slug = String(req.params.slug ?? '');
        const ct = (req.headers['content-type'] ?? '').toLowerCase();

        if (ct.startsWith('multipart/form-data')) {
          const rawBody = (req.body ?? {}) as Record<string, unknown>;
          const files = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
          const screenshots: IntakeScreenshotInput[] = files.map((f) => ({
            filename: f.originalname,
            mimeType: f.mimetype,
            data: f.buffer,
          }));
          const result = await deps.submit.execute({
            slug,
            title: typeof rawBody['title'] === 'string' ? rawBody['title'] : '',
            details: typeof rawBody['details'] === 'string' ? rawBody['details'] : '',
            submitterName:
              typeof rawBody['submitterName'] === 'string' ? rawBody['submitterName'] : null,
            submitterEmail:
              typeof rawBody['submitterEmail'] === 'string' ? rawBody['submitterEmail'] : null,
            extraFields: parseExtraFieldsFromMultipart(rawBody['extraFields']),
            pageUrl: typeof rawBody['pageUrl'] === 'string' ? rawBody['pageUrl'] : null,
            honeypot: rawBody['website'] ?? rawBody['honeypot'],
            screenshots,
          });
          res.status(201).json(result);
          return;
        }

        const body = jsonSubmitSchema.parse(req.body ?? {});
        const screenshots = body.screenshots
          ? decodeBase64Screenshots(body.screenshots)
          : [];
        const result = await deps.submit.execute({
          slug,
          title: body.title,
          details: body.details,
          submitterName: body.submitterName,
          submitterEmail: body.submitterEmail,
          extraFields: body.extraFields,
          pageUrl: body.pageUrl,
          honeypot: body.website ?? body.honeypot,
          screenshots,
        });
        res.status(201).json(result);
      } catch (e) {
        next(e);
      }
    },
  );

  router.get('/:slug/track/:token', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ip = req.ip ?? 'unknown';
      if (!deps.rateLimiter.hit(`intake-track:${ip}`, TRACK_LIMIT_PER_MINUTE, TRACK_MINUTE_MS)) {
        res.status(429).json({
          error: 'rate_limited',
          message: 'Слишком много запросов. Попробуйте через минуту.',
        });
        return;
      }
      const slug = String(req.params.slug ?? '');
      const token = String(req.params.token ?? '');
      const submission = await deps.track.execute(slug, token);
      if (!submission) {
        res.status(404).json({
          error: 'intake_tracking_not_found',
          message: 'Обращение не найдено',
        });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ submission });
    } catch (e) {
      next(e);
    }
  });

  router.get('/:slug/widget.js', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const slug = String(req.params.slug ?? '');
      const form = await deps.manage.getPublicForm(slug);
      if (!form) {
        res.status(404).type('application/javascript').send('/* intake form not found */\n');
        return;
      }
      const origin = resolveWidgetOrigin(req, deps.appUrl);
      const formUrl = buildIntakePublicUrl(origin, form.slug);
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(buildWidgetScript(formUrl, form.title));
    } catch (e) {
      next(e);
    }
  });

  return router;
}

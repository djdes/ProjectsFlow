import type { Express } from 'express';

// Only the reverse proxy on this machine may name the client: req.ip then takes the address it
// appended to X-Forwarded-For, not whatever the client sent. X-Forwarded-Host is dropped so host
// routing keeps relying on the Host header alone.
export function trustLocalProxy(app: Express): void {
  app.set('trust proxy', 'loopback');
  app.use((req, _res, next) => {
    delete req.headers['x-forwarded-host'];
    next();
  });
}

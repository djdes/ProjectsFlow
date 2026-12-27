import type { AuditPage, ProbeResult } from '../../domain/seo/Reports.js';
import type { PageProbe } from './ports.js';

export class SiteCheck {
  private results = new Map<string, ProbeResult>();
  private running = false;
  private total = 0;
  private started = 0;
  constructor(private readonly probe: PageProbe, private readonly clock = Date.now) {}

  status() {
    return { running: this.running, total: this.total, completed: this.results.size,
      started: this.started, results: Object.fromEntries(this.results) };
  }

  start(pages: AuditPage[]) {
    const now = this.clock();
    if (this.running || (this.started && now - this.started < 3600000)) return false;
    this.started = now;
    this.running = true;
    this.total = pages.length;
    this.results.clear();
    let next = 0;
    const run = async () => {
      while (next < pages.length) {
        const page = pages[next++]!;
        try { this.results.set(page.path, await this.probe.inspect(page)); }
        catch { this.results.set(page.path, { status: 0, ms: 0, warnings: ['Проверка не удалась'] }); }
      }
    };
    void Promise.all([run(), run(), run()]).finally(() => { this.running = false; });
    return true;
  }
}

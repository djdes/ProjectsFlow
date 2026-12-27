import type { SeoReports } from '../../application/seo/ports.js';
import { SeoError } from '../../domain/seo/Article.js';
import type { Connection, Observation, Provider, RemoteProvider, SearchEngine } from '../../domain/seo/Reports.js';
import { ProviderClient, reportError } from './providerClient.js';
import { GoogleReports } from './googleReports.js';
import { WebmasterReports } from './webmasterReports.js';
import { MetrikaReports } from './metrikaReports.js';
import { TopvisorReports } from './topvisorReports.js';

export class SearchReports implements SeoReports {
  private readonly sources;
  constructor(env: NodeJS.ProcessEnv, request: typeof fetch = fetch) {
    const client = new ProviderClient(env, request);
    this.sources = {
      google: new GoogleReports(client), webmaster: new WebmasterReports(client),
      metrika: new MetrikaReports(client), topvisor: new TopvisorReports(client),
    };
  }

  configured(): RemoteProvider[] {
    return (Object.keys(this.sources) as RemoteProvider[]).filter(key => this.sources[key].configured());
  }

  async inspect(): Promise<Connection[]> {
    return Promise.all(this.configured().map(async provider => {
      try { return await this.sources[provider].inspect(); }
      catch (error) { return { provider, ready: false, detail: reportError(error).message }; }
    }));
  }

  async submitSitemap(engine: SearchEngine) {
    if (!this.configured().includes(engine)) throw new SeoError('unavailable', 'Источник не настроен.');
    try { return await this.sources[engine].submitSitemap(); }
    catch (error) { throw reportError(error); }
  }

  async load(provider: Provider, from: string, date: string): Promise<Observation[]> {
    const source = this.configured().find(key => key === provider);
    if (!source) throw new SeoError('unavailable', 'Источник не настроен.');
    try { return await this.sources[source].load(from, date); }
    catch (error) { throw reportError(error); }
  }
}

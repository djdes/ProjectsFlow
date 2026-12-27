import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import { CATALOG_DIR, catalogLocales, catalogScript } from './catalogs.ts';
import { isTranslatable, transform } from './transform.ts';

// Translations of the interface without touching the sources: Russian texts are wrapped at build
// time (transform.ts), every language is a separate file, and the page head loads the chosen one
// before any module runs. Russian needs no file at all. See client/i18n/README.md.
export function i18n(): Plugin {
  let building = false;
  const urls: Record<string, string> = {};
  return {
    name: 'pf-i18n',
    enforce: 'pre',
    configResolved(config) {
      building = config.command === 'build';
    },
    buildStart() {
      for (const locale of catalogLocales()) {
        if (!building) {
          urls[locale] = `/__i18n/${locale}.js`;
          continue;
        }
        const source = catalogScript(locale);
        const fileName = `assets/i18n-${locale}-${createHash('sha256').update(source).digest('hex').slice(0, 8)}.js`;
        this.emitFile({ type: 'asset', fileName, source });
        urls[locale] = `/${fileName}`;
      }
    },
    transform(source, id) {
      const file = id.split('?')[0]!;
      if (!isTranslatable(file)) return null;
      const result = transform(source, file);
      if (!result?.code.hasChanged()) return null;
      return { code: result.code.toString(), map: result.code.generateMap({ source: file, hires: 'boundary' }) };
    },
    transformIndexHtml() {
      // document.write is deliberate: a parser-blocking script is guaranteed to run before the
      // deferred modules, so texts created at import time are already translated.
      // When no explicit choice exists in localStorage, detect the best match from navigator.languages
      // against offered catalogs without overriding an explicit choice or causing reloads.
      const script = `(function(){var u=${JSON.stringify(urls)};window.__PF_LOCALES__=Object.keys(u);try{var l=localStorage.getItem('pf-locale');if(!l){var ns=navigator.languages&&navigator.languages.length?navigator.languages:(navigator.language?[navigator.language]:[]);for(var i=0;i<ns.length;i++){var raw=String(ns[i]||'').trim().toLowerCase().replace(/_/g,'-');if(!raw)continue;var base=raw.split('-')[0];if(raw==='ru'||base==='ru'){l='ru';break}if(Object.prototype.hasOwnProperty.call(u,raw)){l=raw;break}if(Object.prototype.hasOwnProperty.call(u,base)){l=base;break}}}if(l&&Object.prototype.hasOwnProperty.call(u,l)){document.documentElement.lang=l;document.write('<script src="'+u[l]+'"><\\/script>')}}catch(_){}})();`;
      return [{ tag: 'script', children: script, injectTo: 'head' as const }];
    },
    configureServer(server) {
      server.watcher.add(CATALOG_DIR);
      server.middlewares.use('/__i18n', (req, res, next) => {
        const locale = /^\/([a-z]+)\.js/.exec(req.url ?? '')?.[1];
        if (!locale || !catalogLocales().includes(locale)) return next();
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(catalogScript(locale));
      });
    },
  };
}

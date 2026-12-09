import { createHash } from 'node:crypto';

/*
 * GitHub Pages lets browsers cache files for 10 minutes. After a deploy a browser could then mix cached modules with
 * new ones and fail to start. Every URL of an app file carries a version taken from the app files' contents, so a
 * deploy that changes them changes every URL at once, and one that doesn't (a catalog update) keeps the cache.
 */
const PAGE_ASSET = /(<(?:link|script)\b[^>]*\b(?:href|src)=")((?![a-z]+:|\/\/)[^"?#]+\.(?:css|js|svg))(")/g;
const MODULE_IMPORT = /(\b(?:from|import)\s*['"])(\.{1,2}\/[^'"?#]+\.js)(['"])/g;
const VERSION_LENGTH = 10;

export function contentVersion(contents) {
    const hash = createHash('sha256');
    for (const content of contents) {
        hash.update(content);
    }
    return hash.digest('hex').slice(0, VERSION_LENGTH);
}

export function versionPageAssets(html, version) {
    return html.replace(PAGE_ASSET, (match, before, url, after) => `${before}${url}?v=${version}${after}`);
}

/** Modules are cached by URL, query included, so the imports inside them must carry the same version. */
export function versionModuleImports(source, version) {
    return source.replace(MODULE_IMPORT, (match, before, url, after) => `${before}${url}?v=${version}${after}`);
}

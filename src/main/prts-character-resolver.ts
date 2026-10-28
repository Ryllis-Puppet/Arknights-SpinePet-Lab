import { hydrateResolved } from "./package-manager.js";
import {
  assertPrtsUrl,
  characterPageUrl,
  parseCharacterPage,
} from "./prts.js";
import type { ResolvedCharacter } from "./types.js";

export interface PrtsCharacterPage {
  html: string;
  finalUrl: string;
}

export type PrtsCharacterPageLoader = (
  sourcePage: string,
  signal?: AbortSignal,
) => Promise<PrtsCharacterPage>;

export interface PrtsCharacterResolverOptions {
  assetsRoot: string;
  loadPage: PrtsCharacterPageLoader;
}

export class PrtsCharacterNotFoundError extends Error {
  constructor(name: string) {
    super(`PRTS 没有角色“${name}”`);
    this.name = "PrtsCharacterNotFoundError";
  }
}

export class PrtsCharacterResolver {
  constructor(private readonly options: PrtsCharacterResolverOptions) {}

  async resolve(name: string, signal?: AbortSignal): Promise<ResolvedCharacter> {
    signal?.throwIfAborted();
    const sourcePage = characterPageUrl(name);
    assertPrtsUrl(sourcePage);
    const page = await this.options.loadPage(sourcePage, signal);
    signal?.throwIfAborted();
    assertPrtsUrl(page.finalUrl);
    if (missingCharacterPage(page.html)) throw new PrtsCharacterNotFoundError(name);
    const parsed = parseCharacterPage(page.html, name);
    return hydrateResolved(
      parsed.title,
      sourcePage,
      parsed.internalId,
      this.options.assetsRoot,
      signal,
    );
  }
}

function missingCharacterPage(html: string): boolean {
  return /\b(?:class|id)=["'][^"']*\bnoarticletext\b[^"']*["']/i.test(html);
}

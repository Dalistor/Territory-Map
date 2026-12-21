// The door to the native code that draws the territory picture and opens the
// system share sheet. The presentation layer depends on the small
// `TerritoryImageSharer` port; only this file knows `NativeModules`.
import { NativeModules } from 'react-native';

import type { TerritoryImagePlan } from '../domain/territoryImage';

/**
 * Identifies this app to OSM's tile servers, as their usage policy requires.
 * Used by the map and by the native image download. `@maplibre/maplibre-react-native@11`
 * has no per-source "user agent" prop on `RasterSource`; the map applies it with
 * `TransformRequestManager.addHeader`, which rewrites a header on every request
 * matching the given host.
 */
export const OSM_USER_AGENT =
  'TerritoryMapAdmin/1.0 (+https://github.com/dalistor/territory-map)';

export interface TerritoryImageSharer {
  /**
   * Draws the plan, then opens the share sheet. Resolves once the sheet is
   * open (closing it without choosing is not an error); rejects when the
   * picture could not be built, e.g. a tile failed to download.
   */
  share(plan: TerritoryImagePlan): Promise<void>;
}

interface TerritoryImageNativeModule {
  shareImage(planJson: string): Promise<void>;
}

export const nativeTerritoryImageSharer: TerritoryImageSharer = {
  async share(plan) {
    const native = NativeModules.TerritoryImage as TerritoryImageNativeModule | undefined;
    if (native?.shareImage === undefined) {
      throw new Error('O compartilhamento de imagem não está disponível neste aparelho.');
    }
    await native.shareImage(JSON.stringify({ ...plan, userAgent: OSM_USER_AGENT }));
  },
};

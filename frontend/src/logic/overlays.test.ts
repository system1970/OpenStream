import { describe, expect, it } from 'vitest';
import { applyOverlayRules } from './overlays';

describe('applyOverlayRules', () => {
  it('appends phrase addons case-insensitively', () => {
    const result = applyOverlayRules('Codex is recording', [
      { match: 'codex', mode: 'append', replacementText: ' [badge]' },
    ]);

    expect(result.text).toBe('Codex [badge] is recording');
  });

  it('replaces whole phrases without matching inside words', () => {
    const result = applyOverlayRules('codex codec codex', [
      { match: 'codex', mode: 'replace', replacementText: 'OpenStream' },
    ]);

    expect(result.text).toBe('OpenStream codec OpenStream');
  });

  it('records triggered image assets', () => {
    const result = applyOverlayRules('say codex', [
      { match: 'codex', mode: 'inlineAsset', assetId: 'codex-mark' },
    ]);

    expect(result.triggeredAssets).toEqual([{ assetId: 'codex-mark', phrase: 'codex', mode: 'inlineAsset' }]);
  });
});

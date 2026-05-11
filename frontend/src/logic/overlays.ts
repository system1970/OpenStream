import type { OverlayRule } from '../types';

export interface OverlayApplication {
  text: string;
  triggeredAssets: Array<{ assetId: string; phrase: string; mode: OverlayRule['mode']; url?: string }>;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function applyOverlayRules(text: string, rules: OverlayRule[]): OverlayApplication {
  let nextText = text;
  const triggeredAssets: OverlayApplication['triggeredAssets'] = [];

  for (const rule of rules) {
    const phrase = rule.match.trim();
    if (!phrase) continue;

    const pattern = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'gi');
    const hasMatch = pattern.test(nextText);
    pattern.lastIndex = 0;
    if (!hasMatch) continue;

    if (rule.assetId) {
      triggeredAssets.push({ assetId: rule.assetId, phrase, mode: rule.mode, url: rule.replacementText });
    }

    if (rule.mode === 'replace') {
      nextText = nextText.replace(pattern, rule.replacementText ?? '');
    }

    if (rule.mode === 'append') {
      nextText = nextText.replace(pattern, (match) => `${match}${rule.replacementText ?? ''}`);
    }
  }

  return { text: nextText.replace(/\s+/g, ' ').trim(), triggeredAssets };
}

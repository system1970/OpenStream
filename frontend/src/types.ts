export type BBox = [number, number, number, number];

export interface CaptionEvent {
  type?: 'caption';
  id: string;
  text: string;
  startTime: number;
  duration: number;
  isFinal: boolean;
  words?: Array<{ text: string; startTime: number; endTime: number }>;
}

export interface SpeechDebugEvent {
  type: 'speech_debug';
  provider: string;
  status: string;
  detail?: string | null;
  chunksSent?: number | null;
  bytesSent?: number | null;
  transcriptsReceived?: number | null;
  latencyMs?: number | null;
  rms?: number | null;
  model?: string | null;
}

export interface VisionSubject {
  label: string;
  bbox: BBox;
  confidence?: number;
}

export interface VisionGroundingEvent {
  frameTime: number;
  subjects: VisionSubject[];
  debug?: {
    provider: string;
    latencyMs: number;
    fallback: boolean;
    model?: string | null;
    requestId?: string | null;
    promptHash?: string | null;
    promptPreview?: string | null;
    error?: string | null;
    rawPreview?: string | null;
  } | null;
}

export type OverlayMode = 'replace' | 'append' | 'inlineAsset' | 'popupAsset';

export interface OverlayRule {
  match: string;
  mode: OverlayMode;
  replacementText?: string;
  assetId?: string;
  style?: Record<string, string | number>;
}

export interface ShaderUniform {
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

export interface ShaderDefinition {
  id: string;
  label: string;
  fragmentSource: string;
  uniforms: Record<string, ShaderUniform>;
}

export interface CaptionStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  textColor: string;
  strokeColor: string;
  strokeWidth: number;
  backgroundColor: string;
  maxLines: number;
  align: CanvasTextAlign;
  safeArea: number;
}

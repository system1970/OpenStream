import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Captions, Download, FileVideo, Pause, Play, Radio, SlidersHorizontal, Square, Video } from 'lucide-react';
import { connectCaptionSocket, connectVisionSocket, sendAudioChunk, sendAudioEnd, sendDevelopmentTranscript } from './api/realtime';
import { drawOverlay } from './render/overlayRenderer';
import { WebGLVideoRenderer } from './render/webglRenderer';
import { getShaderDefinition, shaderRegistry } from './shaders/registry';
import type { CaptionEvent, CaptionStyle, OverlayRule, SpeechDebugEvent, VisionGroundingEvent } from './types';

const stage = { width: 1920, height: 1080 };
const frameBufferWidth = 1280;
const frameBufferFps = 24;

interface BufferedFrame {
  bitmap: ImageBitmap;
  capturedAt: number;
}

const defaultCaptionStyle: CaptionStyle = {
  fontFamily: '"IBM Plex Mono", "Courier New", monospace',
  fontSize: 52,
  fontWeight: 700,
  textColor: '#f4f1e8',
  strokeColor: '#0b0d0d',
  strokeWidth: 8,
  backgroundColor: 'rgba(11, 13, 13, 0.64)',
  maxLines: 2,
  align: 'center',
  safeArea: 72,
};

const defaultRules: OverlayRule[] = [
  { match: 'codex', mode: 'inlineAsset', replacementText: '/assets/codex-color.svg', assetId: 'codex' },
  { match: 'claude', mode: 'inlineAsset', replacementText: '/assets/claudecode-color.svg', assetId: 'claude' },
];

const defaultLfmPrompt = 'Inspect the image and detect only the livestream creator\'s visible face. Provide result as valid JSON and no markdown: [{"label": "face", "bbox": [x1,y1,x2,y2]}]. The bbox must tightly surround the face, not the full body. Coordinates must be normalized to 0-1. If no face is visible, return [].';

export function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const shaderCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const recordingCanvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGLVideoRenderer | null>(null);
  const recorderRef = useRef<MediaRecorder | undefined>(undefined);
  const recordedChunksRef = useRef<Blob[]>([]);
  const micStreamRef = useRef<MediaStream | undefined>(undefined);
  const captionSocketRef = useRef<WebSocket | undefined>(undefined);
  const visionSocketRef = useRef<WebSocket | undefined>(undefined);
  const audioContextRef = useRef<AudioContext | undefined>(undefined);
  const audioProcessorRef = useRef<ScriptProcessorNode | undefined>(undefined);
  const lfmInFlightRef = useRef(false);
  const delayFramesRef = useRef<BufferedFrame[]>([]);
  const delayCaptureCanvasRef = useRef<HTMLCanvasElement | undefined>(undefined);
  const delayCapturePendingRef = useRef(false);
  const lastDelayCaptureAtRef = useRef(0);
  const speechActiveRef = useRef(false);
  const lastVoiceAtRef = useRef(0);
  const sentEndForSilenceRef = useRef(true);
  const geminiEnabledRef = useRef(true);
  const lastMicDebugAtRef = useRef(0);
  const [sourceMode, setSourceMode] = useState<'webcam' | 'file'>('webcam');
  const [shaderId, setShaderId] = useState('greyscale-dither');
  const [uniforms, setUniforms] = useState<Record<string, number>>(() => defaultUniformsForShader(getShaderDefinition('greyscale-dither')));
  const [captionStyle, setCaptionStyle] = useState(defaultCaptionStyle);
  const [geminiEnabled, setGeminiEnabled] = useState(true);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [lfmBoxesVisible, setLfmBoxesVisible] = useState(true);
  const [outputDelayMs, setOutputDelayMs] = useState(1600);
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused' | 'ready'>('idle');
  const [caption, setCaption] = useState<CaptionEvent>();
  const [speechDebug, setSpeechDebug] = useState<SpeechDebugEvent>();
  const [localMicDebug, setLocalMicDebug] = useState<{ status: string; rms: number; chunks: number; updatedAt: number }>({
    status: 'waiting',
    rms: 0,
    chunks: 0,
    updatedAt: 0,
  });
  const [vision, setVision] = useState<VisionGroundingEvent>();
  const [status, setStatus] = useState('idle');
  const [devTranscript, setDevTranscript] = useState('OpenStream captions are live around codex.');
  const [lfmEnabled, setLfmEnabled] = useState(true);
  const [lfmPrompt, setLfmPrompt] = useState(defaultLfmPrompt);
  const [lfmPending, setLfmPending] = useState(false);
  const [lfmLastSent, setLfmLastSent] = useState<{ requestId: string; promptHash: string }>();
  const isObs = new URLSearchParams(window.location.search).get('obs') === '1';
  const shader = useMemo(() => getShaderDefinition(shaderId), [shaderId]);

  useEffect(() => {
    captionSocketRef.current = connectCaptionSocket(setCaption, setSpeechDebug);
    visionSocketRef.current = connectVisionSocket((event) => {
      lfmInFlightRef.current = false;
      setLfmPending(false);
      setVision(event);
    });
    return () => {
      captionSocketRef.current?.close();
      visionSocketRef.current?.close();
      clearDelayBuffer();
    };
  }, []);

  useEffect(() => {
    const canvas = shaderCanvasRef.current;
    if (!canvas) return;
    rendererRef.current = new WebGLVideoRenderer(canvas);
  }, []);

  useEffect(() => {
    rendererRef.current?.setShader(shader);
    setUniforms((current) => {
      const defaults = defaultUniformsForShader(shader);
      return Object.fromEntries(
        Object.entries(defaults).map(([key, value]) => [key, current[key] ?? value]),
      );
    });
  }, [shader]);

  useEffect(() => {
    let animation = 0;
    const loop = () => {
      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;
      const shaderCanvas = shaderCanvasRef.current;
      if (video && overlay && video.readyState >= 2) {
        const now = performance.now();
        captureDelayFrame(video, now);
        const delayedFrame = pickDelayedFrame(now - outputDelayMs);
        rendererRef.current?.render(delayedFrame?.bitmap ?? video, uniforms);
        drawOverlay(overlay, caption, captionStyle, vision, defaultRules, lfmBoxesVisible, captionsEnabled);
        if (shaderCanvas) {
          drawRecordingComposite(shaderCanvas, overlay);
        }
      }
      animation = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(animation);
  }, [caption, captionStyle, captionsEnabled, lfmBoxesVisible, outputDelayMs, uniforms, vision]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!lfmEnabled) return;
      sendLfmFrame();
    }, 1000);
    return () => window.clearInterval(interval);
  }, [lfmEnabled, lfmPrompt]);

  useEffect(() => {
    geminiEnabledRef.current = geminiEnabled;
    if (geminiEnabled) return;
    if (speechActiveRef.current && !sentEndForSilenceRef.current) {
      sendAudioEnd(captionSocketRef.current);
    }
    speechActiveRef.current = false;
    sentEndForSilenceRef.current = true;
  }, [geminiEnabled]);

  function sendLfmFrame(force = false) {
    const video = videoRef.current;
    const socket = visionSocketRef.current;
    if (!video || video.readyState < 2 || !socket || socket.readyState !== WebSocket.OPEN) return;
    if (!force && lfmInFlightRef.current) return;

    const requestId = crypto.randomUUID();
    const promptHash = hashString(lfmPrompt);
    lfmInFlightRef.current = true;
    setLfmPending(true);
    setLfmLastSent({ requestId, promptHash });
    socket.send(JSON.stringify({
      type: 'frame',
      requestId,
      frameTime: video.currentTime,
      width: video.videoWidth,
      height: video.videoHeight,
      image: captureFrameDataUrl(video),
      prompt: lfmPrompt,
    }));
  }

  async function startWebcam() {
    setSourceMode('webcam');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1920, height: 1080 }, audio: true });
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      attachAudioStreamer(stream);
      micStreamRef.current = stream;
      setStatus('webcam live');
    }
  }

  function loadFile(file: File) {
    setSourceMode('file');
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.src = URL.createObjectURL(file);
      videoRef.current.loop = true;
      videoRef.current.play();
      setStatus(file.name);
    }
  }

  function startRecording() {
    const canvas = recordingCanvasRef.current;
    if (!canvas) return;
    const stream = canvas.captureStream(30);
    micStreamRef.current?.getAudioTracks().forEach((track) => stream.addTrack(track));
    const mimeType = pickRecordingMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recordedChunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        recordedChunksRef.current.push(event.data);
      }
    };
    recorder.onstop = () => setRecordingState('ready');
    recorder.start(1000);
    recorderRef.current = recorder;
    setRecordingState('recording');
  }

  function pauseOrResumeRecording() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === 'recording') {
      recorder.pause();
      setRecordingState('paused');
    } else if (recorder.state === 'paused') {
      recorder.resume();
      setRecordingState('recording');
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  }

  function saveRecording() {
    if (recordedChunksRef.current.length === 0) return;
    const type = recordedChunksRef.current[0].type || 'video/webm';
    const blob = new Blob(recordedChunksRef.current, { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    link.href = url;
    link.download = `openstream-${timestamp}.webm`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function attachAudioStreamer(stream: MediaStream) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const context = new AudioContextClass();
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const rms = calculateRms(input);
      const now = performance.now();
      const hasVoice = rms > 0.012;
      if (now - lastMicDebugAtRef.current > 180) {
        lastMicDebugAtRef.current = now;
        setLocalMicDebug((current) => ({
          status: hasVoice ? 'voice' : 'listening',
          rms,
          chunks: current.chunks,
          updatedAt: now,
        }));
      }
      if (!geminiEnabledRef.current) return;
      if (hasVoice) {
        speechActiveRef.current = true;
        lastVoiceAtRef.current = now;
        sentEndForSilenceRef.current = false;
      }

      const keepSending = speechActiveRef.current && now - lastVoiceAtRef.current < 650;
      if (hasVoice || keepSending) {
        sendAudioChunk(captionSocketRef.current, input, context.sampleRate, rms);
        setLocalMicDebug((current) => ({ ...current, chunks: current.chunks + 1, updatedAt: now }));
        return;
      }

      if (speechActiveRef.current && !sentEndForSilenceRef.current) {
        sendAudioEnd(captionSocketRef.current);
        sentEndForSilenceRef.current = true;
        speechActiveRef.current = false;
      }
    };
    source.connect(processor);
    processor.connect(context.destination);
    audioContextRef.current = context;
    audioProcessorRef.current = processor;
  }

  return (
    <main className={isObs ? 'obs-shell' : 'app-shell'}>
      <section className="stage-wrap" aria-label="OpenStream output stage">
        <canvas ref={shaderCanvasRef} width={stage.width} height={stage.height} className="stage-canvas" />
        <canvas ref={overlayCanvasRef} width={stage.width} height={stage.height} className="stage-canvas overlay" />
        <canvas ref={recordingCanvasRef} width={stage.width} height={stage.height} className="recording-canvas" />
        <video ref={videoRef} playsInline muted className="hidden-video" />
        {!caption && <div className="stage-mark">OpenStream</div>}
      </section>

      {!isObs && (
        <aside className="control-dock">
          <div className="brand-row">
            <div>
              <p>OpenStream</p>
              <span>{status}</span>
            </div>
            <Radio size={22} />
          </div>

          <div className="panel">
            <h2><Video size={18} /> Recording</h2>
            <div className="recording-controls">
              <button onClick={startRecording} disabled={recordingState === 'recording' || recordingState === 'paused'}>
                <Radio size={17} /> Record
              </button>
              <button onClick={pauseOrResumeRecording} disabled={recordingState !== 'recording' && recordingState !== 'paused'}>
                {recordingState === 'paused' ? <Play size={17} /> : <Pause size={17} />}
                {recordingState === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button onClick={stopRecording} disabled={recordingState !== 'recording' && recordingState !== 'paused'}>
                <Square size={17} /> Stop
              </button>
              <button onClick={saveRecording} disabled={recordingState !== 'ready' && recordedChunksRef.current.length === 0}>
                <Download size={17} /> Save
              </button>
            </div>
            <p className="microcopy">Recording captures the shader output, captions, and overlays.</p>
          </div>

          <div className="panel">
            <h2><Camera size={18} /> Source</h2>
            <div className="segmented">
              <button className={sourceMode === 'webcam' ? 'active' : ''} onClick={startWebcam}><Camera size={17} /> Webcam</button>
              <label className={sourceMode === 'file' ? 'active file-button' : 'file-button'}>
                <FileVideo size={17} /> Video File
                <input type="file" accept="video/*" onChange={(event) => event.target.files?.[0] && loadFile(event.target.files[0])} />
              </label>
            </div>
          </div>

          <div className="panel">
            <h2><SlidersHorizontal size={18} /> Shader</h2>
            <select value={shaderId} onChange={(event) => setShaderId(event.target.value)}>
              {shaderRegistry.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            {Object.entries(shader.uniforms).map(([key, uniform]) => (
              <label className="range-row" key={key}>
                <span>{uniform.label}</span>
                <input
                  type="range"
                  min={uniform.min}
                  max={uniform.max}
                  step={uniform.step}
                  value={uniforms[key] ?? uniform.defaultValue}
                  onChange={(event) => setUniforms((current) => ({ ...current, [key]: Number(event.target.value) }))}
                />
              </label>
            ))}
          </div>

          <div className="panel">
            <h2><Captions size={18} /> Captions</h2>
            <textarea value={devTranscript} onChange={(event) => setDevTranscript(event.target.value)} />
            <button onClick={() => sendDevelopmentTranscript(captionSocketRef.current, devTranscript)}>Send Caption</button>
            <label className="range-row">
              <span>Font size</span>
              <input type="range" min="32" max="82" value={captionStyle.fontSize} onChange={(event) => setCaptionStyle({ ...captionStyle, fontSize: Number(event.target.value) })} />
            </label>
            <label className="range-row">
              <span>Safe area</span>
              <input type="range" min="24" max="160" value={captionStyle.safeArea} onChange={(event) => setCaptionStyle({ ...captionStyle, safeArea: Number(event.target.value) })} />
            </label>
            <label className="range-row">
              <span>Output delay {Math.round(outputDelayMs / 100) / 10}s</span>
              <input type="range" min="0" max="4000" step="100" value={outputDelayMs} onChange={(event) => setOutputDelayMs(Number(event.target.value))} />
            </label>
            <label className="toggle-row">
              <input type="checkbox" checked={captionsEnabled} onChange={(event) => setCaptionsEnabled(event.target.checked)} />
              <span>Show Gemini captions</span>
            </label>
          </div>

          <div className="panel telemetry">
            <h2><Captions size={18} /> Gemini Live</h2>
            <label className="toggle-row first-toggle">
              <input type="checkbox" checked={geminiEnabled} onChange={(event) => setGeminiEnabled(event.target.checked)} />
              <span>Send mic audio to Gemini</span>
            </label>
            <dl>
              <div>
                <dt>Mic</dt>
                <dd className={localMicDebug.status === 'voice' ? 'ok' : ''}>{localMicDebug.status}</dd>
              </div>
              <div>
                <dt>Local RMS</dt>
                <dd>{localMicDebug.updatedAt ? localMicDebug.rms.toFixed(4) : '-'}</dd>
              </div>
              <div>
                <dt>Local chunks</dt>
                <dd>{localMicDebug.chunks}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd className={speechDebug?.status.includes('error') ? 'warn' : 'ok'}>{geminiEnabled ? (speechDebug?.status ?? 'waiting') : 'paused'}</dd>
              </div>
              <div>
                <dt>Chunks</dt>
                <dd>{speechDebug?.chunksSent ?? '-'}</dd>
              </div>
              <div>
                <dt>Bytes</dt>
                <dd>{speechDebug?.bytesSent ?? '-'}</dd>
              </div>
              <div>
                <dt>Texts</dt>
                <dd>{speechDebug?.transcriptsReceived ?? '-'}</dd>
              </div>
              <div>
                <dt>RMS</dt>
                <dd>{typeof speechDebug?.rms === 'number' ? speechDebug.rms.toFixed(4) : '-'}</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>{speechDebug?.model ?? '-'}</dd>
              </div>
            </dl>
            {speechDebug?.detail && <pre>{speechDebug.detail}</pre>}
          </div>

          <div className="panel telemetry">
            <h2><Radio size={18} /> LFM Debug</h2>
            <div className="lfm-controls">
              <button className={lfmEnabled ? 'active' : ''} onClick={() => setLfmEnabled((enabled) => !enabled)}>
                {lfmEnabled ? <Pause size={17} /> : <Play size={17} />}
                {lfmEnabled ? 'Pause LFM' : 'Resume LFM'}
              </button>
              <button onClick={() => sendLfmFrame(true)}>Run once</button>
            </div>
            <label className="toggle-row">
              <input type="checkbox" checked={lfmBoxesVisible} onChange={(event) => setLfmBoxesVisible(event.target.checked)} />
              <span>Show LFM box</span>
            </label>
            <label className="prompt-editor">
              <span>Grounding prompt</span>
              <textarea value={lfmPrompt} onChange={(event) => setLfmPrompt(event.target.value)} />
            </label>
            <dl>
              <div>
                <dt>Status</dt>
                <dd className={vision?.debug?.fallback ? 'warn' : 'ok'}>
                  {!lfmEnabled ? 'paused' : lfmPending ? 'waiting for LFM' : vision?.debug ? (vision.debug.fallback ? 'fallback' : 'live') : 'waiting'}
                </dd>
              </div>
              <div>
                <dt>Latency</dt>
                <dd>{vision?.debug ? `${vision.debug.latencyMs} ms` : '-'}</dd>
              </div>
              <div>
                <dt>Boxes</dt>
                <dd>{vision?.subjects.length ?? 0}</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>{vision?.debug?.model ?? '-'}</dd>
              </div>
              <div>
                <dt>Prompt</dt>
                <dd title={vision?.debug?.promptPreview ?? ''}>
                  {vision?.debug?.promptHash ?? lfmLastSent?.promptHash ?? '-'}
                </dd>
              </div>
              <div>
                <dt>Request</dt>
                <dd>{vision?.debug?.requestId ?? lfmLastSent?.requestId ?? '-'}</dd>
              </div>
            </dl>
            {(vision?.debug?.error || vision?.debug?.rawPreview) && (
              <pre>{vision.debug.error ?? vision.debug.rawPreview}</pre>
            )}
          </div>
        </aside>
      )}
    </main>
  );

  function captureDelayFrame(video: HTMLVideoElement, now: number) {
    if (outputDelayMs <= 0) return;
    if (delayCapturePendingRef.current) return;
    if (now - lastDelayCaptureAtRef.current < 1000 / frameBufferFps) return;

    const sourceWidth = video.videoWidth || stage.width;
    const sourceHeight = video.videoHeight || stage.height;
    const width = Math.min(frameBufferWidth, sourceWidth);
    const height = Math.max(1, Math.round((sourceHeight / sourceWidth) * width));
    const canvas = delayCaptureCanvasRef.current ?? document.createElement('canvas');
    delayCaptureCanvasRef.current = canvas;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;

    delayCapturePendingRef.current = true;
    lastDelayCaptureAtRef.current = now;
    context.drawImage(video, 0, 0, width, height);
    createImageBitmap(canvas)
      .then((bitmap) => {
        delayFramesRef.current.push({ bitmap, capturedAt: now });
        pruneDelayBuffer(performance.now());
      })
      .catch(() => undefined)
      .finally(() => {
        delayCapturePendingRef.current = false;
      });
  }

  function pickDelayedFrame(targetTime: number): BufferedFrame | undefined {
    const frames = delayFramesRef.current;
    if (frames.length === 0) return undefined;
    let selected = frames[0];
    for (const frame of frames) {
      if (frame.capturedAt <= targetTime) {
        selected = frame;
      } else {
        break;
      }
    }
    return selected;
  }

  function pruneDelayBuffer(now: number) {
    const keepAfter = now - Math.max(outputDelayMs + 900, 1200);
    const frames = delayFramesRef.current;
    while (frames.length > 0 && frames[0].capturedAt < keepAfter) {
      frames.shift()?.bitmap.close();
    }
    while (frames.length > 140) {
      frames.shift()?.bitmap.close();
    }
  }

  function clearDelayBuffer() {
    delayFramesRef.current.forEach((frame) => frame.bitmap.close());
    delayFramesRef.current = [];
  }

  function drawRecordingComposite(shaderCanvas: HTMLCanvasElement, overlayCanvas: HTMLCanvasElement) {
    const canvas = recordingCanvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(shaderCanvas, 0, 0, canvas.width, canvas.height);
    context.drawImage(overlayCanvas, 0, 0, canvas.width, canvas.height);
  }
}

function captureFrameDataUrl(video: HTMLVideoElement): string | undefined {
  const width = 512;
  const height = Math.max(1, Math.round((video.videoHeight / Math.max(video.videoWidth, 1)) * width));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  context.drawImage(video, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.72);
}

function hashString(value: string): string {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(31, hash) + value.charCodeAt(index) | 0;
  }
  return Math.abs(hash).toString(16).padStart(8, '0');
}

function calculateRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let total = 0;
  for (const sample of samples) {
    total += sample * sample;
  }
  return Math.sqrt(total / samples.length);
}

function pickRecordingMimeType(): string {
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? '';
}

function defaultUniformsForShader(shader: ReturnType<typeof getShaderDefinition>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(shader.uniforms).map(([key, uniform]) => [key, uniform.defaultValue]),
  );
}

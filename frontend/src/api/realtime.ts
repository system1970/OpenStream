import type { CaptionEvent, SpeechDebugEvent, VisionGroundingEvent } from '../types';

export function connectCaptionSocket(onCaption: (event: CaptionEvent) => void, onDebug?: (event: SpeechDebugEvent) => void): WebSocket {
  const socket = new WebSocket('ws://localhost:8710/ws/captions');
  socket.addEventListener('message', (message) => {
    const event = JSON.parse(message.data);
    if (event.type === 'speech_debug') {
      onDebug?.(event);
      return;
    }
    onCaption(event);
  });
  return socket;
}

export function connectVisionSocket(onGrounding: (event: VisionGroundingEvent) => void): WebSocket {
  const socket = new WebSocket('ws://localhost:8710/ws/vision');
  socket.addEventListener('message', (message) => onGrounding(JSON.parse(message.data)));
  return socket;
}

export function sendDevelopmentTranscript(socket: WebSocket | undefined, text: string): void {
  if (!socket || socket.readyState !== WebSocket.OPEN || !text.trim()) return;
  socket.send(JSON.stringify({ type: 'transcript', text }));
}

export function sendAudioChunk(socket: WebSocket | undefined, samples: Float32Array, sampleRate: number, rms: number): void {
  if (!socket || socket.readyState !== WebSocket.OPEN || samples.length === 0) return;
  socket.send(JSON.stringify({
    type: 'audio_pcm16',
    data: floatSamplesToPcm16Base64(samples, sampleRate, 16000),
    sampleRate: 16000,
    rms,
  }));
}

export function sendAudioEnd(socket: WebSocket | undefined): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'audio_end' }));
}

function floatSamplesToPcm16Base64(samples: Float32Array, sampleRate: number, targetRate: number): string {
  const step = sampleRate / targetRate;
  const outputLength = Math.max(1, Math.floor(samples.length / step));
  const bytes = new Uint8Array(outputLength * 2);
  let sourceIndex = 0;
  for (let outputIndex = 0; outputIndex < outputLength; outputIndex += 1) {
    const sample = Math.max(-1, Math.min(1, samples[Math.floor(sourceIndex)] ?? 0));
    const value = sample >= 0 ? sample * 32767 : sample * 32768;
    const intValue = Math.trunc(value);
    bytes[outputIndex * 2] = intValue & 0xff;
    bytes[outputIndex * 2 + 1] = (intValue >> 8) & 0xff;
    sourceIndex += step;
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

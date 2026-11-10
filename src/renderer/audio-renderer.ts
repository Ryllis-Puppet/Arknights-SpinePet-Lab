import type { VoicePlaybackRequest } from "../main/voice/voice-coordinator";

type Command = { id: string; type: "verify" | "warm" | "play" | "stop" | "volume"; bytes?: Uint8Array; request?: VoicePlaybackRequest; volume?: number; resourceId?: string };
declare global { interface Window { spinePetAudio: { onCommand(listener: (command: Command) => void): () => void; reply(value: unknown): void } } }

const context = new AudioContext();
const gain = context.createGain();
gain.connect(context.destination);
const cache = new Map<string, AudioBuffer>();
let source: AudioBufferSourceNode | null = null;
let media: HTMLAudioElement | null = null;
let mediaNode: MediaElementAudioSourceNode | null = null;
let mediaUrl: string | null = null;
let current: VoicePlaybackRequest | null = null;
let tail = Promise.resolve();
let generation = 0;
let stopping: Promise<void> | null = null;
let masterVolume: number | undefined;

function clear(): void {
  if (source) { source.onended = null; try { source.stop(); } catch { /* already ended */ } source.disconnect(); source = null; }
  if (media) { media.onended = null; media.onerror = null; media.pause(); media.removeAttribute("src"); media.load(); media = null; }
  mediaNode?.disconnect(); mediaNode = null;
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  mediaUrl = null;
  current = null;
}

function stop(): Promise<void> {
  if (stopping) return stopping;
  if (!source && !media) return Promise.resolve();
  gain.gain.cancelScheduledValues(context.currentTime);
  gain.gain.setValueAtTime(gain.gain.value, context.currentTime);
  gain.gain.linearRampToValueAtTime(0, context.currentTime + 0.08);
  stopping = new Promise<void>(resolve => setTimeout(resolve, 85)).then(clear).finally(() => { stopping = null; });
  return stopping;
}

async function decode(bytes: Uint8Array): Promise<AudioBuffer> {
  if (!bytes.byteLength || bytes.byteLength > 20 * 1024 * 1024) throw new Error("size");
  const buffer = await context.decodeAudioData(new Uint8Array(bytes).buffer);
  if (!Number.isFinite(buffer.duration) || buffer.duration <= 0 || buffer.duration > 180) throw new Error("duration");
  return buffer;
}

async function bufferFor(id: string, bytes: Uint8Array): Promise<AudioBuffer> {
  const existing = cache.get(id);
  if (existing) { cache.delete(id); cache.set(id, existing); return existing; }
  const buffer = await decode(bytes);
  const size = buffer.length * buffer.numberOfChannels * 4;
  if (size <= 24 * 1024 * 1024) {
    const total = () => [...cache.values()].reduce((sum, b) => sum + b.length * b.numberOfChannels * 4, 0);
    while (cache.size >= 6 || total() + size > 24 * 1024 * 1024) cache.delete(cache.keys().next().value!);
    cache.set(id, buffer);
  }
  return buffer;
}

function ended(): void {
  const receipt = current;
  clear();
  if (receipt) window.spinePetAudio.reply({ ended: receipt });
}

async function execute(command: Command, revision: number): Promise<unknown> {
  if (command.type === "stop") { await stop(); return null; }
  if (!command.bytes) throw new Error("missing bytes");
  if (command.type === "verify") {
    const buffer = await decode(command.bytes);
    return { duration: buffer.duration, pcmBytes: buffer.length * buffer.numberOfChannels * 4 };
  }
  if (command.type === "warm") {
    if (!command.resourceId) throw new Error("missing resource");
    await bufferFor(command.resourceId, command.bytes); return null;
  }
  const request = command.request;
  if (!request || !Number.isFinite(request.volume) || request.volume < 0 || request.volume > 1) throw new Error("invalid request");
  await stop();
  await context.resume();
  if (revision !== generation) throw new Error("invalidated play");
  const buffer = await bufferFor(request.resourceId, command.bytes);
  if (revision !== generation) throw new Error("invalidated play");
  gain.gain.cancelScheduledValues(context.currentTime);
  gain.gain.setValueAtTime(masterVolume ?? request.volume, context.currentTime);
  current = request;
  if (buffer.length * buffer.numberOfChannels * 4 <= 24 * 1024 * 1024) {
    source = context.createBufferSource(); source.buffer = buffer; source.connect(gain); source.onended = ended; source.start();
  } else {
    mediaUrl = URL.createObjectURL(new Blob([new Uint8Array(command.bytes)]));
    media = new Audio(mediaUrl); mediaNode = context.createMediaElementSource(media); mediaNode.connect(gain);
    media.onended = ended; media.onerror = playbackFailed; await media.play();
  }
  return null;
}

window.spinePetAudio.onCommand(command => {
  if (command.type === "volume") {
    if (typeof command.volume !== "number" || !Number.isFinite(command.volume) || command.volume < 0 || command.volume > 1) {
      window.spinePetAudio.reply({ id: command.id, error: "invalid volume" }); return;
    }
    masterVolume = command.volume;
    if (current && !stopping) { gain.gain.cancelScheduledValues(context.currentTime); gain.gain.setTargetAtTime(command.volume, context.currentTime, 0.01); }
    window.spinePetAudio.reply({ id: command.id, result: null }); return;
  }
  if (command.type === "stop") {
    generation++;
    void stop().then(() => window.spinePetAudio.reply({ id: command.id, result: null }));
    return;
  }
  const revision = command.type === "play" ? ++generation : generation;
  tail = tail.then(async () => {
    try { window.spinePetAudio.reply({ id: command.id, result: await execute(command, revision) }); }
    catch { if (command.type === "play") clear(); window.spinePetAudio.reply({ id: command.id, error: "audio failed" }); }
  });
});
function playbackFailed(): void { const receipt = current; clear(); if (receipt) window.spinePetAudio.reply({ failed: receipt }); }
navigator.mediaDevices?.addEventListener("devicechange", () => {
  generation++;
  const receipt = current;
  void stop().then(() => { if (receipt) window.spinePetAudio.reply({ failed: receipt }); });
});
window.addEventListener("unload", () => { clear(); cache.clear(); void context.close(); });

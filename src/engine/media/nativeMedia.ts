/**
 * Desktop media conversion through the native FFmpeg the installers bundle (see
 * src-tauri/src/media_jobs.rs). The file is copied into a job folder in chunks, converted
 * on disk, and read back in chunks, so its size is bounded by the disk, not by memory or
 * by WebAssembly. The browser build never loads this module.
 */
import type { MediaOptions, TaskResult } from '../types.ts';
import { explainFfmpegFailure, MEDIA_MIME } from './codecArgs.ts';
import { replaceExtension } from '../../utils/fileUtils.ts';
import { getErrorMessage } from '../../utils/errorUtils.ts';
import { getNativeCapabilities } from '../../utils/nativeCapabilities.ts';

const CHUNK_BYTES = 8 * 1024 * 1024;

interface MediaJobOutcome {
  success: boolean;
  cancelled: boolean;
  outputSize: number;
  encoder: string;
  hardwareAccelerated: boolean;
  log: string[];
}

interface MediaJobProgress {
  jobId: string;
  ratio: number;
  timeMs: number;
}

let available: Promise<boolean> | null = null;

/** True when the desktop app can run an FFmpeg (bundled or installed). */
export function nativeMediaAvailable(): Promise<boolean> {
  available ??= getNativeCapabilities()
    .then((caps) => Boolean(caps?.ffmpeg_cli_available))
    .catch(() => false);
  return available;
}

const cancelledError = () => new Error('Conversion cancelled.');

export async function convertWithNativeFfmpeg(
  file: File | Blob,
  fileName: string,
  options: MediaOptions,
  onProgress?: (ratio: number, timeMs?: number) => void,
  signal?: AbortSignal
): Promise<TaskResult<Blob>> {
  const startTime = performance.now();
  const { invoke } = await import('@tauri-apps/api/core');
  const { listen } = await import('@tauri-apps/api/event');
  const targetExt = options.targetFormat.toLowerCase().replace(/^\./, '');

  let jobId: string | null = null;
  let unlisten: (() => void) | undefined;
  const cancel = () => {
    if (jobId) invoke('media_job_cancel', { jobId }).catch(() => {});
  };
  signal?.addEventListener('abort', cancel);

  try {
    if (signal?.aborted) throw cancelledError();
    jobId = await invoke<string>('media_job_create', { fileName });

    // 1. Copy the file into the job folder: 0 → 30 %.
    for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
      if (signal?.aborted) throw cancelledError();
      const chunk = new Uint8Array(await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
      await invoke('media_job_append', chunk, { headers: { 'x-job-id': jobId } });
      onProgress?.(0.3 * Math.min(1, (offset + chunk.byteLength) / file.size));
    }

    // 2. Convert: 30 → 90 %.
    const id = jobId;
    unlisten = await listen<MediaJobProgress>('media-job-progress', ({ payload }) => {
      if (payload.jobId === id) onProgress?.(0.3 + 0.6 * payload.ratio, payload.timeMs);
    });
    const outcome = await invoke<MediaJobOutcome>('media_job_run', {
      jobId,
      options: {
        targetFormat: targetExt,
        bitrate: options.bitrate,
        startTime: options.trim?.startTime,
        endTime: options.trim?.endTime,
        losslessTrim: options.losslessTrim,
      },
    });
    if (outcome.cancelled || signal?.aborted) throw cancelledError();
    if (!outcome.success) {
      const reason = explainFfmpegFailure(outcome.log) ?? 'the codec may be unsupported or the file damaged';
      throw new Error(`FFmpeg could not convert this file: ${reason}.`);
    }

    // 3. Read the result back: 90 → 100 %.
    const parts: ArrayBuffer[] = [];
    for (let offset = 0; offset < outcome.outputSize; offset += CHUNK_BYTES) {
      if (signal?.aborted) throw cancelledError();
      parts.push(await invoke<ArrayBuffer>('media_job_read', { jobId, offset, length: CHUNK_BYTES }));
      onProgress?.(0.9 + 0.1 * Math.min(1, (offset + CHUNK_BYTES) / outcome.outputSize));
    }
    const outputMimeType = MEDIA_MIME[targetExt] || 'application/octet-stream';
    const data = new Blob(parts, { type: outputMimeType });

    return {
      taskId: `native_media_${Date.now()}`,
      success: true,
      data,
      outputFileName: replaceExtension(fileName, targetExt),
      outputMimeType,
      durationMs: Math.round(performance.now() - startTime),
      originalSize: file.size,
      resultSize: data.size,
    };
  } catch (err: unknown) {
    return {
      taskId: `native_media_${Date.now()}`,
      success: false,
      error: getErrorMessage(err, 'Native media conversion failed.'),
      durationMs: Math.round(performance.now() - startTime),
    };
  } finally {
    signal?.removeEventListener('abort', cancel);
    unlisten?.();
    if (jobId) invoke('media_job_cleanup', { jobId }).catch(() => {});
  }
}

import type {
  MediaOptions,
  TaskResult,
} from '../types.ts';
import { replaceExtension } from '../../utils/fileUtils.ts';
import { toBlobURL } from '@ffmpeg/util';
import type { FFmpeg } from '@ffmpeg/ffmpeg';
import { getErrorMessage } from '../../utils/errorUtils.ts';
import { codecArgs, explainFfmpegFailure, MEDIA_MIME } from './codecArgs.ts';
import { oversizeError, webLimitsApply, WEB_LIMITS } from '../webLimits.ts';
import { isTauriEnvironment } from '../platform.ts';

const MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  gif: 'image/gif',
};

class FFmpegService {
  private ffmpeg: FFmpeg | null = null;
  private isLoaded = false;
  private isLoading = false;
  private loadPromise: Promise<void> | null = null;
  /** Blob URLs of the core, kept so a fresh core after a failure loads without refetching 30 MB. */
  private coreUrls: { coreURL: string; wasmURL: string } | null = null;

  public isEngineLoaded(): boolean {
    return this.isLoaded && !!this.ffmpeg?.loaded;
  }

  /**
   * Lazy loads the FFmpeg WebAssembly core on demand.
   * Never bundled into initial page load.
   */
  async load(onProgress?: (ratio: number) => void): Promise<void> {
    if (this.isLoaded && this.ffmpeg?.loaded) return;
    if (this.isLoading && this.loadPromise) {
      return this.loadPromise;
    }

    this.isLoading = true;
    onProgress?.(0.1);

    this.loadPromise = (async () => {
      try {
        // Dynamically import @ffmpeg/ffmpeg to isolate in a separate lazy chunk
        const { FFmpeg } = await import('@ffmpeg/ffmpeg');

        const ffmpeg = new FFmpeg();
        this.ffmpeg = ffmpeg;

        onProgress?.(0.25);

        if (!this.coreUrls) {
          const [{ default: coreAssetUrl }, { default: wasmAssetUrl }] = await Promise.all([
            import('@ffmpeg/core?url'),
            import('@ffmpeg/core/wasm?url'),
          ]);
          this.coreUrls = {
            coreURL: await toBlobURL(coreAssetUrl, 'text/javascript'),
            wasmURL: await toBlobURL(wasmAssetUrl, 'application/wasm'),
          };
        }

        onProgress?.(0.6);

        await ffmpeg.load(this.coreUrls);

        this.isLoaded = true;
        this.isLoading = false;
        onProgress?.(1.0);
      } catch (err: unknown) {
        this.isLoaded = false;
        this.isLoading = false;
        this.ffmpeg = null;
        throw new Error(
          `Failed to initialize WebAssembly FFmpeg core: ${getErrorMessage(err, 'SharedArrayBuffer or CORS issue')}`
        );
      }
    })();

    return this.loadPromise;
  }

  /**
   * Execute media conversion, audio extraction, or stream trimming
   */
  async convert(
    file: File | Blob,
    fileName: string,
    options: MediaOptions,
    onProgress?: (ratio: number, timeMs?: number) => void,
    signal?: AbortSignal
  ): Promise<TaskResult<Blob>> {
    // The desktop app converts with native FFmpeg on disk: no size or resolution limits.
    if (isTauriEnvironment()) {
      const native = await import('./nativeMedia.ts');
      if (await native.nativeMediaAvailable()) {
        return native.convertWithNativeFfmpeg(file, fileName, options, onProgress, signal);
      }
    }

    const startTime = performance.now();
    const originalSize = file.size;

    let inputFsName = '';
    let outputFsName = '';
    let progressHandler: ((event: { progress: number; time: number }) => void) | null = null;
    // Recent ffmpeg log lines, so a failure can say why instead of only giving an exit code.
    const logTail: string[] = [];
    const logHandler = ({ message }: { message: string }) => {
      logTail.push(message);
      if (logTail.length > 60) logTail.shift();
    };
    // ffmpeg.wasm does not fully reset after a failed run: the next jobs can crash with
    // "memory access out of bounds". A failed or cancelled job therefore retires the core.
    let coreTainted = false;

    try {
      if (signal?.aborted) {
        throw new Error('Operation was cancelled before execution started.');
      }
      const tooLarge = oversizeError({ name: fileName, size: file.size });
      if (tooLarge) throw new Error(tooLarge);

      // Ensure engine is loaded
      if (!this.isLoaded || !this.ffmpeg?.loaded) {
        await this.load((ratio) => onProgress?.(ratio * 0.2));
      }

      const { fetchFile } = await import('@ffmpeg/util');
      const ffmpeg = this.ffmpeg;
      if (!ffmpeg) {
        throw new Error('FFmpeg WebAssembly core failed to initialize.');
      }

      // Generate safe unique virtual filesystem names
      const safeBase = `media_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const inputExt = (fileName.split('.').pop() || 'tmp').toLowerCase();
      const targetExt = options.targetFormat.toLowerCase().replace(/^\./, '');
      inputFsName = `${safeBase}_in.${inputExt}`;
      outputFsName = `${safeBase}_out.${targetExt}`;

      onProgress?.(0.25);

      // Write file into virtual memory filesystem
      const fileBytes = await fetchFile(file);
      await ffmpeg.writeFile(inputFsName, fileBytes, { signal });

      onProgress?.(0.35);

      // Setup real-time progress handler
      progressHandler = ({ progress, time }: { progress: number; time: number }) => {
        // time is in microseconds
        const timeMs = Math.round(time / 1000);
        const ratio = 0.35 + Math.min(0.6, Math.max(0, progress) * 0.6);
        onProgress?.(ratio, timeMs);
      };
      ffmpeg.on('progress', progressHandler);
      ffmpeg.on('log', logHandler);

      // Construct FFmpeg arguments
      const args: string[] = [];

      // Trimming parameters
      const hasTrim =
        options.trim &&
        (options.trim.startTime !== undefined || options.trim.endTime !== undefined);

      const isSameContainer = inputExt === targetExt;
      const useLosslessTrim =
        hasTrim && isSameContainer && options.losslessTrim !== false;

      if (hasTrim) {
        if (options.trim?.startTime !== undefined && options.trim.startTime > 0) {
          args.push('-ss', options.trim.startTime.toString());
        }
        if (options.trim?.endTime !== undefined && options.trim.endTime > 0) {
          args.push('-to', options.trim.endTime.toString());
        }
      }

      // Input file
      args.push('-i', inputFsName);

      // Codec and encoding logic
      if (useLosslessTrim) {
        // Stream copy: avoids re-encoding latency entirely
        args.push('-c', 'copy');
      } else {
        // Encoder settings per container live in codecArgs (shared with tests). The browser
        // build saves video at up to 720p; the desktop app keeps the source resolution.
        args.push(
          ...codecArgs(targetExt, options.bitrate || '192k', {
            maxShortSide: webLimitsApply() ? WEB_LIMITS.maxVideoShortSide : undefined,
          })
        );
      }

      // Output file
      args.push(outputFsName);

      // Run FFmpeg execution
      coreTainted = true;
      const exitCode = await ffmpeg.exec(args, undefined, { signal });
      coreTainted = exitCode !== 0;

      if (exitCode !== 0) {
        const reason = explainFfmpegFailure(logTail);
        throw new Error(`FFmpeg could not convert this file: ${reason ?? `exit code ${exitCode}; the codec may be unsupported or the file damaged`}.`);
      }

      onProgress?.(0.95);

      // Read output file
      const rawData = await ffmpeg.readFile(outputFsName, undefined, { signal });
      const dataBytes =
        rawData instanceof Uint8Array
          ? rawData
          : new TextEncoder().encode(rawData as string);

      const outputMimeType = MEDIA_MIME[targetExt] || MIME_MAP[targetExt] || 'application/octet-stream';
      const outputBlob = new Blob([dataBytes as Uint8Array<ArrayBuffer>], { type: outputMimeType });

      const outputFileName = replaceExtension(fileName, targetExt);
      const durationMs = Math.round(performance.now() - startTime);

      onProgress?.(1.0);

      return {
        taskId: `media_${Date.now()}`,
        success: true,
        data: outputBlob,
        outputFileName,
        outputMimeType,
        durationMs,
        originalSize,
        resultSize: outputBlob.size,
      };
    } catch (err: unknown) {
      const durationMs = Math.round(performance.now() - startTime);
      const message = getErrorMessage(err, 'Media conversion failed.');
      return {
        taskId: `media_${Date.now()}`,
        success: false,
        error: /memory access out of bounds|RuntimeError|unreachable/i.test(message)
          ? 'The FFmpeg engine crashed on this file (it may be too large for browser memory, or damaged). The engine has been restarted; try again.'
          : message,
        durationMs,
      };
    } finally {
      // Clean up progress event listener
      if (progressHandler && this.ffmpeg) {
        this.ffmpeg.off('progress', progressHandler);
      }
      this.ffmpeg?.off('log', logHandler);

      if (coreTainted) {
        // Start the next job on a fresh core; its virtual files go with the old one.
        this.terminate();
        inputFsName = '';
        outputFsName = '';
      }

      // Memory cleanup: Delete virtual filesystem files to prevent WASM heap bloat
      if (inputFsName && this.ffmpeg) {
        try {
          await this.ffmpeg.deleteFile(inputFsName);
        } catch {
          // Ignore deletion error if file was never created
        }
      }
      if (outputFsName && this.ffmpeg) {
        try {
          await this.ffmpeg.deleteFile(outputFsName);
        } catch {
          // Ignore deletion error
        }
      }
    }
  }

  /**
   * Terminate and release WebAssembly memory immediately
   */
  terminate(): void {
    if (this.ffmpeg) {
      try {
        this.ffmpeg.terminate();
      } catch {}
      this.ffmpeg = null;
      this.isLoaded = false;
      this.isLoading = false;
      this.loadPromise = null;
    }
  }
}

export const ffmpegService = new FFmpegService();

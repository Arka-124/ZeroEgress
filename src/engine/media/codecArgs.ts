/**
 * FFmpeg encoder settings for every output container the app offers. Each entry uses an
 * encoder compiled into the bundled ffmpeg.wasm core (native encoders plus x264, libvpx,
 * libvorbis, libopus, libmp3lame and libtheora). AV1/AMR encoders are not included, so
 * those formats are only offered as inputs; AV1 video cannot be decoded either (see
 * explainFfmpegFailure).
 */

export const AUDIO_TARGETS = ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'opus', 'flac', 'aiff', 'wma', 'ac3', 'au', 'weba'] as const;
export const VIDEO_TARGETS = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'flv', 'wmv', '3gp', 'm4v', 'mpeg', 'mpg', 'ts', 'ogv', 'gif'] as const;

export type AudioTarget = (typeof AUDIO_TARGETS)[number];
export type VideoTarget = (typeof VIDEO_TARGETS)[number];

export function isAudioTarget(ext: string): ext is AudioTarget {
  return (AUDIO_TARGETS as readonly string[]).includes(ext);
}

export function isVideoTarget(ext: string): ext is VideoTarget {
  return (VIDEO_TARGETS as readonly string[]).includes(ext);
}

export const MEDIA_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  opus: 'audio/ogg; codecs=opus',
  flac: 'audio/flac',
  aiff: 'audio/aiff',
  wma: 'audio/x-ms-wma',
  ac3: 'audio/ac3',
  au: 'audio/basic',
  weba: 'audio/webm',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  flv: 'video/x-flv',
  wmv: 'video/x-ms-wmv',
  '3gp': 'video/3gpp',
  m4v: 'video/x-m4v',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  ts: 'video/mp2t',
  ogv: 'video/ogg',
  gif: 'image/gif',
  png: 'image/png',
  jpg: 'image/jpeg',
};

/**
 * Scale filter for re-encoded video. It rounds both sides down to even numbers (H.264 and
 * the other 4:2:0 encoders reject odd sizes) and, given `maxShortSide`, shrinks the frame
 * until its shorter side fits: 1080p and 4K become 720p, portrait video keeps its shape,
 * smaller video is never enlarged.
 */
export function videoScaleFilter(maxShortSide?: number): string {
  if (!maxShortSide) return 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  const factor = `min(1\\,${maxShortSide}/min(iw\\,ih))`;
  return `scale=trunc(iw*${factor}/2)*2:trunc(ih*${factor}/2)*2`;
}

export interface CodecArgOptions {
  /** Cap for the shorter side of re-encoded video (the browser build's 720p limit). */
  maxShortSide?: number;
}

/** Encoder arguments for converting to `target` (without input/output file names). */
export function codecArgs(target: string, bitrate = '192k', options: CodecArgOptions = {}): string[] {
  const scale = ['-vf', videoScaleFilter(options.maxShortSide)];
  switch (target) {
    // ---------------------------------------------------------------- audio
    case 'mp3':
      return ['-vn', '-c:a', 'libmp3lame', '-b:a', bitrate];
    case 'wav':
      return ['-vn', '-c:a', 'pcm_s16le'];
    case 'aac':
      return ['-vn', '-c:a', 'aac', '-b:a', bitrate, '-f', 'adts'];
    case 'm4a':
      return ['-vn', '-c:a', 'aac', '-b:a', bitrate, '-movflags', '+faststart', '-f', 'ipod'];
    case 'ogg':
      return ['-vn', '-c:a', 'libvorbis', '-b:a', bitrate];
    case 'opus':
      return ['-vn', '-c:a', 'libopus', '-b:a', bitrate, '-f', 'ogg'];
    case 'flac':
      return ['-vn', '-c:a', 'flac'];
    case 'aiff':
      return ['-vn', '-c:a', 'pcm_s16be', '-f', 'aiff'];
    case 'wma':
      return ['-vn', '-c:a', 'wmav2', '-b:a', bitrate, '-f', 'asf'];
    case 'ac3':
      return ['-vn', '-c:a', 'ac3', '-b:a', bitrate === '192k' ? '384k' : bitrate];
    case 'au':
      return ['-vn', '-c:a', 'pcm_s16be', '-f', 'au'];
    case 'weba':
      return ['-vn', '-c:a', 'libopus', '-b:a', bitrate, '-f', 'webm'];
    // ---------------------------------------------------------------- video
    case 'mp4':
    case 'mov':
    case 'm4v':
      return [...scale, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', ...(target === 'm4v' ? ['-f', 'mp4'] : [])];
    case 'mkv':
      return [...scale, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k'];
    case 'ts':
      return [...scale, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-f', 'mpegts'];
    case '3gp':
      return ['-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-vf', 'scale=-2:min(ih\\,480)', '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-ar', '22050', '-f', '3gp'];
    case 'webm':
      return [...scale, '-c:v', 'libvpx', '-b:v', '1M', '-crf', '10', '-c:a', 'libvorbis', '-b:a', '160k'];
    case 'ogv':
      return [...scale, '-c:v', 'libtheora', '-q:v', '7', '-c:a', 'libvorbis', '-q:a', '5'];
    case 'avi':
      return [...scale, '-c:v', 'mpeg4', '-q:v', '4', '-c:a', 'libmp3lame', '-b:a', '192k'];
    case 'flv':
      return [...scale, '-c:v', 'flv1', '-q:v', '4', '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100'];
    case 'wmv':
      return [...scale, '-c:v', 'wmv2', '-q:v', '4', '-c:a', 'wmav2', '-b:a', '160k', '-f', 'asf'];
    case 'mpeg':
    case 'mpg':
      return [...scale, '-c:v', 'mpeg2video', '-q:v', '4', '-c:a', 'mp2', '-b:a', '192k', '-f', 'mpeg'];
    case 'png':
    case 'jpg':
      // A representative still: the thumbnail filter picks the most typical of the first frames.
      return ['-an', '-vf', 'thumbnail=60', '-frames:v', '1', ...(target === 'jpg' ? ['-q:v', '2'] : [])];
    case 'gif':
      // Two-pass palette for clean colours instead of the default web palette.
      return ['-an', '-vf', 'fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4'];
    default:
      throw new Error(`Converting to .${target} is not supported.`);
  }
}

/**
 * Turns the tail of an ffmpeg log into one sentence a person can act on. ffmpeg ends a failed
 * run with generic lines ("Conversion failed!", "Error marking filters as finished"), so this
 * looks for the cause above them: an input it cannot decode, a missing stream, a bad file.
 */
export function explainFfmpegFailure(log: readonly string[]): string | null {
  const decodeError = log.some((l) => /Error while decoding stream|Missing Sequence Header|Invalid data found when processing input/i.test(l));
  const codec = log.map((l) => /^\[(\w+) @ /.exec(l.trim())?.[1]).find((c): c is string => !!c && !/^(matroska|mov|mp4|in|out|graph|swscaler|AVFormatContext)/i.test(c));
  if (decodeError && codec === 'av1') {
    return 'this video is AV1, which the built-in FFmpeg cannot decode. Record or export it as H.264, VP8 or VP9 and try again';
  }
  if (log.some((l) => /Output file .* does not contain any stream|Output file #\d+ does not contain any stream/i.test(l))) {
    return 'the file has no audio or video stream that this format can hold';
  }
  if (log.some((l) => /moov atom not found|Invalid data found when processing input|EBML header parsing failed/i.test(l)) && !decodeError) {
    return 'the file is damaged or not a media file';
  }
  if (decodeError) {
    return `the ${codec ? `${codec.toUpperCase()} ` : ''}stream could not be decoded (unsupported codec or damaged data)`;
  }
  const candidates = log.filter(
    (l) =>
      /error|invalid|unknown|not found|unsupported|not supported|could not|cannot|no such|does not|failed|not divisible|must be|too (large|small|big)/i.test(l) &&
      !/^\s*(configuration|built with|lib)|conversion failed|marking filters as finished|^\s*aborted/i.test(l)
  );
  // A line tagged by the component that failed ("[libx264 @ 0x…] …") says more than the summary after it.
  const line = candidates.filter((l) => /^\s*\[[^\]]+ @ /.test(l)).pop() ?? candidates.pop();
  return line ? line.trim().replace(/^\[[^\]]+\]\s*/, '') : null;
}

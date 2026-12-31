import { LOCAL_ONLY, MediaError, runTool } from './ffmpeg.js';

export interface Probe {
  kind: 'video' | 'audio';
  durationSeconds: number;
  hasAudio: boolean;
  /** Size as displayed, after any rotation the camera recorded. */
  width?: number;
  height?: number;
  fps?: number;
}

interface FfprobeOutput {
  format?: { duration?: string };
  streams?: {
    codec_type?: string;
    disposition?: { attached_pic?: number };
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    side_data_list?: { rotation?: number }[];
  }[];
}

export function readProbe({ format, streams = [] }: FfprobeOutput): Probe {
  // Cover art in a music file is reported as a video stream.
  const video = streams.find(
    (stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic,
  );
  const hasVideo = video !== undefined;
  const hasAudio = streams.some((stream) => stream.codec_type === 'audio');
  const durationSeconds = Number(format?.duration);
  if (!(hasVideo || hasAudio) || !(durationSeconds > 0)) {
    throw new MediaError('Not a video or music file with a readable length');
  }
  const probe: Probe = { kind: hasVideo ? 'video' : 'audio', durationSeconds, hasAudio };
  if (video?.width && video.height) {
    const turned = video.side_data_list?.some(
      ({ rotation = 0 }) => Math.abs(rotation) % 180 === 90,
    );
    probe.width = turned ? video.height : video.width;
    probe.height = turned ? video.width : video.height;
  }
  const [frames, seconds] = (video?.avg_frame_rate ?? '').split('/').map(Number);
  if (frames && seconds) probe.fps = frames / seconds;
  return probe;
}

/** Checks that a file really is a still picture, and reads its size. */
export async function probeImage(file: string): Promise<{ width: number; height: number }> {
  const json = await runTool('ffprobe', [
    '-v',
    'error',
    ...LOCAL_ONLY,
    '-show_entries',
    'stream=codec_name,width,height',
    '-of',
    'json',
    file,
  ]);
  const stream = (
    JSON.parse(json) as { streams?: { codec_name?: string; width?: number; height?: number }[] }
  ).streams?.[0];
  if (!['mjpeg', 'png', 'webp'].includes(stream?.codec_name ?? '') || !stream?.width) {
    throw new MediaError('Not a JPEG, PNG or WebP picture');
  }
  return { width: stream.width, height: stream.height ?? 0 };
}

export async function probe(file: string): Promise<Probe> {
  const json = await runTool('ffprobe', [
    '-v',
    'error',
    ...LOCAL_ONLY,
    '-show_entries',
    'format=duration:stream=codec_type,width,height,avg_frame_rate:' +
      'stream_disposition=attached_pic:stream_side_data=rotation',
    '-of',
    'json',
    file,
  ]);
  return readProbe(JSON.parse(json) as FfprobeOutput);
}

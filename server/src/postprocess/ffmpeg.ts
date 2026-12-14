import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "../config.js";

const execFileAsync = promisify(execFile);

export async function runFfmpeg(args: string[]): Promise<void> {
  await execFileAsync("ffmpeg", ["-y", "-loglevel", "error", ...args], {
    maxBuffer: 10 * 1024 * 1024,
  });
}

export async function probeDuration(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ]);
  const parsed = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(parsed)) {
    throw new Error(`Could not probe duration for ${filePath}`);
  }
  return parsed;
}

export async function extractLastFrame(videoPath: string, outPng: string): Promise<string> {
  const dur = await probeDuration(videoPath);
  const seek = Math.max(0, dur - 0.12);
  await runFfmpeg(["-ss", seek.toFixed(3), "-i", videoPath, "-vframes", "1", outPng]);
  return outPng;
}

export async function concatClips(
  clip1: string,
  clip2: string,
  outMp4: string,
  xfade = 0.25,
): Promise<string> {
  const dur1 = await probeDuration(clip1);
  const offset = Math.max(0.1, Number((dur1 - xfade).toFixed(3)));
  const filterComplex = [
    "[0:v]fps=24,format=yuv420p,settb=AVTB[v0];",
    "[1:v]fps=24,format=yuv420p,settb=AVTB[v1];",
    `[v0][v1]xfade=transition=fade:duration=${xfade}:offset=${offset}[v];`,
    "[0:a]aresample=48000,aformat=channel_layouts=stereo[a0];",
    "[1:a]aresample=48000,aformat=channel_layouts=stereo[a1];",
    `[a0][a1]acrossfade=d=${xfade}[a]`,
  ].join("");

  await runFfmpeg([
    "-i",
    clip1,
    "-i",
    clip2,
    "-filter_complex",
    filterComplex,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-b:a",
    "192k",
    outMp4,
  ]);
  return outMp4;
}

export interface MasterOptions {
  addOutro?: boolean;
  addBgm?: boolean;
  outroClipPath?: string | null;
}

/**
 * Post-process Santa raw MP4:
 * - Scales to phone-ready 720x1280 @ 24fps (lanczos + subtle unsharp)
 * - Optionally crossfades the scene's reusable outro clip
 * - Optionally mixes Christmas celesta BGM with dynamic swell on outro
 * - Exports H.264/AAC MP4 with +faststart for instant web playback
 */
export async function masterVideo(
  santaMp4: string,
  outMp4: string,
  options: MasterOptions = {},
): Promise<{ outputPath: string; durationSec: number }> {
  fs.mkdirSync(path.dirname(outMp4), { recursive: true });

  const santaDur = await probeDuration(santaMp4);
  const resolvedOutroPath = options.outroClipPath || config.postprocess.outroClipPath;
  const addOutro = (options.addOutro ?? config.postprocess.enableOutro) &&
    Boolean(resolvedOutroPath) &&
    fs.existsSync(resolvedOutroPath);
  const addBgm = (options.addBgm ?? config.postprocess.enableBgm) &&
    fs.existsSync(config.postprocess.bgmFilePath);

  const inputs: string[] = [];
  let vChain = "";
  let totalDur = 0;
  let fadeStart = 0;
  let bgmIdx = 1;
  let swellStart = 0;

  if (addOutro) {
    const outroDur = await probeDuration(resolvedOutroPath);
    const xfade = 0.5;
    const offset = Number(Math.max(0.1, santaDur - xfade).toFixed(3));
    totalDur = Number((santaDur + outroDur - xfade).toFixed(3));
    fadeStart = Number(Math.max(0.5, totalDur - 1.8).toFixed(3));

    inputs.push("-i", santaMp4, "-i", resolvedOutroPath);
    vChain =
      "[0:v]scale=720:1280:flags=lanczos,unsharp=5:5:0.4:5:5:0.0,fps=24,format=yuv420p,settb=AVTB[v0];" +
      "[1:v]scale=720:1280:flags=lanczos,fps=24,format=yuv420p,settb=AVTB[v1];" +
      `[v0][v1]xfade=transition=fade:duration=${xfade}:offset=${offset},fade=t=out:st=${fadeStart}:d=1.8[v];` +
      "[0:a]aresample=48000,aformat=channel_layouts=stereo[a0];" +
      "[1:a]aresample=48000,aformat=channel_layouts=stereo[a1];" +
      `[a0][a1]acrossfade=d=${xfade}[voice]`;
    bgmIdx = 2;
    swellStart = Number(Math.max(0.5, santaDur - 0.5).toFixed(2));
  } else {
    totalDur = Number(santaDur.toFixed(3));
    fadeStart = Number(Math.max(0.5, totalDur - 1.5).toFixed(3));

    inputs.push("-i", santaMp4);
    vChain =
      `[0:v]scale=720:1280:flags=lanczos,unsharp=5:5:0.4:5:5:0.0,fps=24,format=yuv420p,fade=t=out:st=${fadeStart}:d=1.5[v];` +
      "[0:a]aresample=48000,aformat=channel_layouts=stereo[voice]";
    bgmIdx = 1;
    swellStart = Number(Math.max(0.5, totalDur - 3.0).toFixed(2));
  }

  let aChain = "";
  if (addBgm) {
    inputs.push("-i", config.postprocess.bgmFilePath);
    const swellEnd = Number((swellStart + 2.0).toFixed(2));
    aChain =
      `;[${bgmIdx}:a]atrim=0:${totalDur},asetpts=PTS-STARTPTS,` +
      `volume='if(lt(t,${swellStart}),0.14,if(lt(t,${swellEnd}),0.14+(t-${swellStart})*0.05,0.24))':eval=frame,` +
      `afade=t=in:st=0:d=1.0,afade=t=out:st=${fadeStart}:d=1.8[bgm];` +
      `[voice][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,afade=t=out:st=${fadeStart}:d=1.8[a]`;
  } else {
    aChain = `;[voice]afade=t=out:st=${fadeStart}:d=1.8[a]`;
  }

  await runFfmpeg([
    ...inputs,
    "-filter_complex",
    vChain + aChain,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-ac",
    "2",
    "-b:a",
    "192k",
    outMp4,
  ]);

  const durationSec = await probeDuration(outMp4);
  return { outputPath: outMp4, durationSec };
}

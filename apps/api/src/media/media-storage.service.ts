import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import sharp from "sharp";
import ffmpegPath from "ffmpeg-static";

const execFileAsync = promisify(execFile);

export type SniffedMedia = {
  kind: "image" | "video";
  ext: string;
  contentType: string;
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // limite de entrada
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const VIDEO_TRANSCODE_THRESHOLD = 10 * 1024 * 1024; // acima disso, comprime
const MAX_IMAGE_WIDTH = 1920;

/** Deteccao por magic bytes — nunca confia na extensao do arquivo. */
export function sniffMedia(buffer: Buffer): SniffedMedia | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { kind: "image", ext: "jpg", contentType: "image/jpeg" };
  }

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { kind: "image", ext: "png", contentType: "image/png" };
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { kind: "image", ext: "webp", contentType: "image/webp" };
  }

  // MP4/MOV: bytes 4..8 == "ftyp"
  if (buffer.length >= 12 && buffer.toString("ascii", 4, 8) === "ftyp") {
    return { kind: "video", ext: "mp4", contentType: "video/mp4" };
  }

  return null;
}

/**
 * Comprime a imagem: redimensiona para no maximo 1920px de largura e converte
 * para WebP qualidade 82 — normalmente 5 a 10x menor que o original.
 */
async function compressImage(buffer: Buffer): Promise<{ buffer: Buffer; ext: string; contentType: string }> {
  const out = await sharp(buffer)
    .rotate() // respeita EXIF
    .resize({ width: MAX_IMAGE_WIDTH, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  return { buffer: out, ext: "webp", contentType: "image/webp" };
}

/**
 * Comprime video acima de 10 MB para 720p (CRF 28). Se o ffmpeg falhar,
 * devolve o original — nunca perde o arquivo do cliente.
 */
async function maybeCompressVideo(
  buffer: Buffer,
  logger: Logger,
): Promise<{ buffer: Buffer; ext: string; contentType: string }> {
  const original = { buffer, ext: "mp4", contentType: "video/mp4" };

  if (buffer.length <= VIDEO_TRANSCODE_THRESHOLD) return original;
  if (!ffmpegPath) return original;

  let dir: string | null = null;

  try {
    dir = await mkdtemp(join(tmpdir(), "destak-ffmpeg-"));
    const input = join(dir, "in.mp4");
    const output = join(dir, "out.mp4");
    await writeFile(input, buffer);

    await execFileAsync(
      ffmpegPath,
      [
        "-y",
        "-i", input,
        "-vf", "scale='min(1280,iw)':-2",
        "-c:v", "libx264",
        "-crf", "28",
        "-preset", "veryfast",
        "-c:a", "aac",
        "-b:a", "96k",
        "-movflags", "+faststart",
        output,
      ],
      { timeout: 120_000, maxBuffer: 1024 * 1024 },
    );

    const out = await readFile(output);

    // So troca se ficou menor de verdade.
    if (out.length < buffer.length) {
      logger.log(
        `Video comprimido: ${(buffer.length / 1048576).toFixed(1)} MB -> ${(out.length / 1048576).toFixed(1)} MB`,
      );
      return { buffer: out, ext: "mp4", contentType: "video/mp4" };
    }

    return original;
  } catch (error) {
    logger.warn(
      `Falha ao comprimir video, guardando original: ${error instanceof Error ? error.message : error}`,
    );
    return original;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

@Injectable()
export class MediaStorageService {
  private readonly logger = new Logger(MediaStorageService.name);
  private client: SupabaseClient | null = null;

  private get supabase(): SupabaseClient {
    if (!this.client) {
      const url = process.env.SUPABASE_URL;
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (!url || !key || !url.startsWith("https://")) {
        throw new ServiceUnavailableException(
          "Storage não configurado: defina SUPABASE_URL (URL do projeto, ex.: https://<ref>.supabase.co), SUPABASE_SERVICE_ROLE_KEY e SUPABASE_BUCKET",
        );
      }

      this.client = createClient(url, key, { auth: { persistSession: false } });
    }

    return this.client;
  }

  isConfigured(): boolean {
    const url = process.env.SUPABASE_URL ?? "";
    return url.startsWith("https://") && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  }

  private get bucket(): string {
    return process.env.SUPABASE_BUCKET ?? "media";
  }

  async upload(
    buffer: Buffer,
    _originalName: string,
  ): Promise<{ url: string; path: string; contentType: string; size: number; originalSize: number }> {
    const sniffed = sniffMedia(buffer);

    if (!sniffed) {
      throw new ServiceUnavailableException(
        "Tipo de arquivo não suportado. Aceitos: JPEG, PNG, WebP (até 5 MB) e MP4 (até 50 MB).",
      );
    }

    const max = sniffed.kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;

    if (buffer.length > max) {
      throw new ServiceUnavailableException(
        sniffed.kind === "image" ? "Imagem acima de 5 MB" : "Vídeo acima de 50 MB",
      );
    }

    // Compressao acontece ANTES de mandar para o Storage.
    const processed =
      sniffed.kind === "image"
        ? await compressImage(buffer)
        : await maybeCompressVideo(buffer, this.logger);

    const path = `site/${Date.now()}-${randomBytes(6).toString("hex")}.${processed.ext}`;

    const { error } = await this.supabase.storage
      .from(this.bucket)
      .upload(path, processed.buffer, { contentType: processed.contentType, upsert: false });

    if (error) {
      throw new ServiceUnavailableException(
        `Falha no upload para o Storage: ${error.message}. Verifique se o bucket "${this.bucket}" existe e é público.`,
      );
    }

    const { data } = this.supabase.storage.from(this.bucket).getPublicUrl(path);

    return {
      url: data.publicUrl,
      path,
      contentType: processed.contentType,
      size: processed.buffer.length,
      originalSize: buffer.length,
    };
  }
}

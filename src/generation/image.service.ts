import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';

const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const ALLOWED_INPUT = ['image/jpeg', 'image/png', 'image/webp'];

export interface DecodedImage {
  buffer: Buffer;
  mimeType: string;
}

@Injectable()
export class ImageService {
  /** Проверяет data URL от пользователя и ужимает его до разумного размера для модели */
  async prepareInput(dataUrl: string): Promise<string> {
    const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
    if (!match)
      throw new BadRequestException('File must be sent as a data URL');

    const [, mimeType, base64] = match;
    if (!ALLOWED_INPUT.includes(mimeType)) {
      throw new BadRequestException('Only JPEG, PNG and WebP are supported');
    }
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.byteLength > MAX_INPUT_BYTES) {
      throw new BadRequestException('File is larger than 10 MB');
    }
    // The declared type comes from the file name: check the bytes, so a renamed text file is refused
    const format = await sharp(buffer).metadata().then(meta => meta.format, () => undefined);
    if (!format || !['jpeg', 'png', 'webp'].includes(format))
      throw new BadRequestException('This file is not a valid image.');

    const normalized = await sharp(buffer)
      .rotate() // учитываем EXIF-поворот с телефона
      .resize({
        width: 1536,
        height: 1536,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 90 })
      .toBuffer()
      // A damaged file can pass the header check and fail while decoding
      .catch(() => { throw new BadRequestException('This file is not a valid image.'); });

    return `data:image/jpeg;base64,${normalized.toString('base64')}`;
  }

  /** Вписывает результат в требуемый размер площадки, добирая поля белым */
  async fitTo(
    buffer: Buffer,
    width: number,
    height: number,
    /** contain: whole image on white fields (marketplace cards); cover: cropped to the chosen aspect ratio */
    fit: 'contain' | 'cover' = 'contain',
  ): Promise<DecodedImage> {
    const output = await sharp(buffer)
      .resize({ width, height, fit, background: '#ffffff' })
      .jpeg({ quality: 92 })
      .toBuffer();
    return { buffer: output, mimeType: 'image/jpeg' };
  }

  /**
   * Заголовок и подпись рисуем сами: генеративные модели пишут русский текст с ошибками.
   * Это же даёт точное соответствие требованиям площадки.
   */
  async overlayCaption(
    buffer: Buffer,
    title: string,
    subtitle: string | null,
  ): Promise<DecodedImage> {
    const image = sharp(buffer);
    const { width = 900, height = 1200 } = await image.metadata();

    const padding = Math.round(width * 0.06);
    const subtitleSize = Math.round(width * 0.045);
    const available = width - padding * 2;

    // Подбираем кегль так, чтобы заголовок уместился максимум в три строки и не вылез за поле
    let titleSize = Math.round(width * 0.075);
    let lines = this.wrapToWidth(title, available, titleSize);
    while (lines.length > 3 && titleSize > Math.round(width * 0.04)) {
      titleSize = Math.round(titleSize * 0.9);
      lines = this.wrapToWidth(title, available, titleSize);
    }
    lines = lines.slice(0, 3);
    const blockHeight =
      padding * 2 +
      lines.length * titleSize * 1.2 +
      (subtitle ? subtitleSize * 1.6 : 0);

    // A soft fade instead of a solid band: if the product reaches the top, it shows through instead of being cut off
    const fadeHeight = Math.round(blockHeight * 1.35);
    const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.94"/><stop offset="0.7" stop-color="#ffffff" stop-opacity="0.82"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient></defs>
  <rect x="0" y="0" width="${width}" height="${fadeHeight}" fill="url(#fade)"/>
  ${lines
    .map(
      (line, index) =>
        `<text x="${padding}" y="${padding + titleSize * (0.95 + index * 1.2)}" font-family="DejaVu Sans, sans-serif" font-size="${titleSize}" font-weight="700" fill="#141413">${this.escape(line)}</text>`,
    )
    .join('\n  ')}
  ${
    subtitle
      ? this.badge(padding, padding + titleSize * (lines.length * 1.2) + subtitleSize * 0.5, subtitleSize, subtitle)
      : ''
  }
</svg>`;

    const output = await image
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
      .jpeg({ quality: 92 })
      .toBuffer();
    return { buffer: output, mimeType: 'image/jpeg' };
  }

  /** The badge as a filled pill with white text, e.g. "New" or "−30%" */
  private badge(x: number, top: number, size: number, text: string): string {
    const height = Math.round(size * 1.7);
    const width = Math.round(text.length * size * 0.62 + size * 1.6);
    return `<rect x="${x}" y="${Math.round(top)}" width="${width}" height="${height}" rx="${Math.round(height / 2)}" fill="#E4572E"/>
  <text x="${x + width / 2}" y="${Math.round(top + height / 2 + size * 0.36)}" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="${size}" font-weight="700" fill="#ffffff">${this.escape(text)}</text>`;
  }

  /** width / height of an image sent as a data URL; undefined if it cannot be read */
  async ratioOf(dataUrl: string): Promise<number | undefined> {
    const match = /^data:[^;]+;base64,(.+)$/s.exec(dataUrl);
    if (!match) return undefined;
    const meta = await sharp(Buffer.from(match[1], 'base64')).metadata().catch(() => undefined);
    return meta?.width && meta.height ? meta.width / meta.height : undefined;
  }

  async describe(buffer: Buffer): Promise<{ width?: number; height?: number }> {
    const { width, height } = await sharp(buffer).metadata();
    return { width, height };
  }

  /**
   * Перенос по ширине, а не по числу символов: у кириллицы в DejaVu Sans Bold
   * средняя ширина знака примерно 0.62 кегля, заглавные шире.
   */
  private wrapToWidth(
    text: string,
    maxWidth: number,
    fontSize: number,
  ): string[] {
    const charWidth = fontSize * 0.62;
    const perLine = Math.max(6, Math.floor(maxWidth / charWidth));
    const words = text.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      if (current && (current + ' ' + word).length > perLine) {
        lines.push(current);
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  private escape(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

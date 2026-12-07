import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/** Who a gated download was prepared for. Every field ends up printed on the file. */
export interface WatermarkStamp {
  companyName: string;
  viewerName: string;
  viewerEmail: string;
  viewerCompany: string;
  issuedAt: string;
  downloadId: string;
}

export class WatermarkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WatermarkError';
  }
}

// Standard 14 fonts only encode WinAnsi, so anything outside printable Latin-1
// is replaced rather than letting pdf-lib throw on a name like "Zoë 王".
function winAnsi(value: string): string {
  return value.normalize('NFC').replace(/[^\x20-\x7e -ÿ]/g, '?');
}

export function stampLines(stamp: WatermarkStamp): { banner: string; footer: string } {
  const who = [stamp.viewerName, `<${stamp.viewerEmail}>`, stamp.viewerCompany].filter(Boolean).join(' ');
  return {
    banner: winAnsi(`CONFIDENTIAL - ${stamp.viewerEmail}`),
    footer: winAnsi(`${stamp.companyName} confidential. Prepared for ${who} on ${stamp.issuedAt.slice(0, 19).replace('T', ' ')} UTC. Ref ${stamp.downloadId}. Do not redistribute.`)
  };
}

export async function watermarkPdf(bytes: Uint8Array, stamp: WatermarkStamp): Promise<Uint8Array> {
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    // Encrypted PDFs land here too: pdf-lib cannot rewrite them safely.
    throw new WatermarkError(error instanceof Error ? error.message : 'The PDF could not be parsed');
  }
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const { banner, footer } = stampLines(stamp);
  const gray = rgb(0.35, 0.35, 0.35);

  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    // Diagonal banner across the page body, light enough to keep the report legible.
    const diagonal = Math.hypot(width, height);
    const bannerSize = Math.max(14, Math.min(48, (diagonal * 0.75) / Math.max(1, bold.widthOfTextAtSize(banner, 1))));
    const bannerWidth = bold.widthOfTextAtSize(banner, bannerSize);
    const angle = Math.atan2(height, width);
    page.drawText(banner, {
      x: width / 2 - (Math.cos(angle) * bannerWidth) / 2,
      y: height / 2 - (Math.sin(angle) * bannerWidth) / 2,
      size: bannerSize,
      font: bold,
      color: gray,
      opacity: 0.14,
      rotate: degrees((angle * 180) / Math.PI)
    });
    // Footer line, shrunk to fit narrow pages.
    const footerSize = Math.max(4, Math.min(7, ((width - 36) / Math.max(1, font.widthOfTextAtSize(footer, 1)))));
    page.drawText(footer, { x: 18, y: 10, size: footerSize, font, color: gray, opacity: 0.85 });
    page.drawText(footer, { x: 18, y: height - 14, size: footerSize, font, color: gray, opacity: 0.85 });
  }

  pdf.setSubject(footer);
  pdf.setKeywords([`ref:${stamp.downloadId}`, `recipient:${winAnsi(stamp.viewerEmail)}`]);
  pdf.setModificationDate(new Date(stamp.issuedAt));
  return pdf.save();
}

/** Plain-text and Markdown files get the same notice as a header and footer. */
export function watermarkText(bytes: Uint8Array, stamp: WatermarkStamp): Uint8Array {
  const { footer } = stampLines(stamp);
  const body = new TextDecoder().decode(bytes);
  return new TextEncoder().encode(`${footer}\n\n${body}${body.endsWith('\n') ? '' : '\n'}\n${footer}\n`);
}

export async function watermarkDocument(bytes: Uint8Array, contentType: string, stamp: WatermarkStamp): Promise<Uint8Array> {
  if (contentType === 'application/pdf') return watermarkPdf(bytes, stamp);
  if (contentType === 'text/plain' || contentType === 'text/markdown') return watermarkText(bytes, stamp);
  throw new WatermarkError(`Cannot watermark ${contentType} files`);
}

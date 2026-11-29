/**
 * Utilitas bersama untuk rendering kartu identitas QR santri (PNG Canvas) dan sanitasi HTML print template.
 */

export interface StudentCardRenderInput {
  studentId: string;
  studentName: string;
  generationName?: string | null;
  className?: string | null;
  organizationName?: string | null;
  qrDataUrl: string;
}

/**
 * Meng-escape karakter HTML sensitif untuk mencegah XSS saat menyusun HTML cetak.
 */
export function escapeHtml(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Merender kartu identitas santri beresolusi HD (600x850 px) dan memicu unduhan PNG.
 */
export async function downloadStudentCardPng({
  studentId,
  studentName,
  generationName,
  className,
  organizationName,
  qrDataUrl,
}: StudentCardRenderInput): Promise<void> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D tidak didukung browser ini.');
  }

  canvas.width = 600;
  canvas.height = 850;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  ctx.fillStyle = '#059669';
  ctx.fillRect(16, 16, canvas.width - 32, 100);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SISTEM PENGAJIAN', canvas.width / 2, 55);

  ctx.fillStyle = '#d1fae5';
  ctx.font = '600 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('GENERASI PENERUS', canvas.width / 2, 85);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(studentName, canvas.width / 2, 165);

  ctx.fillStyle = '#059669';
  ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Generasi: ${generationName || 'Santri'}`, canvas.width / 2, 200);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 14px system-ui, -apple-system, sans-serif';
  const subInfo = `${className ? `${className} • ` : ''}${organizationName || 'Kelompok Binaan'}`;
  ctx.fillText(subInfo, canvas.width / 2, 225);

  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(60, 245);
  ctx.lineTo(canvas.width - 60, 245);
  ctx.stroke();

  const qrImage = new Image();
  qrImage.crossOrigin = 'anonymous';
  qrImage.src = qrDataUrl;

  await new Promise<void>((resolve, reject) => {
    qrImage.onload = () => resolve();
    qrImage.onerror = (e) => reject(e);
  });

  const qrSize = 340;
  const qrX = (canvas.width - qrSize) / 2;
  const qrY = 275;

  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 15, qrY - 15, qrSize + 30, qrSize + 30);
  ctx.fillRect(qrX - 15, qrY - 15, qrSize + 30, qrSize + 30);

  ctx.drawImage(qrImage, qrX, qrY, qrSize, qrSize);

  ctx.fillStyle = '#475569';
  ctx.font = 'bold 12px monospace';
  ctx.fillText(`ID: ${studentId.slice(0, 18)}...`, canvas.width / 2, 665);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    'Kartu Presensi Resmi Santri • Simpan & Tunjukkan ke Pengajar',
    canvas.width / 2,
    750
  );

  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.download = `kartu-santri-${studentName.toLowerCase().replace(/\s+/g, '-')}.png`;
  link.href = dataUrl;
  link.click();
}

import crypto from 'crypto';
import { timingSafeCompare } from '@/lib/security-utils';

const MAGIC_SECRET =
  process.env.MAGIC_LINK_SECRET || 'sistem-pengajian-magic-secret-key-2026';

/**
 * Membuat token magic-link bertanda tangan HMAC untuk konfirmasi laporan kendala sesi oleh PJ Wilayah.
 */
export function generateIssueConfirmToken(
  reportId: string,
  pjUserId: string,
  expiresInHours = 72
): string {
  const exp = Math.floor(Date.now() / 1000) + expiresInHours * 3600;
  const data = `ISSUE:${reportId}:${pjUserId}:${exp}`;
  const signature = crypto
    .createHmac('sha256', MAGIC_SECRET)
    .update(data)
    .digest('hex');
  const payloadStr = Buffer.from(data).toString('base64url');
  return `${payloadStr}.${signature}`;
}

/**
 * Memverifikasi token konfirmasi laporan kendala PJ.
 */
export function verifyIssueConfirmToken(token: string): {
  valid: boolean;
  reportId?: string;
  pjUserId?: string;
  error?: string;
} {
  try {
    const [payloadStr, signature] = token.split('.');
    if (!payloadStr || !signature) {
      return { valid: false, error: 'Format tautan konfirmasi kendala tidak valid.' };
    }

    const data = Buffer.from(payloadStr, 'base64url').toString('utf-8');
    const [prefix, reportId, pjUserId, expStr] = data.split(':');

    if (prefix !== 'ISSUE' || !reportId || !pjUserId || !expStr) {
      return { valid: false, error: 'Data tautan konfirmasi kendala tidak sesuai.' };
    }

    const exp = parseInt(expStr, 10);
    if (!Number.isFinite(exp)) {
      return { valid: false, error: 'Batas waktu tautan tidak valid.' };
    }

    const expectedSignature = crypto
      .createHmac('sha256', MAGIC_SECRET)
      .update(data)
      .digest('hex');

    if (!timingSafeCompare(signature, expectedSignature)) {
      return { valid: false, error: 'Tanda tangan digital tautan tidak sah.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec > exp) {
      return {
        valid: false,
        error: 'Tautan konfirmasi kendala telah kedaluwarsa (batas aktif 72 jam).',
      };
    }

    return {
      valid: true,
      reportId,
      pjUserId,
    };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'Gagal memverifikasi tautan.' };
  }
}

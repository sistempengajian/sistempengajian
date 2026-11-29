'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import type { Html5Qrcode as Html5QrcodeType } from 'html5-qrcode';

interface UseQrCameraScannerOptions {
  elementId: string;
  onScan: (decodedText: string) => void | Promise<void>;
  onCameraError?: (message: string) => void;
  qrboxRatio?: number;
  qrboxMax?: number;
}

/**
 * Shared hook untuk siklus hidup kamera pemindai QR berbasis `html5-qrcode`
 * dengan proteksi race-condition start/stop dan teardown aman saat unmount.
 */
export function useQrCameraScanner({
  elementId,
  onScan,
  onCameraError,
  qrboxRatio = 0.7,
  qrboxMax = 240,
}: UseQrCameraScannerOptions) {
  const [isScanning, setIsScanning] = useState<boolean>(false);

  const scannerRef = useRef<Html5QrcodeType | null>(null);
  const isStartingRef = useRef<boolean>(false);
  const isUnmountedRef = useRef<boolean>(false);
  const onScanRef = useRef(onScan);
  const onCameraErrorRef = useRef(onCameraError);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    onCameraErrorRef.current = onCameraError;
  }, [onCameraError]);

  const stopScanner = useCallback(async () => {
    setIsScanning(false);
    const scanner = scannerRef.current;
    if (scanner) {
      try {
        if (scanner.isScanning) {
          await scanner.stop();
        }
        scanner.clear();
      } catch {
        // Abaikan error teardown internal html5-qrcode
      } finally {
        scannerRef.current = null;
      }
    }
  }, []);

  const startScanner = useCallback(async (): Promise<boolean> => {
    if (isStartingRef.current || isScanning) return false;

    const container =
      typeof document !== 'undefined' ? document.getElementById(elementId) : null;
    if (!container) return false;

    try {
      isStartingRef.current = true;

      if (scannerRef.current) {
        try {
          if (scannerRef.current.isScanning) {
            await scannerRef.current.stop();
          }
          scannerRef.current.clear();
        } catch {
          // Abaikan error cleanup instance lama
        } finally {
          scannerRef.current = null;
        }
      }

      const { Html5Qrcode } = await import('html5-qrcode');
      if (isUnmountedRef.current) return false;

      const scanner = new Html5Qrcode(elementId);
      scannerRef.current = scanner;

      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 15,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const size = Math.max(140, Math.min(qrboxMax, Math.floor(minEdge * qrboxRatio)));
            return { width: size, height: size };
          },
          aspectRatio: 1.0,
          videoConstraints: {
            facingMode: 'environment',
            aspectRatio: 1.0,
          },
        },
        (decodedText) => {
          void onScanRef.current(decodedText);
        },
        () => {
          // Abaikan frame tanpa QR
        }
      );

      if (isUnmountedRef.current) {
        try {
          if (scanner.isScanning) {
            await scanner.stop();
          }
          scanner.clear();
        } catch {
          // Abaikan
        } finally {
          scannerRef.current = null;
        }
        return false;
      }

      setIsScanning(true);
      return true;
    } catch (err) {
      if (!isUnmountedRef.current) {
        console.error('Camera start error:', err);
        setIsScanning(false);
        onCameraErrorRef.current?.(
          'Izin kamera ditolak atau kamera tidak ditemukan pada perangkat ini.'
        );
      }
      return false;
    } finally {
      isStartingRef.current = false;
    }
  }, [elementId, isScanning, qrboxMax, qrboxRatio]);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      const scanner = scannerRef.current;
      if (scanner) {
        try {
          if (scanner.isScanning) {
            scanner
              .stop()
              .then(() => scanner.clear())
              .catch(() => {});
          } else {
            scanner.clear();
          }
        } catch {
          // Abaikan
        } finally {
          scannerRef.current = null;
        }
      }
    };
  }, []);

  return {
    isScanning,
    startScanner,
    stopScanner,
  };
}

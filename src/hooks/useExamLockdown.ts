import { useCallback, useEffect, useRef, useState } from 'react';
import type { ViolationType } from '../types';

interface SecurityWarningState {
  active: boolean;
  reason: string;
  type: ViolationType;
}

interface UseExamLockdownOptions {
  enabled: boolean;
  onViolation: (type: ViolationType, detail: string) => void;
}

function playWarningBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(520, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.34);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Ignore audio context blocks
  }
}

export function useExamLockdown({ enabled, onViolation }: UseExamLockdownOptions) {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    () => Boolean(document.fullscreenElement)
  );
  const [fullscreenSupported, setFullscreenSupported] = useState<boolean>(true);
  const [warning, setWarning] = useState<SecurityWarningState | null>(null);
  const [shortcutToast, setShortcutToast] = useState<string | null>(null);

  const lastViolationAtRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);
  const enteredFullscreenOnceRef = useRef<boolean>(false);

  const showToast = useCallback((message: string) => {
    setShortcutToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setShortcutToast(null);
    }, 2800);
  }, []);

  const triggerViolation = useCallback(
    (type: ViolationType, detail: string, showCurtain: boolean) => {
      const now = Date.now();
      // Debounce rapid duplicate events (e.g. blur + visibilitychange within 1200ms)
      if (showCurtain && now - lastViolationAtRef.current < 1200) {
        setWarning({ active: true, reason: detail, type });
        return;
      }
      if (showCurtain) {
        lastViolationAtRef.current = now;
        playWarningBeep();
        setWarning({ active: true, reason: detail, type });
      }
      onViolation(type, detail);
    },
    [onViolation]
  );

  const enterFullscreen = useCallback(async (): Promise<boolean> => {
    try {
      if (document.fullscreenElement) {
        setIsFullscreen(true);
        enteredFullscreenOnceRef.current = true;
        return true;
      }
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
        enteredFullscreenOnceRef.current = true;
        return true;
      }
      setFullscreenSupported(false);
      return false;
    } catch {
      // Host iframe or browser policy prevented fullscreen; stay active with focus lockdown
      setFullscreenSupported(false);
      return false;
    }
  }, []);

  const dismissWarning = useCallback(async () => {
    if (fullscreenSupported && enteredFullscreenOnceRef.current && !document.fullscreenElement) {
      await enterFullscreen();
    }
    setWarning(null);
  }, [enterFullscreen, fullscreenSupported]);

  useEffect(() => {
    if (!enabled) {
      setWarning(null);
      return;
    }

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        triggerViolation(
          'TAB_SWITCH',
          'Siswa berpindah ke tab atau aplikasi lain saat ujian berlangsung.',
          true
        );
      }
    };

    const handleWindowBlur = () => {
      // Only treat blur as violation if document is still active (Alt+Tab / clicking outside window)
      window.setTimeout(() => {
        if (!document.hasFocus()) {
          triggerViolation(
            'WINDOW_BLUR',
            'Jendela ujian kehilangan fokus (membuka jendela lain atau keluar area ujian).',
            true
          );
        }
      }, 120);
    };

    const handleFullscreenChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(activeFs);
      if (activeFs) {
        enteredFullscreenOnceRef.current = true;
      } else if (enteredFullscreenOnceRef.current) {
        triggerViolation(
          'EXIT_FULLSCREEN',
          'Siswa keluar dari mode layar penuh (Fullscreen) sebelum ujian selesai.',
          true
        );
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      // Block common tab/window/devtools/clipboard shortcuts
      const blockedModKeys = ['t', 'n', 'w', 'u', 'p', 's', 'c', 'v', 'x', 'r'];
      const isDevTools =
        e.key === 'F12' ||
        (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key));
      const isPrintScreen = e.key === 'PrintScreen';
      const isAltTabHint = e.altKey && e.key === 'Tab';

      if ((mod && blockedModKeys.includes(key)) || isDevTools || isPrintScreen || isAltTabHint) {
        e.preventDefault();
        e.stopPropagation();
        const label = isDevTools
          ? 'Inspeksi elemen / DevTools dinonaktifkan selama ujian.'
          : 'Pintasan membuka tab baru, menyalin, atau mencetak diblokir selama ujian.';
        showToast(label);
        onViolation('SHORTCUT_BLOCKED', `Percobaan pintasan diblokir (${e.key})`);
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      showToast('Klik kanan dinonaktifkan selama ujian.');
    };

    const handleClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      showToast('Salin dan tempel dinonaktifkan selama ujian.');
    };

    const handleDragStart = (e: DragEvent) => {
      e.preventDefault();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleClipboard);
    document.addEventListener('cut', handleClipboard);
    document.addEventListener('paste', handleClipboard);
    document.addEventListener('dragstart', handleDragStart);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleClipboard);
      document.removeEventListener('cut', handleClipboard);
      document.removeEventListener('paste', handleClipboard);
      document.removeEventListener('dragstart', handleDragStart);
    };
  }, [enabled, onViolation, showToast, triggerViolation]);

  return {
    isFullscreen,
    fullscreenSupported,
    warning,
    shortcutToast,
    enterFullscreen,
    dismissWarning,
  };
}

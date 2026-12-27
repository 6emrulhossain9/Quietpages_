import React, { useEffect, useRef } from 'react';
import type { ThemeStyle } from '../types/journal';
import { getThemePalette } from '../utils/journalLogic';

const BAR_COUNT = 7;
// Symmetrical 7-bar vertical pill wave silhouette matching the voice recognition mark
const BASE_BAR_ENVELOPE = [0.24, 0.44, 0.68, 0.94, 0.68, 0.44, 0.24];

interface VoiceRecorderThemeTokens {
  surfaceColor: string;
  barColor: string;
  borderColor: string;
  ringColor: string;
  glowRgb: string;
  focusRingClass: string;
}

function getVoiceRecorderThemeTokens(theme: ThemeStyle): VoiceRecorderThemeTokens {
  const pal = getThemePalette(theme);
  switch (theme) {
    case 'evening-study':
      return {
        surfaceColor: pal.accentHex,
        barColor: '#1D1611',
        borderColor: 'rgba(246, 239, 230, 0.42)',
        ringColor: 'rgba(223, 198, 158, 0.65)',
        glowRgb: '223, 198, 158',
        focusRingClass: 'focus-visible:ring-[#DFC69E] focus-visible:ring-offset-[#191411]',
      };
    case 'midnight-indigo':
      return {
        surfaceColor: pal.accentHex,
        barColor: '#0E1522',
        borderColor: 'rgba(237, 242, 250, 0.4)',
        ringColor: 'rgba(200, 217, 242, 0.65)',
        glowRgb: '200, 217, 242',
        focusRingClass: 'focus-visible:ring-[#C8D9F2] focus-visible:ring-offset-[#101827]',
      };
    case 'soft-sage':
      return {
        surfaceColor: pal.accentHex,
        barColor: '#F2F7F1',
        borderColor: 'rgba(242, 247, 241, 0.34)',
        ringColor: 'rgba(36, 66, 43, 0.52)',
        glowRgb: '36, 66, 43',
        focusRingClass: 'focus-visible:ring-[#24422B] focus-visible:ring-offset-[#CAD9C6]',
      };
    case 'coastal-slate':
      return {
        surfaceColor: pal.accentHex,
        barColor: '#F2F6FA',
        borderColor: 'rgba(242, 246, 250, 0.34)',
        ringColor: 'rgba(33, 59, 92, 0.52)',
        glowRgb: '33, 59, 92',
        focusRingClass: 'focus-visible:ring-[#213B5C] focus-visible:ring-offset-[#CCD8E5]',
      };
    case 'terracotta-sun':
      return {
        surfaceColor: pal.accentHex,
        barColor: '#FDF6F2',
        borderColor: 'rgba(253, 246, 242, 0.34)',
        ringColor: 'rgba(130, 54, 36, 0.54)',
        glowRgb: '130, 54, 36',
        focusRingClass: 'focus-visible:ring-[#823624] focus-visible:ring-offset-[#E6CEC0]',
      };
    case 'warm-ivory':
    default:
      return {
        surfaceColor: pal.accentHex,
        barColor: '#FAF6F0',
        borderColor: 'rgba(250, 246, 240, 0.32)',
        ringColor: 'rgba(82, 64, 53, 0.52)',
        glowRgb: '82, 64, 53',
        focusRingClass: 'focus-visible:ring-[#524035] focus-visible:ring-offset-[#EAE4D7]',
      };
  }
}

export interface VoiceRecorderProps {
  isListening: boolean;
  isPolishing: boolean;
  hasLiveTranscript?: boolean;
  theme?: ThemeStyle;
  onStopAndWrite: () => void;
  subscribeLevels: (listener: (bars: number[], energy: number) => void) => () => void;
}

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({
  isListening,
  isPolishing,
  hasLiveTranscript = false,
  theme = 'warm-ivory',
  onStopAndWrite,
  subscribeLevels,
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const pulseRingRef = useRef<HTMLSpanElement | null>(null);
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);

  const tokens = getVoiceRecorderThemeTokens(theme);

  useEffect(() => {
    const resetBars = () => {
      barRefs.current.forEach((el, idx) => {
        if (el) {
          el.style.transform = `scaleY(${BASE_BAR_ENVELOPE[idx] ?? 0.4})`;
        }
      });
      if (pulseRingRef.current) {
        pulseRingRef.current.style.transform = 'scale(1)';
        pulseRingRef.current.style.opacity = '0.24';
      }
      if (buttonRef.current) {
        buttonRef.current.style.boxShadow = '';
      }
    };

    if (!isListening || isPolishing) {
      resetBars();
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      resetBars();
      return;
    }

    const unsubscribe = subscribeLevels((bars, energy) => {
      const clampedEnergy = Math.max(0, Math.min(1, energy));
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

      for (let i = 0; i < BAR_COUNT; i++) {
        const el = barRefs.current[i];
        if (!el) continue;

        const base = BASE_BAR_ENVELOPE[i];
        const rawBand =
          bars.length === BAR_COUNT
            ? bars[i]
            : bars[
                Math.min(
                  bars.length - 1,
                  Math.round((i / (BAR_COUNT - 1)) * Math.max(0, bars.length - 1)),
                )
              ] ?? base;

        const idleWave = 0.055 * Math.sin(now * 0.0058 - i * 0.72);
        const voiceLift = clampedEnergy > 0.035 ? (rawBand - 0.18) * (0.7 + base * 0.65) : idleWave;
        const scale = Math.max(0.18, Math.min(1, base * (0.74 + clampedEnergy * 0.36) + voiceLift * 0.58));
        el.style.transform = `scaleY(${scale.toFixed(3)})`;
      }

      if (pulseRingRef.current) {
        const ringScale = 1.05 + clampedEnergy * 0.4;
        const ringOpacity = 0.18 + clampedEnergy * 0.44;
        pulseRingRef.current.style.transform = `scale(${ringScale.toFixed(3)})`;
        pulseRingRef.current.style.opacity = ringOpacity.toFixed(3);
      }

      if (buttonRef.current) {
        const glowRadius = Math.round(6 + clampedEnergy * 14);
        const glowAlpha = (0.16 + clampedEnergy * 0.28).toFixed(3);
        buttonRef.current.style.boxShadow = `0 3px 10px rgba(24, 18, 13, 0.18), 0 0 ${glowRadius}px rgba(${tokens.glowRgb}, ${glowAlpha})`;
      }
    });

    return () => {
      unsubscribe();
    };
  }, [isListening, isPolishing, tokens.glowRgb, subscribeLevels]);

  if (!isListening && !isPolishing) {
    return null;
  }

  const ariaLabel = isPolishing
    ? 'Finalizing voice transcription'
    : hasLiveTranscript
      ? 'Voice recognition active — click to stop recording'
      : 'Voice recognition listening — click to stop recording';

  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="top-right-voice-listening"
      disabled={isPolishing}
      onClick={onStopAndWrite}
      aria-label={ariaLabel}
      aria-pressed={isListening}
      title={
        isPolishing
          ? 'Finalizing voice typing...'
          : 'Listening — click to stop recording'
      }
      style={{
        backgroundColor: tokens.surfaceColor,
        borderColor: tokens.borderColor,
      }}
      className={`fixed top-2.5 right-14 sm:top-4 sm:right-16 z-50 w-10 h-10 rounded-full border shadow-sm flex items-center justify-center cursor-pointer hover:brightness-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-wait transition-[transform,filter] duration-150 no-print select-none after:content-[''] after:absolute after:-inset-1 after:rounded-full ${tokens.focusRingClass}`}
    >
      {/* Voice-reactive outer acoustic ring */}
      {!isPolishing && (
        <span
          ref={pulseRingRef}
          aria-hidden="true"
          style={{ borderColor: tokens.ringColor, opacity: 0.22 }}
          className="pointer-events-none absolute inset-0 rounded-full border-[1.5px] transition-transform duration-75 will-change-transform"
        />
      )}

      {/* 7 Symmetrical Mic-Reactive Vertical Waveform Bars */}
      <span
        data-testid="voice-live-waveform"
        className="relative z-10 flex items-center justify-center gap-[2px] h-[22px]"
        aria-hidden="true"
      >
        {BASE_BAR_ENVELOPE.map((baseScale, idx) => (
          <span
            key={idx}
            ref={(el) => {
              barRefs.current[idx] = el;
            }}
            style={{
              backgroundColor: tokens.barColor,
              transform: `scaleY(${baseScale})`,
              animationDelay: isPolishing ? `${idx * 90}ms` : undefined,
            }}
            className={`w-[2.5px] h-full rounded-full origin-center will-change-transform ${
              isPolishing ? 'voice-wave-polishing' : ''
            }`}
          />
        ))}
      </span>
    </button>
  );
};

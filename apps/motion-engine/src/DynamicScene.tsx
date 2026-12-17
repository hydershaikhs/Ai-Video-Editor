import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export type DynamicSceneProps = {
  title: string;
  subtitle?: string;
  styleMode?: 'kinetic_typography' | 'infographic_chart' | 'lower_third' | 'particle_callout';
  accentColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  chartValues?: number[];
  chartLabels?: string[];
  particleCount?: number;
  transparentBg?: boolean;
  durationFrames?: number;
  fps?: number;
  width?: number;
  height?: number;
};

export const DynamicScene: React.FC<DynamicSceneProps> = ({
  title,
  subtitle = '',
  styleMode = 'kinetic_typography',
  accentColor = '#38bdf8',
  secondaryColor = '#818cf8',
  backgroundColor = '#090b10',
  chartValues = [45, 72, 90, 82],
  chartLabels = ['Q1', 'Q2', 'Q3', 'Q4'],
  particleCount = 24,
  transparentBg = false,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 14, stiffness: 110 } });
  const exitOpacity = interpolate(frame, [durationInFrames - 18, durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const words = title.split(/\s+/).filter(Boolean);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: transparentBg ? 'transparent' : backgroundColor,
        fontFamily: 'Inter, system-ui, sans-serif',
        color: '#f8fafc',
        opacity: exitOpacity,
        overflow: 'hidden',
      }}
    >
      {/* Subtle geometric ambient glow & particles */}
      {Array.from({ length: particleCount }).map((_, idx) => {
        const seedX = ((idx * 173) % 100) / 100;
        const seedY = ((idx * 271) % 100) / 100;
        const drift = Math.sin((frame + idx * 11) / 18) * 24;
        const size = 4 + (idx % 5) * 3;
        return (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: `${seedX * 100}%`,
              top: `${seedY * 100}%`,
              width: size,
              height: size,
              borderRadius: 9999,
              backgroundColor: idx % 2 === 0 ? accentColor : secondaryColor,
              opacity: 0.22 + (idx % 3) * 0.1,
              transform: `translate3d(0, ${drift}px, 0)`,
            }}
          />
        );
      })}

      {styleMode === 'lower_third' ? (
        <div
          style={{
            position: 'absolute',
            left: 84,
            bottom: 96,
            transform: `translateX(${(1 - enter) * -120}px)`,
            opacity: enter,
            background: 'rgba(15, 23, 42, 0.88)',
            borderLeft: `8px solid ${accentColor}`,
            borderRadius: 12,
            padding: '22px 34px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.55)',
          }}
        >
          <div style={{ fontSize: 44, fontWeight: 800, letterSpacing: '-0.02em' }}>{title}</div>
          {subtitle && (
            <div style={{ fontSize: 24, color: accentColor, marginTop: 6, fontWeight: 600 }}>
              {subtitle}
            </div>
          )}
        </div>
      ) : styleMode === 'infographic_chart' ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '80px 120px',
            height: '100%',
            gap: 44,
          }}
        >
          <div>
            <div style={{ fontSize: 54, fontWeight: 800, color: '#ffffff' }}>{title}</div>
            {subtitle && (
              <div style={{ fontSize: 26, color: '#94a3b8', marginTop: 8 }}>{subtitle}</div>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 36, height: 420 }}>
            {chartValues.map((val, idx) => {
              const barSpring = spring({
                frame: Math.max(0, frame - idx * 6),
                fps,
                config: { damping: 16, stiffness: 90 },
              });
              const clamped = Math.max(5, Math.min(100, val));
              return (
                <div
                  key={idx}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 14,
                    height: '100%',
                    justifyContent: 'flex-end',
                  }}
                >
                  <div style={{ fontSize: 26, fontWeight: 700, color: accentColor }}>
                    {Math.round(clamped * barSpring)}%
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: `${clamped * barSpring * 0.78}%`,
                      borderRadius: '14px 14px 4px 4px',
                      background: `linear-gradient(180deg, ${accentColor}, ${secondaryColor})`,
                      boxShadow: `0 0 28px ${accentColor}44`,
                    }}
                  />
                  <div style={{ fontSize: 22, color: '#cbd5e1', fontWeight: 600 }}>
                    {chartLabels[idx] || `Item ${idx + 1}`}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100%',
            padding: '0 120px',
            textAlign: 'center',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 18 }}>
            {words.map((word, idx) => {
              const wSpring = spring({
                frame: Math.max(0, frame - idx * 4),
                fps,
                config: { damping: 13, stiffness: 120 },
              });
              return (
                <span
                  key={idx}
                  style={{
                    fontSize: 82,
                    fontWeight: 900,
                    letterSpacing: '-0.03em',
                    color: idx % 2 === 1 ? accentColor : '#ffffff',
                    transform: `translateY(${(1 - wSpring) * 40}px) scale(${0.85 + wSpring * 0.15})`,
                    opacity: wSpring,
                    display: 'inline-block',
                  }}
                >
                  {word}
                </span>
              );
            })}
          </div>
          {subtitle && (
            <div
              style={{
                marginTop: 28,
                fontSize: 32,
                color: '#cbd5e1',
                opacity: enter,
                transform: `translateY(${(1 - enter) * 18}px)`,
                maxWidth: 1100,
              }}
            >
              {subtitle}
            </div>
          )}
          <div
            style={{
              marginTop: 36,
              height: 6,
              width: `${enter * 320}px`,
              borderRadius: 9999,
              background: `linear-gradient(90deg, ${accentColor}, ${secondaryColor})`,
            }}
          />
        </div>
      )}
    </AbsoluteFill>
  );
};

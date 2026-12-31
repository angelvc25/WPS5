import React from 'react';
import { Platform, View } from 'react-native';

export const downloadProgressCss = `
  .download-fill {
    position: relative;
    height: 100%;
    overflow: hidden;
    border-radius: 2px;
    background: white;
  }
  @media (prefers-reduced-motion: no-preference) {
    .download-fill.active {
      background: #b6daff;
      transition: width 350ms ease-out;
    }
    .download-fill.active::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(90deg, transparent 12%, #82caff 38%, white 56%, white 66%, #ddf7ff 73%, transparent 88%);
      animation: download-glow 1.8s linear infinite;
    }
    @keyframes download-glow {
      from { transform: translateX(-90%); }
      to { transform: translateX(90%); }
    }
  }
`;

export const DownloadProgressFill = React.memo(function DownloadProgressFill({
  percent, paused = false,
}: { percent: number; paused?: boolean }) {
  const value = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  const width = `${value}%` as const;
  if (Platform.OS !== 'web') {
    return <View style={{ width, height: '100%', borderRadius: 2, backgroundColor: '#fff' }} />;
  }
  const active = !paused && value > 0 && value < 100;
  return <div aria-hidden="true" className={active ? 'download-fill active' : 'download-fill'} style={{ width }} />;
});

import React from 'react';
import { Composition } from 'remotion';
import { DynamicScene, type DynamicSceneProps } from './DynamicScene';

const DEFAULT_PROPS: DynamicSceneProps = {
  title: 'HYDER AI STUDIO',
  subtitle: 'Autonomous Creative Direction',
  styleMode: 'kinetic_typography',
  accentColor: '#38bdf8',
  secondaryColor: '#818cf8',
  backgroundColor: '#090b10',
  chartValues: [42, 68, 91, 84],
  chartLabels: ['Hook', 'Pacing', 'Retention', 'Impact'],
  particleCount: 24,
  transparentBg: false,
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="DynamicScene"
      component={DynamicScene}
      durationInFrames={150}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={DEFAULT_PROPS}
      calculateMetadata={({ props }) => ({
        durationInFrames: Number(props.durationFrames ?? 150),
        fps: Number(props.fps ?? 30),
        width: Number(props.width ?? 1920),
        height: Number(props.height ?? 1080),
      })}
    />
  );
};

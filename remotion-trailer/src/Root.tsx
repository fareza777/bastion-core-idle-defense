import React from 'react';
import { Composition } from 'remotion';
import { BastionTrailer } from './BastionTrailer';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="BastionPortrait"
        component={BastionTrailer}
        durationInFrames={900}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={{ orientation: 'portrait' as const }}
      />
      <Composition
        id="BastionLandscape"
        component={BastionTrailer}
        durationInFrames={900}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={{ orientation: 'landscape' as const }}
      />
    </>
  );
};

import { useState, useSyncExternalStore } from 'react';

const subscribeToNothing = () => () => {};

interface GoogleFontProps {
  family: string;
}

export function GoogleFont({ family }: GoogleFontProps) {
  // In the server HTML, the link could load before React listens for it
  const isClient = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );

  return isClient && <FontStylesheet key={family} family={family} />;
}

function FontStylesheet({ family }: GoogleFontProps) {
  // Browsers do not wait for a print stylesheet, so a slow one blocks nothing
  const [media, setMedia] = useState('print');

  return (
    <link
      rel="stylesheet"
      media={media}
      href={`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;500;600;700&display=swap`}
      onLoad={() => setMedia('all')}
    />
  );
}

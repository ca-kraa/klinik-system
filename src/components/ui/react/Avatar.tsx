import { useEffect, useState } from 'react';
import { mediaUrl } from '../../../lib/apiBase';

interface AvatarProps {
  src?: string | null;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
  fallbackClassName?: string;
}

export default function Avatar({
  src,
  alt = '',
  className = '',
  fallback = '—',
  fallbackClassName = '',
}: AvatarProps) {
  const url = mediaUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!url || failed) {
    return (
      <span className={fallbackClassName} aria-hidden="true">
        {fallback}
      </span>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}

import { useEffect, useState } from 'react';
import { FileImage } from 'lucide-react';
import { medscanApi } from '../lib/api';

interface AuthenticatedImageProps {
  src: string;
  token: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function AuthenticatedImage({
  src,
  token,
  alt,
  className = 'w-full h-full object-contain',
  fallbackLabel = 'Radiograph preview unavailable',
}: AuthenticatedImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (!token || !src) {
      setBlobUrl(null);
      setFailed(true);
      return;
    }

    setFailed(false);
    medscanApi
      .fetchProtectedBlobUrl(token, src)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src, token]);

  if (failed) {
    return (
      <div className="flex flex-col items-center justify-center w-full h-full bg-[#06101E] text-slate-400 p-6 text-center gap-2">
        <FileImage className="w-7 h-7 text-slate-500" aria-hidden="true" />
        <p className="text-xs font-medium">{fallbackLabel}</p>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="w-full h-full bg-[#06101E] animate-pulse flex items-center justify-center text-xs text-slate-500">
        Loading image...
      </div>
    );
  }

  return (
    <img
      src={blobUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setFailed(true)}
    />
  );
}

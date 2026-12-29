import React from "react";
import { useResolvedMediaUrl } from "../lib/firestoreMedia.js";

interface ResolvedImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src?: string | null;
}

export const ResolvedImg: React.FC<ResolvedImgProps> = ({ src, className, alt = "", ...rest }) => {
  const { resolvedUrl } = useResolvedMediaUrl(src);
  if (!resolvedUrl) {
    return <div className={className} aria-hidden="true" />;
  }
  return <img src={resolvedUrl} alt={alt} className={className} {...rest} />;
};

interface ResolvedVideoThumbProps extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, "src"> {
  src?: string | null;
}

export const ResolvedVideoThumb: React.FC<ResolvedVideoThumbProps> = ({
  src,
  className,
  muted = true,
  playsInline = true,
  preload = "metadata",
  ...rest
}) => {
  const { resolvedUrl } = useResolvedMediaUrl(src);
  if (!resolvedUrl) {
    return <div className={className} aria-hidden="true" />;
  }
  return (
    <video
      src={resolvedUrl}
      muted={muted}
      playsInline={playsInline}
      preload={preload}
      className={className}
      {...rest}
    />
  );
};

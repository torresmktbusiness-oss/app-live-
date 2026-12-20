import React from 'react';

interface BrandLogoProps {
  className?: string;
}

/**
 * Displays the official DramasLive transparent PNG wordmark cropped tightly
 * to its visible bounding box (x:80..1011, y:584..749 on the 1080x1350 canvas)
 * without distorting the original image.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ className = 'h-6' }) => {
  return (
    <span
      className={`relative block overflow-hidden aspect-[931/165] shrink-0 select-none ${className}`}
    >
      <img
        src="/assets/aistudio/Design_sem_nome_f1da5eaa.png"
        alt="DramasLive"
        draggable={false}
        className="absolute max-w-none w-[116.004%] h-[818.182%] -left-[8.593%] -top-[353.939%] pointer-events-none select-none drop-shadow-[0_1px_10px_rgba(0,0,0,0.65)]"
      />
    </span>
  );
};

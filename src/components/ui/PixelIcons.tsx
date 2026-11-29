import React from "react";

interface PixelIconProps {
  className?: string;
}

export function PixelGrassBlock({ className = "w-6 h-6" }: PixelIconProps) {
  return (
    <svg className={`px-icon ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="14" height="5" fill="#55C542" />
      <rect x="1" y="1" width="14" height="2" fill="#82EB6A" />
      <rect x="2" y="5" width="3" height="2" fill="#55C542" />
      <rect x="7" y="5" width="4" height="3" fill="#46A834" />
      <rect x="12" y="5" width="3" height="2" fill="#55C542" />
      <rect x="1" y="6" width="14" height="9" fill="#85583A" />
      <rect x="2" y="8" width="2" height="2" fill="#6B442B" />
      <rect x="6" y="10" width="3" height="2" fill="#9C6B49" />
      <rect x="11" y="8" width="3" height="2" fill="#6B442B" />
      <rect x="4" y="12" width="2" height="2" fill="#593722" />
      <rect x="10" y="12" width="3" height="2" fill="#593722" />
      <rect x="0" y="0" width="16" height="1" fill="#0D0E11" />
      <rect x="0" y="15" width="16" height="1" fill="#0D0E11" />
      <rect x="0" y="0" width="1" height="16" fill="#0D0E11" />
      <rect x="15" y="0" width="1" height="16" fill="#0D0E11" />
    </svg>
  );
}

export function PixelPickaxe({ className = "w-4 h-4" }: PixelIconProps) {
  return (
    <svg className={`px-icon ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5" y="2" width="6" height="2" fill="#55D6E8" />
      <rect x="10" y="3" width="3" height="2" fill="#55D6E8" />
      <rect x="12" y="5" width="2" height="4" fill="#32A8BD" />
      <rect x="9" y="5" width="2" height="2" fill="#8B5A2B" />
      <rect x="7" y="7" width="2" height="2" fill="#8B5A2B" />
      <rect x="5" y="9" width="2" height="2" fill="#70451D" />
      <rect x="3" y="11" width="2" height="2" fill="#70451D" />
    </svg>
  );
}

export function PixelChest({ className = "w-4 h-4" }: PixelIconProps) {
  return (
    <svg className={`px-icon ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1" y="2" width="14" height="12" fill="#A86D32" />
      <rect x="2" y="3" width="12" height="3" fill="#C48440" />
      <rect x="1" y="6" width="14" height="2" fill="#261A0E" />
      <rect x="6" y="5" width="4" height="4" fill="#E6E6E6" />
      <rect x="7" y="6" width="2" height="2" fill="#999999" />
    </svg>
  );
}

export function PixelEnderPearl({ className = "w-4 h-4" }: PixelIconProps) {
  return (
    <svg className={`px-icon ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5" y="2" width="6" height="12" fill="#0D4F49" />
      <rect x="2" y="5" width="12" height="6" fill="#0D4F49" />
      <rect x="4" y="4" width="8" height="8" fill="#188C7E" />
      <rect x="5" y="5" width="5" height="5" fill="#32D4BE" />
      <rect x="6" y="6" width="2" height="2" fill="#B0FFF4" />
    </svg>
  );
}

export function PixelRedstone({ className = "w-4 h-4" }: PixelIconProps) {
  return (
    <svg className={`px-icon ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="6" y="3" width="4" height="10" fill="#D92B2B" />
      <rect x="3" y="6" width="10" height="4" fill="#D92B2B" />
      <rect x="6" y="6" width="4" height="4" fill="#FF6666" />
      <rect x="7" y="4" width="2" height="2" fill="#FFA3A3" />
    </svg>
  );
}

export function PixelEmerald({ className = "w-5 h-5" }: PixelIconProps) {
  return (
    <svg className={`px-icon ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5" y="2" width="6" height="12" fill="#2EA843" />
      <rect x="3" y="4" width="10" height="8" fill="#55E86B" />
      <rect x="5" y="4" width="4" height="4" fill="#C7FFCF" />
      <rect x="7" y="9" width="4" height="3" fill="#1F7A2F" />
    </svg>
  );
}

export function PixelTnt({ className = "w-5 h-5" }: PixelIconProps) {
  return (
    <svg className={`px-icon ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" fill="#D93838" />
      <rect x="2" y="2" width="4" height="12" fill="#B82525" />
      <rect x="10" y="2" width="4" height="12" fill="#B82525" />
      <rect x="2" y="6" width="12" height="4" fill="#F1F5F9" />
      <rect x="4" y="7" width="8" height="2" fill="#111318" />
    </svg>
  );
}

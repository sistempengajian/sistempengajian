import React from 'react';

export default function FullscreenLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen w-full bg-slate-100/80 text-slate-900">
      {children}
    </div>
  );
}

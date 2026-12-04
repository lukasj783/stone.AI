"use client";
import React from 'react';
import WorkspaceFrame from '../WorkspaceFrame';
import { IMAGE_BASE, IMAGE_TOOLS } from '@/lib/workspace/image-tools';

export default function ImageFrame({ children }: { children: React.ReactNode }) {
  return (
    <WorkspaceFrame title="Image Controls" base={IMAGE_BASE} tools={IMAGE_TOOLS}>
      {children}
    </WorkspaceFrame>
  );
}

import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { UploadCloud, FolderUp } from 'lucide-react';
import { limitIntake } from '../../engine/webLimits.ts';
import { WebLimitsHint } from '../WebLimits.tsx';
import { registerReceiver } from '../../navigation/intake.ts';
import { tintFromFiles } from './glass/ambientTint';
import { useFitViewport } from '../../utils/useFitViewport';

export interface DropzoneProps {
  onFilesSelected: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  title?: string;
  subtitle?: string;
  hint?: string;
  className?: string;
}

export const Dropzone: React.FC<DropzoneProps> = ({
  onFilesSelected,
  accept,
  multiple = true,
  title = 'Drag & drop files here',
  subtitle = 'or click to browse from device',
  hint = '100% Client-Side Processing · Never Uploaded',
  className = '',
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropzoneRef = useRef<HTMLDivElement>(null);
  // Fills the window when it is the main thing on the page; keeps its size when other content follows.
  useFitViewport(dropzoneRef);
  const showVideoLimit = Boolean(accept && /video/i.test(accept));

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    // The window never sees this drop, so tell the app-wide overlay the drag is over.
    window.dispatchEvent(new Event('zeroegress:drag-ended'));

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const filesArray = limitIntake(Array.from(e.dataTransfer.files));
      if (filesArray.length > 0) {
        void tintFromFiles(filesArray);
        onFilesSelected(filesArray);
      }
    }
  };

  // The file picker needs no check here: the page-wide intake guard trims input.files first.
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files);
      void tintFromFiles(filesArray);
      onFilesSelected(filesArray);
      e.target.value = ''; // Reset input to allow selecting the same file again
    }
  };

  // Files sent from the command palette or smart drop land here when this is the open tool.
  const onFilesRef = useRef(onFilesSelected);
  useLayoutEffect(() => {
    onFilesRef.current = onFilesSelected;
  });
  useEffect(
    () =>
      registerReceiver((files) => {
        const accepted = limitIntake(multiple ? files : files.slice(0, 1));
        if (accepted.length > 0) onFilesRef.current(accepted);
      }),
    [multiple]
  );

  // Support clipboard paste (e.g. pasting a copied screenshot or file)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
        e.preventDefault(); // handled here: the app-wide paste handler leaves it alone
        const filesArray = limitIntake(Array.from(e.clipboardData.files));
        if (filesArray.length > 0) {
          void tintFromFiles(filesArray);
          onFilesSelected(filesArray);
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [onFilesSelected]);

  return (
    <div
      ref={dropzoneRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => fileInputRef.current?.click()}
      className={`ze-bag relative group cursor-pointer px-5 pt-9 pb-6 sm:px-8 sm:pt-11 sm:pb-8 lg:px-10 lg:pb-10 transition-colors duration-200 text-center select-none w-full ${
        isDragging ? 'bg-[var(--ze-card)] !border-solid !border-accent' : 'hover:bg-[var(--ze-card)]'
      } ${className}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        onChange={handleInputChange}
        className="hidden"
      />

      <div className="relative flex flex-col items-center justify-center gap-4 pointer-events-none">
        <p className="ze-label text-accent">Evidence bag · received by this device · sent to nobody</p>
        <div>
          <p className="text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-100">{isDragging ? 'Let go to seal it in.' : title}</p>
          <p className="text-sm text-zinc-500 mt-1.5">{subtitle}</p>
        </div>

        <span className="ze-btn-ink h-10 px-5 text-sm">
          {isDragging ? <FolderUp className="w-4 h-4" /> : <UploadCloud className="w-4 h-4" />}
          Choose files
        </span>

        <div className="ze-label flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-zinc-500 text-center">
          <span>{hint}</span>
          <span aria-hidden="true">·</span>
          <kbd className="font-mono">Ctrl+V paste</kbd>
        </div>
        <WebLimitsHint video={showVideoLimit} />
      </div>
    </div>
  );
};

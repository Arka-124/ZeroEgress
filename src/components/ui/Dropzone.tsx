import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { UploadCloud, FolderUp } from 'lucide-react';
import { limitIntake } from '../../engine/webLimits.ts';
import { WebLimitsHint } from '../WebLimits.tsx';
import { DotField } from './motion/DotField.tsx';
import { VaultEmblem } from './motion/VaultEmblem.tsx';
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
      className={`relative group cursor-pointer border border-dashed rounded-xl p-5 sm:p-8 lg:p-10 xl:p-12 transition-all duration-200 text-center select-none w-full ${
        isDragging
          ? 'border-accent/70 bg-zinc-900/70 scale-[1.005]'
          : 'border-zinc-800 bg-zinc-950/40 hover:border-zinc-700 hover:bg-zinc-900/30'
      } ${className}`}
    >
      <DotField />
      <input
        ref={fileInputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        onChange={handleInputChange}
        className="hidden"
      />

      <div className="relative flex flex-col items-center justify-center space-y-3 pointer-events-none">
        <VaultEmblem active={isDragging} className="my-2">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center transition-all duration-300 ease-spring ${
              isDragging
                ? 'bg-accent text-accent-contrast scale-110 shadow-[0_0_28px_-6px_var(--ze-accent)]'
                : 'bg-zinc-900 border border-zinc-800 text-zinc-400 group-hover:text-accent group-hover:border-accent/40'
            }`}
          >
            {isDragging ? <FolderUp className="w-6 h-6" /> : <UploadCloud className="w-6 h-6" />}
          </div>
        </VaultEmblem>

        <div>
          <p className="text-sm font-medium text-zinc-200">{title}</p>
          <p className="text-xs text-zinc-500 mt-1">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-zinc-500 font-mono text-center">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500/80" />
          <span>{hint}</span>
          <span className="text-zinc-600">·</span>
          <kbd className="border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 rounded text-[10px] text-zinc-400">
            Ctrl+V paste
          </kbd>
        </div>
        <WebLimitsHint video={showVideoLimit} />
      </div>
    </div>
  );
};

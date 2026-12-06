import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import {
  FileText,
  ImageIcon,
  Film,
  Archive,
  ShieldCheck,
  Shield,
  ShieldAlert,
  ScanSearch,
  FileBadge2,
  UploadCloud,
  Code2,
  Key,
  FileCode2,
  FileSpreadsheet,
  Type,
  Camera,
  Eraser,
  Hash,
  Layers,
  Compass,
  Zap,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  DraftingCompass,
  MonitorUp,
  FolderSync,
  Workflow,
  ReceiptText,
} from 'lucide-react';
import { AmbientBackdrop, GlassFilters, GlassPanel } from './components/ui/glass/index.ts';
import { switchTheme, getBytesSaved, SAVINGS_EVENT } from './components/ui/motion/index.ts';
import { formatBytes } from './utils/fileUtils';
import { CommandPalette, type PaletteCommand } from './components/Navigator/CommandPalette.tsx';
import { SmartDrop, type SmartDropRequest } from './components/Navigator/SmartDrop.tsx';
import { QuickLook } from './components/Navigator/QuickLook.tsx';
import { ShortcutSheet } from './components/Navigator/ShortcutSheet.tsx';
import { FirstRunTour } from './components/Navigator/FirstRunTour.tsx';
import { OPEN_TOOL_EVENT, type OpenToolDetail, isLocked, loadTools, openTool, toolAccepts } from './navigation/toolRegistry.ts';
import { kindsOf } from './navigation/fileKinds.ts';
import { installLaunchFiles, type LaunchAction } from './engine/launchFiles.ts';
import { isProMode, isTourDone, PREFS_EVENT, setProMode, setTourDone, getSelfDestructMinutes, nextSelfDestruct, setSelfDestructMinutes } from './navigation/prefs.ts';
import { clearPending } from './navigation/intake.ts';
import { urlRegistry } from './utils/urlRegistry';
import { Toaster } from './components/ui/toast/Toaster';
import { WindowProgressLine } from './components/ui/WindowProgressLine';
import { isTauriEnvironment } from './engine/platform';
import { GoalBar } from './components/Navigator/GoalBar';
import { clearTint } from './components/ui/glass/ambientTint';
import { readRecipeFromHash } from './engine/workflow/recipeLink';
import { deliverRecipe } from './navigation/recipeInbox';
import { RecipeLinkCard } from './components/Workflows/RecipeLinkCard';
import { NamingRulesDialog } from './components/Navigator/NamingRulesDialog';
import type { Recipe } from './engine/workflow/workflow';
import { desktopOnly } from './engine/webLimits';
import { toast } from './components/ui/toast/toast';
import { isSoundEnabled, setSoundEnabled } from './components/ui/motion/feedback.ts';
import { Header } from './components/Header';
import { MetadataScrubber } from './components/MetadataScrubber/MetadataScrubber';
import { DataTools } from './components/DataTools/DataTools';
import { PrivacyInfo } from './components/PrivacyInfo';
import { LicenseModal } from './components/License/LicenseModal';
import { ArchitectureModal } from './components/Architecture/ArchitectureModal';
import { NativeToolsBanner } from './components/NativeToolsStatus';
import { DesktopGate, DesktopOnlyBadge, WebLimitNotice } from './components/WebLimits';
import { UpdateNotice } from './components/DesktopUpdates';
import { limitIntake } from './engine/webLimits';

// Lazy-load heavier utilities to keep initial bundle small & fast
const UniversalConverter = React.lazy(() => import('./components/UniversalConverter/UniversalConverter'));
const MediaTools = React.lazy(() => import('./components/MediaTools/MediaTools'));
const VideoGifFrames = React.lazy(() => import('./components/MediaTools/VideoGifFrames'));
const ArchiveTools = React.lazy(() => import('./components/ArchiveTools/ArchiveTools'));
const SpreadsheetConverter = React.lazy(() => import('./components/SpreadsheetConverter/SpreadsheetConverter'));
const VectorFontTools = React.lazy(() => import('./components/VectorFontTools/VectorFontTools'));
const FormReady = React.lazy(() => import('./components/FormReady/FormReady.tsx'));
const FileXray = React.lazy(() => import('./components/Privacy/FileXray.tsx'));
const ImageWatermark = React.lazy(() => import('./components/ImageConverter/ImageWatermark'));
const PdfRedact = React.lazy(() =>
  import('./components/PdfTools/PdfRedact').then((m) => ({ default: m.PdfRedact }))
);
const PdfToolGrid = React.lazy(() => import('./components/PdfSuite/PdfToolGrid'));
const Workflows = React.lazy(() => import('./components/Workflows/Workflows'));
const ReceiptVerifier = React.lazy(() => import('./components/Workflows/ReceiptVerifier'));
const HashAuditTool = React.lazy(() => import('./components/Privacy/HashAuditTool'));
const EbookTools = React.lazy(() => import('./components/EbookTools/EbookTools'));
const CadRawTools = React.lazy(() => import('./components/CadRawTools/CadRawTools'));
const CaptureTools = React.lazy(() => import('./components/CaptureTools/CaptureTools'));
const WatchFolders = React.lazy(() => import('./components/WatchFolders/WatchFolders'));

// Master Categories
export type MasterCategory = 'universal' | 'documents' | 'images' | 'media' | 'data' | 'privacy' | 'workflows';

/** The tool each right-click menu action opens; "open" shows the suggestions instead. */
const LAUNCH_TOOL: Partial<Record<LaunchAction, string>> = {
  convert: 'universal',
  'compress-pdf': 'pdf:compress',
  clean: 'privacy:metadata',
};

// Sub-tools for each category
export type DocumentsSubTool = 'studio' | 'ebooks';
export type WorkflowsSubTool = 'builder' | 'verify';
export type ImagesSubTool = 'form' | 'watermark' | 'vector_svgo' | 'font' | 'cad_raw';
export type MediaSubTool = 'gif_frames' | 'trimmer' | 'capture';
export type DataSubTool = 'archives' | 'table_viewer' | 'structured' | 'watch_folders';
export type PrivacySubTool = 'xray' | 'metadata' | 'redact' | 'hash_audit';

/** Faint glow at the top of the workspace, one colour per category (matches the tab icons). */
const CATEGORY_TINTS: Record<MasterCategory, string> = {
  universal: 'rgb(251 191 36 / 0.10)',
  documents: 'rgb(59 130 246 / 0.10)',
  images: 'rgb(16 185 129 / 0.10)',
  media: 'rgb(168 85 247 / 0.10)',
  data: 'rgb(245 158 11 / 0.09)',
  privacy: 'rgb(45 212 191 / 0.10)',
  workflows: 'rgb(139 92 246 / 0.10)',
};

const categoryTitles: Record<MasterCategory, string> = {
  universal: '⚡ Universal Converter',
  documents: 'Documents & PDF Studio',
  images: 'Images & Visual Design',
  media: 'Video & Audio Studio',
  data: 'Data, Archives & Tables',
  privacy: 'Privacy, Security & Forensics',
  workflows: 'Workflows & Receipts',
};

const LoadingSpinner: React.FC<{ label: string }> = ({ label }) => (
  <div className="py-20 flex flex-col items-center justify-center text-center space-y-3">
    <div className="w-8 h-8 rounded-full border-2 border-zinc-700 border-t-zinc-200 animate-spin" />
    <p className="text-xs font-mono text-zinc-400">{label}</p>
  </div>
);

export const App: React.FC = () => {
  // Navigation State: Flagship Universal Converter + 5 Specialized Pillars
  const [activeCategory, setActiveCategory] = useState<MasterCategory>('universal');

  // Active sub-tool state for each pillar
  const [docSubTool, setDocSubTool] = useState<DocumentsSubTool>('studio');
  const [workflowSubTool, setWorkflowSubTool] = useState<WorkflowsSubTool>('builder');
  const [imgSubTool, setImgSubTool] = useState<ImagesSubTool>('form');
  const [mediaSubTool, setMediaSubTool] = useState<MediaSubTool>('gif_frames');
  const [dataSubTool, setDataSubTool] = useState<DataSubTool>('archives');
  const [privacySubTool, setPrivacySubTool] = useState<PrivacySubTool>('xray');

  // Modals & UI State
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isLicenseOpen, setIsLicenseOpen] = useState(false);
  const [isArchitectureOpen, setIsArchitectureOpen] = useState(false);
  const [isWindowDragging, setIsWindowDragging] = useState(false);

  // Bundle 2: palette, smart drop, shortcuts, tour, Pro mode
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteFiles, setPaletteFiles] = useState<File[] | null>(null);
  const [smartDrop, setSmartDrop] = useState<SmartDropRequest | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [proMode, setProModeState] = useState(() => isProMode());

  const openPalette = useCallback((files?: File[]) => {
    setPaletteFiles(files ?? null);
    setPaletteOpen(true);
  }, []);
  const togglePro = useCallback(() => setProMode(!isProMode()), []);

  useEffect(() => {
    const sync = () => setProModeState(isProMode());
    window.addEventListener(PREFS_EVENT, sync);
    return () => window.removeEventListener(PREFS_EVENT, sync);
  }, []);

  // Master navigation scroll state
  const navRef = useRef<HTMLElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkNavScroll = useCallback(() => {
    if (navRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = navRef.current;
      setCanScrollLeft(scrollLeft > 6);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 6);
    }
  }, []);

  useEffect(() => {
    checkNavScroll();
    window.addEventListener('resize', checkNavScroll);
    return () => window.removeEventListener('resize', checkNavScroll);
  }, [checkNavScroll]);

  // Sliding pill behind the active category: measured from the active button.
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const positionIndicator = useCallback(() => {
    const nav = navRef.current;
    const pill = indicatorRef.current;
    if (!nav || !pill) return;
    const btn = nav.querySelector<HTMLElement>(`[data-cat="${activeCategory}"]`);
    if (!btn) return;
    pill.style.width = `${btn.offsetWidth}px`;
    pill.style.height = `${btn.offsetHeight}px`;
    pill.style.transform = `translate(${btn.offsetLeft}px, ${btn.offsetTop}px)`;
    pill.style.opacity = '1';
  }, [activeCategory]);

  useLayoutEffect(() => {
    positionIndicator();
    const nav = navRef.current;
    if (!nav) return;
    const ro = new ResizeObserver(positionIndicator);
    ro.observe(nav);
    nav.querySelectorAll('[data-cat]').forEach((el) => ro.observe(el));
    document.fonts?.ready.then(positionIndicator).catch(() => {});
    return () => ro.disconnect();
  }, [positionIndicator]);

  // Keep the active tab in view when it changes (e.g. on narrow screens).
  useEffect(() => {
    const btn = navRef.current?.querySelector<HTMLElement>(`[data-cat="${activeCategory}"]`);
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [activeCategory]);

  // Running total of bytes saved on this device, shown in the footer.
  const [bytesSaved, setBytesSaved] = useState(() => getBytesSaved());
  useEffect(() => {
    const refresh = () => setBytesSaved(getBytesSaved());
    window.addEventListener(SAVINGS_EVENT, refresh);
    return () => window.removeEventListener(SAVINGS_EVENT, refresh);
  }, []);

  const scrollNav = (direction: 'left' | 'right') => {
    const nav = navRef.current;
    if (!nav) return;
    // A page at a time (keeping a little overlap for context), so one click reveals
    // everything that was hidden; the browser stops at the end of the list.
    const page = Math.max(220, nav.clientWidth - 120);
    nav.scrollBy({ left: direction === 'left' ? -page : page, behavior: 'smooth' });
  };

  const handleNavWheel = (e: React.WheelEvent) => {
    if (navRef.current && navRef.current.scrollWidth > navRef.current.clientWidth) {
      if (e.deltaY !== 0 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        navRef.current.scrollLeft += e.deltaY;
        checkNavScroll();
      }
    }
  };

  const [isDark, setIsDark] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('zeroegress-theme');
      return saved ? saved === 'dark' : true; // Default dark mode
    }
    return true;
  });

  useEffect(() => {
    const root = document.documentElement;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('zeroegress-theme', 'dark');
      if (themeColorMeta) themeColorMeta.setAttribute('content', '#09090b');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('zeroegress-theme', 'light');
      if (themeColorMeta) themeColorMeta.setAttribute('content', '#f8fafc');
    }
  }, [isDark]);

  // Global window drag-and-drop listener to route drops anywhere into the active tool
  useEffect(() => {
    let dragCounter = 0;

    const handleDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragCounter++;
      if (e.dataTransfer && e.dataTransfer.types.includes('Files')) {
        setIsWindowDragging(true);
      }
    };

    const handleDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter--;
      if (dragCounter <= 0) {
        setIsWindowDragging(false);
        dragCounter = 0;
      }
    };

    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
    };

    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsWindowDragging(false);

      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const files = limitIntake(Array.from(e.dataTransfer.files));
        // Dropped outside a drop zone: suggest what to do with these files.
        if (files.length > 0) setSmartDrop({ files, point: { x: e.clientX, y: e.clientY }, source: 'drop' });
      }
    };

    // A drop zone took the files itself, so the window never saw the drop.
    const handleDragEnded = () => {
      dragCounter = 0;
      setIsWindowDragging(false);
    };

    // Paste a file with no drop zone on screen: same suggestions as a drop.
    const handlePaste = (e: ClipboardEvent) => {
      const pasted = e.clipboardData?.files;
      if (!pasted || pasted.length === 0) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const list = Array.from(pasted);
      // Let a drop zone on screen handle it first (it marks the event as handled).
      window.setTimeout(() => {
        if (e.defaultPrevented) return;
        const files = limitIntake(list);
        if (files.length > 0) setSmartDrop({ files, source: 'paste' });
      }, 0);
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    window.addEventListener('zeroegress:drag-ended', handleDragEnded);
    window.addEventListener('paste', handlePaste);

    // Signal cinematic preloader that App component has hydrated
    window.dispatchEvent(new Event('zeroegress:app-ready'));

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
      window.removeEventListener('zeroegress:drag-ended', handleDragEnded);
      window.removeEventListener('paste', handlePaste);
    };
  }, []);

  const toggleTheme = (origin?: { x: number; y: number }) => {
    const next = !isDark;
    switchTheme(() => {
      document.documentElement.classList.toggle('dark', next);
      flushSync(() => setIsDark(next));
    }, origin);
  };

  // Files opened from Explorer's right-click menu or "Open with" (desktop app only).
  useEffect(
    () =>
      installLaunchFiles(
        ({ action, files }) => {
          const suggest = () => setSmartDrop({ files, source: 'open' });
          const id = LAUNCH_TOOL[action];
          if (!id) return suggest();
          void loadTools()
            .then((all) => {
              const tool = all.find((t) => t.id === id);
              const kinds = kindsOf(files);
              // A tool that can't take these files (Compress PDF on a photo): offer the ones that can.
              if (tool && !isLocked(tool) && kinds.every((k) => toolAccepts(tool, k))) openTool(tool, files);
              else suggest();
            })
            .catch(suggest);
        },
        (message) => toast(message)
      ),
    []
  );

  // Palette and smart drop navigate here: category, then the sub-tool inside it.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const { category, sub } = (e as CustomEvent<OpenToolDetail>).detail;
      setActiveCategory(category);
      if (!sub) return;
      if (category === 'documents') setDocSubTool(sub as DocumentsSubTool);
      else if (category === 'images') setImgSubTool(sub as ImagesSubTool);
      else if (category === 'media') setMediaSubTool(sub as MediaSubTool);
      else if (category === 'data') setDataSubTool(sub as DataSubTool);
      else if (category === 'privacy') setPrivacySubTool(sub as PrivacySubTool);
      else if (category === 'workflows') setWorkflowSubTool(sub as WorkflowsSubTool);
    };
    window.addEventListener(OPEN_TOOL_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TOOL_EVENT, onOpen);
  }, []);

  // Global keys: Ctrl/⌘+K or / for search, Alt+1–7 for categories.
  useEffect(() => {
    const order: MasterCategory[] = ['universal', 'documents', 'images', 'media', 'data', 'privacy', 'workflows'];
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => {
          if (!open) setPaletteFiles(null);
          return !open;
        });
        return;
      }
      if (typing) return;
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-7]$/.test(e.code)) {
        e.preventDefault();
        setActiveCategory(order[Number(e.code.slice(5)) - 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPalette]);

  // Panic wipe: Esc twice quickly (with no panel open) forgets every file on the page.
  const [workspaceKey, setWorkspaceKey] = useState(0);
  const [sweepId, setSweepId] = useState(0);
  const panicWipe = useCallback(() => {
    urlRegistry.revokeAll();
    clearPending();
    clearTint();
    setPaletteOpen(false);
    setPaletteFiles(null);
    setSmartDrop(null);
    setShortcutsOpen(false);
    setTourOpen(false);
    setIsPrivacyOpen(false);
    setIsArchitectureOpen(false);
    setIsLicenseOpen(false);
    setNamingOpen(false);
    setLinkedRecipe(null);
    setWorkspaceKey((k) => k + 1); // remounting every tool drops its files, previews and results
    setSweepId(Date.now());
    toast('Wiped. Every file, preview and result on this page is gone.', 'ok');
  }, []);
  useEffect(() => {
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return;
      // Esc that closes a panel never counts towards a wipe.
      if (document.querySelector('[aria-modal="true"], [role="dialog"]')) {
        last = 0;
        return;
      }
      const now = performance.now();
      if (now - last < 400) {
        last = 0;
        panicWipe();
      } else last = now;
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [panicWipe]);

  // Recipe links (#recipe=…): open the workflow, or show what it does on the web.
  const [linkedRecipe, setLinkedRecipe] = useState<Recipe | null>(null);
  const [namingOpen, setNamingOpen] = useState(false);
  useEffect(() => {
    const check = () => {
      let recipe: Recipe | null = null;
      try {
        recipe = readRecipeFromHash(window.location.hash);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'This recipe link could not be read.');
      }
      if (!window.location.hash.includes('recipe=')) return;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      if (!recipe) return;
      if (desktopOnly('workflows')) {
        setLinkedRecipe(recipe);
      } else {
        deliverRecipe(recipe);
        setActiveCategory('workflows');
        setWorkflowSubTool('builder');
      }
    };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);

  // First visit: a three-step tour once the app has loaded.
  useEffect(() => {
    if (isTourDone()) return;
    const t = window.setTimeout(() => setTourOpen(true), 1400);
    return () => window.clearTimeout(t);
  }, []);

  const paletteCommands: PaletteCommand[] = [
    { id: 'theme', title: isDark ? 'Switch to light mode' : 'Switch to dark mode', keywords: 'theme dark light appearance', run: () => toggleTheme() },
    { id: 'pro', title: proMode ? 'Turn off Pro mode' : 'Turn on Pro mode', keywords: 'pro power advanced details', run: togglePro },
    {
      id: 'sound',
      title: isSoundEnabled() ? 'Turn off completion sound' : 'Turn on completion sound',
      keywords: 'sound chime audio mute',
      run: () => {
        setSoundEnabled(!isSoundEnabled());
        window.dispatchEvent(new Event(PREFS_EVENT));
      },
    },
    {
      id: 'self-destruct',
      title: (() => {
        const label = (m: number) => (m ? `${m} min` : 'off');
        return `Self-destructing results: ${label(getSelfDestructMinutes())} → ${label(nextSelfDestruct())}`;
      })(),
      keywords: 'self destruct timer expire auto delete wipe privacy',
      run: () => {
        const n = nextSelfDestruct();
        setSelfDestructMinutes(n);
        toast(n ? `Results now wipe themselves ${n} min after they are made` : 'Self-destruct is off. Results stay until you leave', 'info');
      },
    },
    { id: 'naming', title: 'Output file names and batch rules…', keywords: 'rename naming template pattern date lowercase batch download name', run: () => setNamingOpen(true) },
    { id: 'panic', title: 'Wipe every file from this page now', hint: 'Esc Esc', keywords: 'panic clear wipe forget erase destroy reset', run: panicWipe },
    { id: 'shortcuts', title: 'Keyboard shortcuts', hint: '?', keywords: 'keys help hotkeys', run: () => setShortcutsOpen(true) },
    { id: 'audit', title: 'Open the network audit', keywords: 'privacy egress requests proof', run: () => setIsPrivacyOpen(true) },
    { id: 'architecture', title: 'How ZeroEgress works', keywords: 'architecture blueprint engine', run: () => setIsArchitectureOpen(true) },
    {
      id: 'tour',
      title: 'Replay the welcome tour',
      keywords: 'tour help intro onboarding',
      run: () => {
        setTourDone(false);
        setTourOpen(true);
      },
    },
  ];

  return (
    <div className="min-h-screen w-full text-zinc-100 flex flex-col font-sans transition-colors relative">
      <AmbientBackdrop />
      <GlassFilters />
      {/* Global drag hint: a light pill, so drop zones (and their ripples) stay visible */}
      {isWindowDragging && (
        <div className="fixed inset-x-0 bottom-6 z-50 pointer-events-none flex justify-center px-4">
          <GlassPanel liquid variant="strong" className="animate-pop-in flex items-center gap-3 rounded-full pl-2 pr-5 py-2 !border-accent/40">
            <span className="w-9 h-9 rounded-full bg-accent-soft border border-accent/40 grid place-items-center">
              <UploadCloud className="w-4.5 h-4.5 text-accent animate-pulse" />
            </span>
            <span className="text-sm">
              <span className="font-semibold text-zinc-100">Drop anywhere</span>
              <span className="text-zinc-400"> to choose an action, or on a dashed box to add straight to it</span>
            </span>
          </GlassPanel>
        </div>
      )}

      {/* Top Header */}
      <Header
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onOpenPrivacyInfo={() => setIsPrivacyOpen(true)}
        onOpenLicense={() => setIsLicenseOpen(true)}
        onOpenArchitecture={() => setIsArchitectureOpen(true)}
        onOpenPalette={() => openPalette()}
        proMode={proMode}
        onTogglePro={togglePro}
      />

      {paletteOpen && (
        <CommandPalette
          onClose={() => {
            setPaletteOpen(false);
            setPaletteFiles(null);
          }}
          commands={paletteCommands}
          carryFiles={paletteFiles}
        />
      )}
      {smartDrop && (
        <SmartDrop
          key={smartDrop.files.map((f) => f.name).join('|') + (smartDrop.point?.x ?? '')}
          request={smartDrop}
          currentLabel={categoryTitles[activeCategory]}
          onClose={() => setSmartDrop(null)}
          onSearchAll={(files) => openPalette(files)}
        />
      )}
      <QuickLook />
      <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <Toaster />
      {isTauriEnvironment() && <WindowProgressLine />}
      {sweepId > 0 && <div key={sweepId} className="panic-sweep" aria-hidden="true" onAnimationEnd={() => setSweepId(0)} />}
      {tourOpen && <FirstRunTour onClose={() => setTourOpen(false)} />}
      {namingOpen && <NamingRulesDialog onClose={() => setNamingOpen(false)} />}
      {linkedRecipe && <RecipeLinkCard recipe={linkedRecipe} onClose={() => setLinkedRecipe(null)} />}

      {/* Main Container */}
      <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 py-6 sm:py-8 space-y-6 sm:space-y-8">
        {/* Master Navigation Bar (Single Row, No Clutter, Fully Responsive) */}
        {/* The glass sits on this wrapper, not on the scrolling <nav>: a scroll container moves
            its ::before rim with the content, which drew a stray edge across the tabs. */}
        <div className="glass glass-liquid relative w-fit max-w-full mx-auto group rounded-2xl">
          {/* Left Scroll Indicator Button */}
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollNav('left')}
              className="absolute left-1 sm:left-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full glass glass-strong text-zinc-300 hover:text-zinc-50 shadow-xl flex items-center justify-center cursor-pointer"
              aria-label="Scroll left"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          {/* Right Scroll Indicator Button */}
          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollNav('right')}
              className="absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full glass glass-strong text-zinc-300 hover:text-zinc-50 shadow-xl flex items-center justify-center cursor-pointer"
              aria-label="Scroll right"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          <nav
            ref={navRef}
            onScroll={checkNavScroll}
            onWheel={handleNavWheel}
            aria-label="Master Categories"
            className="relative w-full flex items-center justify-start gap-1.5 sm:gap-2 p-1.5 sm:p-2 rounded-2xl overflow-x-auto scroll-touch no-scrollbar min-w-0"
          >
            <span
              ref={indicatorRef}
              aria-hidden="true"
              className={`nav-indicator ${activeCategory === 'universal' ? 'bg-amber-400' : 'bg-zinc-100'}`}
              style={{ opacity: 0 }}
            />

            {/* 1. ⚡ Universal Converter (Flagship) */}
            <button
              type="button"
              data-cat="universal"
              onClick={() => setActiveCategory('universal')}
              className={`relative z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 lg:px-4 py-2 text-xs font-medium rounded-xl transition-colors duration-200 cursor-pointer min-h-[40px] shrink-0 whitespace-nowrap ${
                activeCategory === 'universal'
                  ? 'text-zinc-950 font-bold'
                  : 'text-zinc-300 hover:text-zinc-50 hover:bg-zinc-800/40'
              }`}
            >
              <Zap className={`w-4 h-4 shrink-0 ${activeCategory === 'universal' ? 'text-zinc-950 fill-zinc-950' : 'text-amber-400 fill-amber-400'}`} />
              <span>Universal Converter</span>
              <span
                className={`pro-only hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                  activeCategory === 'universal'
                    ? 'bg-amber-500 text-zinc-950 font-bold'
                    : 'bg-zinc-800 text-amber-400'
                }`}
              >
                114 formats
              </span>
            </button>

            {/* 2. Documents & PDF */}
            <button
              type="button"
              data-cat="documents"
              onClick={() => setActiveCategory('documents')}
              className={`relative z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 lg:px-4 py-2 text-xs font-medium rounded-xl transition-colors duration-200 cursor-pointer min-h-[40px] shrink-0 whitespace-nowrap ${
                activeCategory === 'documents'
                  ? 'text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0 text-blue-500" />
              <span>Documents & PDF</span>
              <span
                className={`pro-only hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                  activeCategory === 'documents'
                    ? 'bg-zinc-300 text-zinc-950 font-semibold'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                PDF / DOCX
              </span>
            </button>

            {/* 3. Images & Design */}
            <button
              type="button"
              data-cat="images"
              onClick={() => setActiveCategory('images')}
              className={`relative z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 lg:px-4 py-2 text-xs font-medium rounded-xl transition-colors duration-200 cursor-pointer min-h-[40px] shrink-0 whitespace-nowrap ${
                activeCategory === 'images'
                  ? 'text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <ImageIcon className="w-4 h-4 shrink-0 text-emerald-500" />
              <span>Images & Design</span>
              <span
                className={`pro-only hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                  activeCategory === 'images'
                    ? 'bg-zinc-300 text-zinc-950 font-semibold'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                IMG / CAD
              </span>
            </button>

            {/* 4. Video & Audio */}
            <button
              type="button"
              data-cat="media"
              onClick={() => setActiveCategory('media')}
              className={`relative z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 lg:px-4 py-2 text-xs font-medium rounded-xl transition-colors duration-200 cursor-pointer min-h-[40px] shrink-0 whitespace-nowrap ${
                activeCategory === 'media'
                  ? 'text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <Film className="w-4 h-4 shrink-0 text-purple-500" />
              <span>Video & Audio</span>
              <span
                className={`pro-only hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                  activeCategory === 'media'
                    ? 'bg-zinc-300 text-zinc-950 font-semibold'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                AV / GIF
              </span>
            </button>

            {/* 5. Data & Archives */}
            <button
              type="button"
              data-cat="data"
              onClick={() => setActiveCategory('data')}
              className={`relative z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 lg:px-4 py-2 text-xs font-medium rounded-xl transition-colors duration-200 cursor-pointer min-h-[40px] shrink-0 whitespace-nowrap ${
                activeCategory === 'data'
                  ? 'text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <Archive className="w-4 h-4 shrink-0 text-amber-500" />
              <span>Data & Archives</span>
              <span
                className={`pro-only hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                  activeCategory === 'data'
                    ? 'bg-zinc-300 text-zinc-950 font-semibold'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                ZIP / XLS
              </span>
            </button>

            {/* 6. Privacy & Security */}
            <button
              type="button"
              data-cat="privacy"
              onClick={() => setActiveCategory('privacy')}
              className={`relative z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 lg:px-4 py-2 text-xs font-medium rounded-xl transition-colors duration-200 cursor-pointer min-h-[40px] shrink-0 whitespace-nowrap ${
                activeCategory === 'privacy'
                  ? 'text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0 text-teal-400" />
              <span>Privacy & Security</span>
              <span
                className={`pro-only hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                  activeCategory === 'privacy'
                    ? 'bg-zinc-300 text-zinc-950 font-semibold'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                OCR / AES
              </span>
            </button>

            {/* 7. Workflows & Receipts */}
            <button
              type="button"
              data-cat="workflows"
              onClick={() => setActiveCategory('workflows')}
              className={`relative z-10 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 lg:px-4 py-2 text-xs font-medium rounded-xl transition-colors duration-200 cursor-pointer min-h-[40px] shrink-0 whitespace-nowrap ${
                activeCategory === 'workflows'
                  ? 'text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40'
              }`}
            >
              <Workflow className="w-4 h-4 shrink-0 text-violet-400" />
              <span>Workflows</span>
              <DesktopOnlyBadge tool="workflows" />
              <span
                className={`pro-only hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded transition-colors shrink-0 ${
                  activeCategory === 'workflows'
                    ? 'bg-zinc-300 text-zinc-950 font-semibold'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                BATCH / RECEIPTS
              </span>
            </button>
          </nav>
        </div>

        <GoalBar />

        <NativeToolsBanner />

        {/* Active Workspace View */}
        <div
          key={workspaceKey}
          data-tour="workspace"
          className="cat-tint rounded-2xl border border-zinc-800/80 bg-zinc-950/40 p-4 sm:p-6 md:p-8 backdrop-blur-sm shadow-xl w-full"
          style={{ ['--cat-tint' as string]: CATEGORY_TINTS[activeCategory] }}
        >
          {/* ======================================================== */}
          {/* 0. ⚡ UNIVERSAL CONVERTER WORKSPACE (FLAGSHIP) */}
          {/* ======================================================== */}
          {activeCategory === 'universal' && (
            <React.Suspense fallback={<LoadingSpinner label="Loading Universal Conversion Engine..." />}>
              <UniversalConverter />
            </React.Suspense>
          )}

          {/* ======================================================== */}
          {/* 1. DOCUMENTS & PDF WORKSPACE */}
          {/* ======================================================== */}
          {activeCategory === 'documents' && (
            <div className="space-y-6">
              {/* Secondary Sub-Tool Pill Bar */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setDocSubTool('studio')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    docSubTool === 'studio'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-blue-400" />
                  <span>PDF Studio</span>
                  <span className="text-[10px] font-mono opacity-70">36 tools</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDocSubTool('ebooks')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    docSubTool === 'ebooks'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5 text-orange-400" />
                  <span>Word, Markdown & eBooks</span>
                  <span className="text-[10px] font-mono opacity-70">DOCX / MD / EPUB → PDF</span>
                </button>
              </div>

              {/* Sub-tool Views */}
              {docSubTool === 'studio' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading PDF Studio..." />}>
                  <PdfToolGrid />
                </React.Suspense>
              )}
              {docSubTool === 'ebooks' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Word & eBook Studio..." />}>
                  <EbookTools />
                </React.Suspense>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* 2. IMAGES & DESIGN WORKSPACE */}
          {/* ======================================================== */}
          {activeCategory === 'images' && (
            <div className="space-y-6">
              {/* Secondary Sub-Tool Pill Bar */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setImgSubTool('form')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    imgSubTool === 'form'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <FileBadge2 className="w-3.5 h-3.5 text-teal-400" />
                  <span>Form-ready</span>
                  <span className="text-[10px] font-mono opacity-70">Exam · visa · portal</span>
                </button>

                <button
                  type="button"
                  onClick={() => setImgSubTool('watermark')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    imgSubTool === 'watermark'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Watermark Studio</span>
                  <span className="text-[10px] font-mono opacity-70">Text & Logo Stamp</span>
                </button>

                <button
                  type="button"
                  onClick={() => setImgSubTool('vector_svgo')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    imgSubTool === 'vector_svgo'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Compass className="w-3.5 h-3.5 text-rose-400" />
                  <span>Vector Tracing & SVGO</span>
                  <DesktopOnlyBadge tool="vector" />
                  <span className="text-[10px] font-mono opacity-70">Potrace / Minify</span>
                </button>

                <button
                  type="button"
                  onClick={() => setImgSubTool('font')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    imgSubTool === 'font'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Type className="w-3.5 h-3.5 text-sky-400" />
                  <span>Font Converter</span>
                  <DesktopOnlyBadge tool="fonts" />
                  <span className="text-[10px] font-mono opacity-70">WOFF2 / TTF / OTF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImgSubTool('cad_raw')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    imgSubTool === 'cad_raw'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <DraftingCompass className="w-3.5 h-3.5 text-amber-400" />
                  <span>CAD & Camera RAW</span>
                  <DesktopOnlyBadge tool="cad-raw" />
                  <span className="text-[10px] font-mono opacity-70">DXF / CR2 / NEF / ARW</span>
                </button>
              </div>

              {/* Sub-tool Views */}
              {imgSubTool === 'form' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Form-ready..." />}>
                  <FormReady />
                </React.Suspense>
              )}
              {imgSubTool === 'watermark' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Image Watermark Studio..." />}>
                  <ImageWatermark />
                </React.Suspense>
              )}
              {imgSubTool === 'vector_svgo' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Vector Tracing & SVGO Studio..." />}>
                  <DesktopGate tool="vector"><VectorFontTools initialTab="vector" filterTabs={['vector', 'svgo']} /></DesktopGate>
                </React.Suspense>
              )}
              {imgSubTool === 'font' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Font Converter..." />}>
                  <DesktopGate tool="fonts"><VectorFontTools initialTab="font" filterTabs={['font']} /></DesktopGate>
                </React.Suspense>
              )}
              {imgSubTool === 'cad_raw' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading CAD & Camera RAW Studio..." />}>
                  <DesktopGate tool="cad-raw"><CadRawTools /></DesktopGate>
                </React.Suspense>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* 3. VIDEO & AUDIO WORKSPACE */}
          {/* ======================================================== */}
          {activeCategory === 'media' && (
            <div className="space-y-6">
              {/* Secondary Sub-Tool Pill Bar */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setMediaSubTool('gif_frames')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    mediaSubTool === 'gif_frames'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Video to GIF & Frame Capture</span>
                  <span className="text-[10px] font-mono opacity-70">Video to GIF / Stills</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMediaSubTool('trimmer')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    mediaSubTool === 'trimmer'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Film className="w-3.5 h-3.5 text-purple-400" />
                  <span>Stream Trimmer</span>
                  <span className="text-[10px] font-mono opacity-70">Lossless Cutter</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMediaSubTool('capture')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    mediaSubTool === 'capture'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <MonitorUp className="w-3.5 h-3.5 text-sky-400" />
                  <span>Screen & Page Capture</span>
                  <DesktopOnlyBadge tool="capture" />
                  <span className="text-[10px] font-mono opacity-70">Screenshot / HTML → PDF</span>
                </button>
              </div>

              {/* Sub-tool Views */}
              {mediaSubTool === 'gif_frames' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Video Frame Studio..." />}>
                  <VideoGifFrames />
                </React.Suspense>
              )}
              {mediaSubTool === 'trimmer' && (
                <React.Suspense fallback={<LoadingSpinner label="Lazy-loading Stream Trimmer Engine..." />}>
                  <MediaTools isTrimmerMode={true} />
                </React.Suspense>
              )}
              {mediaSubTool === 'capture' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Screen & Page Capture..." />}>
                  <DesktopGate tool="capture"><CaptureTools /></DesktopGate>
                </React.Suspense>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* 4. DATA & ARCHIVES WORKSPACE */}
          {/* ======================================================== */}
          {activeCategory === 'data' && (
            <div className="space-y-6">
              {/* Secondary Sub-Tool Pill Bar */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setDataSubTool('archives')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    dataSubTool === 'archives'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Archive className="w-3.5 h-3.5 text-amber-400" />
                  <span>Archive Manager</span>
                  <span className="text-[10px] font-mono opacity-70">ZIP / TAR / GZ</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDataSubTool('table_viewer')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    dataSubTool === 'table_viewer'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Interactive Table Viewer</span>
                  <span className="text-[10px] font-mono opacity-70">Inspect & Preview</span>
                </button>

                <button
                  type="button"
                  onClick={() => setDataSubTool('structured')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    dataSubTool === 'structured'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5 text-sky-400" />
                  <span>Data Transcoder</span>
                  <span className="text-[10px] font-mono opacity-70">JSON ↔ CSV ↔ YAML</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDataSubTool('watch_folders')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    dataSubTool === 'watch_folders'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <FolderSync className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Watch Folders</span>
                  <DesktopOnlyBadge tool="watch-folders" />
                  <span className="text-[10px] font-mono opacity-70">Desktop automation</span>
                </button>
              </div>

              {/* Sub-tool Views */}
              {dataSubTool === 'archives' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Universal Archive Suite..." />}>
                  <ArchiveTools />
                </React.Suspense>
              )}
              {dataSubTool === 'table_viewer' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Interactive Table Viewer..." />}>
                  <SpreadsheetConverter isViewerMode={true} />
                </React.Suspense>
              )}
              {dataSubTool === 'structured' && <DataTools />}
              {dataSubTool === 'watch_folders' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Watch Folders..." />}>
                  <DesktopGate tool="watch-folders"><WatchFolders onOpenLicense={() => setIsLicenseOpen(true)} /></DesktopGate>
                </React.Suspense>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* 5. PRIVACY & SECURITY WORKSPACE */}
          {/* ======================================================== */}
          {activeCategory === 'privacy' && (
            <div className="space-y-6">
              {/* Secondary Sub-Tool Pill Bar */}
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setPrivacySubTool('xray')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    privacySubTool === 'xray'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ScanSearch className="w-3.5 h-3.5 text-teal-400" />
                  <span>File X-Ray</span>
                  <span className="text-[10px] font-mono opacity-70">Leak score</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrivacySubTool('metadata')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    privacySubTool === 'metadata'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-teal-400" />
                  <span>Metadata & EXIF Stripper</span>
                  <span className="text-[10px] font-mono opacity-70">EXIF & GPS Scrubber</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrivacySubTool('redact')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    privacySubTool === 'redact'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5 text-rose-400" />
                  <span>Verified Redaction</span>
                  <DesktopOnlyBadge tool="redact" />
                  <span className="text-[10px] font-mono opacity-70">Words + personal data</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrivacySubTool('hash_audit')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    privacySubTool === 'hash_audit'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Hash className="w-3.5 h-3.5 text-sky-400" />
                  <span>Cryptographic Hash Audit</span>
                  <DesktopOnlyBadge tool="hash-audit" />
                  <span className="text-[10px] font-mono opacity-70">Chain of Custody</span>
                </button>
              </div>

              {/* Sub-tool Views */}
              {privacySubTool === 'xray' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading File X-Ray..." />}>
                  <FileXray />
                </React.Suspense>
              )}
              {privacySubTool === 'metadata' && <MetadataScrubber />}
              {privacySubTool === 'redact' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Verified Redaction..." />}>
                  <DesktopGate tool="redact"><PdfRedact /></DesktopGate>
                </React.Suspense>
              )}
              {privacySubTool === 'hash_audit' && (
                <React.Suspense fallback={<LoadingSpinner label="Loading Forensic Hash Auditor..." />}>
                  <DesktopGate tool="hash-audit"><HashAuditTool /></DesktopGate>
                </React.Suspense>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* 6. WORKFLOWS & RECEIPTS WORKSPACE */}
          {/* ======================================================== */}
          {activeCategory === 'workflows' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800/80 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setWorkflowSubTool('builder')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    workflowSubTool === 'builder'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Workflow className="w-3.5 h-3.5 text-violet-400" />
                  <span>Workflow Builder</span>
                  <DesktopOnlyBadge tool="workflows" />
                  <span className="text-[10px] font-mono opacity-70">Chain tools · batch</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkflowSubTool('verify')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    workflowSubTool === 'verify'
                      ? 'bg-zinc-100 text-zinc-950 shadow-sm font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ReceiptText className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Verify a Receipt</span>
                  <DesktopOnlyBadge tool="receipts" />
                  <span className="text-[10px] font-mono opacity-70">SHA-256 proof</span>
                </button>
              </div>
              <React.Suspense fallback={<LoadingSpinner label="Loading Workflows..." />}>
                {workflowSubTool === 'builder' ? (
                  <DesktopGate tool="workflows"><Workflows /></DesktopGate>
                ) : (
                  <DesktopGate tool="receipts"><ReceiptVerifier /></DesktopGate>
                )}
              </React.Suspense>
            </div>
          )}
        </div>
      </main>

      <WebLimitNotice />
      <UpdateNotice />

      {/* Utilitarian Footer */}
      <footer className="border-t border-zinc-900 bg-zinc-950/90 py-6 text-xs text-zinc-400 transition-colors">
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-12 xl:px-16 flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-[11px]">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-zinc-400 text-center sm:text-left">
            <span className="font-semibold text-zinc-300">ZeroEgress</span>
            <span className="text-zinc-600">·</span>
            <span>No telemetry</span>
            <span className="text-zinc-600">·</span>
            <span>No logins</span>
            <span className="text-zinc-600">·</span>
            <span>100% Client-Side Sandbox</span>
            {bytesSaved > 0 && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-accent" title="Space saved by tools on this device (stored only in this browser)">
                  {formatBytes(bytesSaved, 1)} saved here
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-zinc-400">
            <button
              type="button"
              onClick={() => setIsArchitectureOpen(true)}
              className="hover:text-sky-300 transition-colors flex items-center gap-1 cursor-pointer"
              title="View full system architecture & technical blueprint"
            >
              <FileCode2 className="w-3 h-3 text-sky-400" />
              <span>Architecture Blueprint</span>
            </button>
            <span className="text-zinc-700">|</span>
            <button
              type="button"
              onClick={() => setIsPrivacyOpen(true)}
              className="hover:text-emerald-300 transition-colors flex items-center gap-1 cursor-pointer"
              title="View the network audit and memory diagnostics"
            >
              <Shield className="w-3 h-3 text-emerald-400" />
              <span>Network Audit</span>
            </button>
            <span className="text-zinc-700">|</span>
            <button
              type="button"
              onClick={() => setIsLicenseOpen(true)}
              className="hover:text-amber-300 transition-colors flex items-center gap-1 cursor-pointer"
              title="Compliance audit report and optional organization audit key"
            >
              <Key className="w-3 h-3 text-amber-400" />
              <span>Compliance &amp; Audit</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <ArchitectureModal
        isOpen={isArchitectureOpen}
        onClose={() => setIsArchitectureOpen(false)}
      />
      <PrivacyInfo isOpen={isPrivacyOpen} onClose={() => setIsPrivacyOpen(false)} />
      <LicenseModal
        isOpen={isLicenseOpen}
        onClose={() => setIsLicenseOpen(false)}
        onLicenseChanged={() => {
          window.dispatchEvent(new CustomEvent('zeroegress:license-updated'));
        }}
      />
    </div>
  );
};

export default App;

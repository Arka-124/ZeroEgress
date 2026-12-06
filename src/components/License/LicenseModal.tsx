import React, { useState, useEffect } from 'react';
import { useEscapeKey } from '../ui/useEscapeKey';
import {
  ShieldAlert,
  Key,
  CheckCircle2,
  XCircle,
  Clock,
  Download,
  Trash2,
  Sparkles,
  X,
  FileCheck2,
} from 'lucide-react';
import {
  verifyLicenseKey,
  getStoredLicense,
  storeLicenseKey,
  clearStoredLicense,
} from '../../engine/license/licenseVerifier.ts';
import {
  generateComplianceReport,
  downloadComplianceReportJson,
  downloadComplianceReportHtml,
} from '../../engine/license/complianceReport.ts';
import type { LicenseVerificationResult } from '../../engine/license/types.ts';
import { isTauriEnvironment } from '../../engine/adapters/desktopAdapter.ts';

export interface LicenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLicenseChanged?: () => void;
}

export const LicenseModal: React.FC<LicenseModalProps> = ({
  isOpen,
  onClose,
  onLicenseChanged,
}) => {
  const [keyInput, setKeyInput] = useState('');
  const [currentLicense, setCurrentLicense] = useState<LicenseVerificationResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);

  // Load active stored license on modal open
  useEffect(() => {
    if (isOpen) {
      getStoredLicense().then((res) => {
        setCurrentLicense(res);
        if (res.rawKey) {
          setKeyInput(res.rawKey);
        }
      });
    }
  }, [isOpen]);

  useEscapeKey(isOpen, onClose);

  if (!isOpen) return null;

  const handleVerifyAndActivate = async () => {
    setIsVerifying(true);
    setNotification(null);
    try {
      const res = await verifyLicenseKey(keyInput);

      if (res.isValid) {
        await storeLicenseKey(keyInput);
        setCurrentLicense(res);
        setNotification('Audit key verified. Exported reports now name your organization.');
        onLicenseChanged?.();
      } else {
        setNotification(res.error || 'Verification failed: invalid cryptographic signature.');
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleDeactivate = () => {
    clearStoredLicense();
    setCurrentLicense(null);
    setKeyInput('');
    setNotification('Audit key removed. Nothing else changes: every tool stays free.');
    onLicenseChanged?.();
  };

  const handleExportJson = () => {
    const lic = currentLicense || {
      isValid: false,
      status: 'unlicensed' as const,
      verifiedAt: Date.now(),
      algorithm: 'Ed25519 (RFC 8032)' as const,
      issuer: 'ZeroEgress Offline Root Authority' as const,
    };
    const report = generateComplianceReport(lic);
    downloadComplianceReportJson(report);
  };

  const handleExportHtml = () => {
    const lic = currentLicense || {
      isValid: false,
      status: 'unlicensed' as const,
      verifiedAt: Date.now(),
      algorithm: 'Ed25519 (RFC 8032)' as const,
      issuer: 'ZeroEgress Offline Root Authority' as const,
    };
    const report = generateComplianceReport(lic);
    downloadComplianceReportHtml(report);
  };

  const isTauri = isTauriEnvironment();
  const activeStatus = currentLicense?.status || 'unlicensed';
  const entitlements = currentLicense?.payload?.entitlements || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/55 animate-in fade-in duration-150" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Organization audit key" className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto glass glass-strong glass-scroll rounded-2xl p-6 sm:p-8 text-zinc-100 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-zinc-800/80 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-zinc-800/80 border border-zinc-700/80 flex items-center justify-center text-zinc-100">
              <Key className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
                Compliance Attestation & Audit Export
              </h2>
              <p className="text-xs text-zinc-400 font-mono">
                Free for everyone · No paid license · Optional organization audit key
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Callout Banner */}
        <div className="flex items-center justify-between p-4 rounded-xl border border-zinc-800 bg-zinc-950/60">
          <div className="flex items-center gap-3">
            {activeStatus === 'valid' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : activeStatus === 'expired' ? (
              <Clock className="w-5 h-5 text-amber-400 shrink-0" />
            ) : activeStatus === 'invalid_signature' ? (
              <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-zinc-400 shrink-0" />
            )}
            <div>
              <div className="text-xs font-semibold flex items-center gap-2">
                <span>Organization audit key:</span>
                <span
                  className={`font-mono px-2 py-0.5 rounded text-[10px] ${
                    activeStatus === 'valid'
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                      : activeStatus === 'expired'
                      ? 'bg-amber-950 text-amber-300 border border-amber-800'
                      : activeStatus === 'invalid_signature'
                      ? 'bg-rose-950 text-rose-300 border border-rose-800'
                      : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {activeStatus === 'unlicensed' ? 'NONE (NOT NEEDED)' : activeStatus.toUpperCase().replace('_', ' ')}
                </span>
                {currentLicense?.payload?.tier && (
                  <span className="text-[10px] font-mono text-zinc-400">
                    ({currentLicense.payload.tier.toUpperCase()} TIER)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                {currentLicense?.payload
                  ? `Attested to: ${currentLicense.payload.licensee} ${
                      currentLicense.payload.organization ? `(${currentLicense.payload.organization})` : ''
                    }`
                  : 'ZeroEgress is free and open source (MIT), with no paid tier and no license to buy. All 114 formats are free; OCR, redaction and Watch Folders are in the free desktop app. The key below is only for organizations that sign their own audit keys, to put their name on exported compliance reports.'}
              </p>
            </div>
          </div>
          {currentLicense?.isValid && (
            <button
              type="button"
              onClick={handleDeactivate}
              className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-rose-400 hover:border-rose-800 transition-colors text-xs flex items-center gap-1 cursor-pointer"
              title="Clear attestation key"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Included Capabilities Checklist */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 font-mono">
            Included for everyone, free
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/40 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">Vector PDF Redaction</span>
                <span className="text-[10px] font-mono text-emerald-400 font-bold">
                  {entitlements.includes('vector_pdf_redaction') ? 'ATTESTED' : 'INCLUDED'}
                </span>
              </div>
              <p className="text-[10px] text-zinc-400 leading-relaxed">
                Purge target strings directly from PDF binary streams.
              </p>
            </div>

            <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/40 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">On-Device OCR</span>
                <span className="text-[10px] font-mono text-emerald-400 font-bold">
                  {entitlements.includes('on_device_ocr') ? 'ATTESTED' : 'INCLUDED'}
                </span>
              </div>
              <p className="text-[10px] text-zinc-400 leading-relaxed">
                Inject ISO 32000-1 searchable text layers on scanned pages.
              </p>
            </div>

            <div className="p-3 rounded-lg border border-zinc-800 bg-zinc-950/40 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">Watch Folders</span>
                <span className="text-[10px] font-mono text-emerald-400 font-bold">
                  {entitlements.includes('automated_watch_folders') ? 'ATTESTED' : 'INCLUDED'}
                </span>
              </div>
              <p className="text-[10px] text-zinc-400 leading-relaxed">
                Automated background conversions from monitored local folders.
              </p>
            </div>
          </div>
        </div>

        {/* License Key Input Box */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label htmlFor="license-input-box" className="text-xs font-semibold text-zinc-300">
              Optional organization audit key (not a license):
            </label>
            <span className="text-[10px] font-mono text-zinc-500">
              Ed25519-signed · ZE-PRO.&lt;payload&gt;.&lt;signature&gt;
            </span>
          </div>

          <textarea
            id="license-input-box"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Optional: paste your organization's signed audit key. You do not need one to use ZeroEgress."
            rows={3}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 text-xs font-mono text-zinc-200 focus:outline-none focus:border-zinc-600 transition-colors resize-none"
          />

          {notification && (
            <div className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-950/70 text-xs font-mono text-zinc-300 flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{notification}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleVerifyAndActivate}
              disabled={isVerifying || !keyInput.trim()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-zinc-100 hover:opacity-90 text-zinc-950 disabled:opacity-50 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              {isVerifying ? (
                <>
                  <div className="w-3 h-3 border-2 border-zinc-950 border-t-transparent rounded-full animate-spin" />
                  <span>Verifying…</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Verify audit key</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Compliance audit report export */}
        <div className="border-t border-zinc-800/80 pt-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold text-zinc-200 flex items-center gap-1.5">
                <FileCheck2 className="w-4 h-4 text-emerald-400" />
                <span>Compliance audit report</span>
              </h3>
              <p className="text-[11px] text-zinc-400">
                Export a record of the network audit (every request this page made) and where it ran, with your audit key if you added one.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportJson}
                className="px-3 py-1 text-xs font-mono rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3 text-zinc-400" />
                <span>Audit JSON</span>
              </button>
              <button
                type="button"
                onClick={handleExportHtml}
                className="px-3 py-1 text-xs font-mono rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 transition-colors flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3 text-emerald-400" />
                <span>Audit report (HTML)</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer info */}
        <div className="border-t border-zinc-800/60 pt-3 flex items-center justify-between text-[11px] font-mono text-zinc-500">
          <span>Engine: {isTauri ? 'Tauri Rust Native Desktop' : 'WebAssembly Sandbox (PWA)'}</span>
          <span>Zero External Server Uploads Confirmed</span>
        </div>
      </div>
    </div>
  );
};

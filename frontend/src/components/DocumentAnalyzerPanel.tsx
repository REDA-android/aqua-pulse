import React, { useRef, useState } from 'react';
import { Atom, FileText, Loader2, Sparkles, Upload } from 'lucide-react';
import { analyzeDocumentFile } from '../services/api';
import { DocumentAnalysisResponse } from '../types';

export const DocumentAnalyzerPanel: React.FC = React.memo(() => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    base64Data: string;
    sizeKb: number;
  } | null>(null);
  const [question, setQuestion] = useState('');
  const [extractMolecules, setExtractMolecules] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DocumentAnalysisResponse | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setError('Le fichier dépasse la taille maximale de 20 Mo.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const base64 = dataUrl.includes(',') ? dataUrl.split(',').slice(1).join(',') : dataUrl;
      setSelectedFile({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data: base64,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      });
    };
    reader.onerror = () => setError('Impossible de lire ce fichier local.');
    reader.readAsDataURL(file);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await analyzeDocumentFile({
        filename: selectedFile.name,
        mimeType: selectedFile.mimeType,
        base64Data: selectedFile.base64Data,
        question: question.trim() || undefined,
        extractMolecules,
      });
      setResult(res);
    } catch (err: any) {
      setError(err?.message || "Erreur lors de l'analyse du document.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3 overflow-y-auto scroller pr-0.5">
      <form onSubmit={handleAnalyze} className="spatial-card rounded-2xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-white inline-flex items-center gap-1.5">
            <FileText size={14} className="text-sky-400" />
            <span>Analyse Documentaire & Doc2Mol</span>
          </h3>
          <span className="text-[10px] font-mono text-slate-400">PDF · DOCX · XLSX · PPTX</span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv,.json,.png,.jpg,.jpeg,.webp"
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full py-3 px-3 rounded-xl border border-dashed border-white/20 hover:border-sky-400/50 bg-[#050811]/70 text-xs text-slate-300 flex items-center justify-center gap-2 transition-colors"
        >
          <Upload size={14} className="text-sky-400 shrink-0" />
          <span className="truncate">
            {selectedFile
              ? `${selectedFile.name} (${selectedFile.sizeKb} Ko)`
              : 'Choisir un fichier (PDF, Word, Excel, PowerPoint, Image)'}
          </span>
        </button>

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Question ciblée sur le document (optionnel)..."
          className="w-full h-9 px-3 rounded-xl bg-[#050811] border border-white/10 text-xs text-white placeholder-slate-500 focus:border-sky-400/60 focus:outline-none"
        />

        <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={extractMolecules}
            onChange={(e) => setExtractMolecules(e.target.checked)}
          />
          <span>Extraire formules chimiques et SMILES (Doc2Mol)</span>
        </label>

        <button
          type="submit"
          disabled={!selectedFile || loading}
          className="w-full h-9 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          <span>Analyser avec Gemini 4</span>
        </button>
      </form>

      {error && (
        <p role="alert" className="text-xs text-rose-200 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
          {error}
        </p>
      )}

      {result && (
        <div className="spatial-card rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between text-[10.5px] font-mono text-sky-300">
            <span className="truncate">{result.filename}</span>
            <span>{result.model}</span>
          </div>

          <div className="space-y-1">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Synthèse structurée
            </h4>
            <p className="text-xs text-slate-100 leading-relaxed">{result.summary}</p>
          </div>

          {result.answer && (
            <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/25 space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                Réponse & Points d’action
              </span>
              <p className="text-xs text-sky-50 leading-relaxed">{result.answer}</p>
            </div>
          )}

          {result.keyMetrics.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {result.keyMetrics.map((m, idx) => (
                <div key={idx} className="p-2 rounded-lg bg-[#050811] border border-white/[0.06]">
                  <span className="text-[10px] text-slate-400 block truncate">{m.label}</span>
                  <span className="text-xs font-mono text-white font-semibold tabular-nums">
                    {m.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {result.extractedMolecules.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300 inline-flex items-center gap-1">
                <Atom size={12} />
                <span>Entités moléculaires détectées ({result.extractedMolecules.length})</span>
              </span>
              <div className="space-y-1.5">
                {result.extractedMolecules.map((mol, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-lg bg-[#050811] border border-emerald-400/20 text-[11px]"
                  >
                    <p className="font-semibold text-white">
                      {mol.name}{' '}
                      {mol.formula && (
                        <span className="font-mono text-emerald-300 ml-1">{mol.formula}</span>
                      )}
                    </p>
                    {mol.smilesOrIdentifier && (
                      <p className="font-mono text-[10px] text-slate-400 break-all mt-0.5">
                        {mol.smilesOrIdentifier}
                      </p>
                    )}
                    {mol.context && <p className="text-slate-300 mt-0.5">{mol.context}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

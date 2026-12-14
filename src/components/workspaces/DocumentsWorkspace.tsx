import {
  Check,
  Database,
  Download,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderDown,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatChunkCount } from '../../i18n';
import type { DocumentItem, Language, RagSearchHit } from '../../types';

interface SampleFileEntry {
  name: string;
  sizeBytes: number;
  downloadUrl: string;
}

function formatFileSize(bytes: number, language: Language): string {
  if (bytes < 1024) return `${bytes} ${language === 'ru' ? 'Б' : 'B'}`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} ${language === 'ru' ? 'КБ' : 'KB'}`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} ${language === 'ru' ? 'МБ' : 'MB'}`;
}

interface DocumentsWorkspaceProps {
  language: Language;
  documents: DocumentItem[];
  ragChunkCount: number;
  onDocumentsChange: (docs: DocumentItem[], ragChunkCount: number) => void;
  onLogRefresh: () => void;
}

const SOURCE_LABELS: Record<DocumentItem['sourceType'], { ru: string; en: string }> = {
  text: { ru: 'Plain Text', en: 'Plain Text' },
  rich: { ru: 'Rich Text', en: 'Rich Text' },
  file: { ru: 'Файл', en: 'File' },
  google_doc: { ru: 'Google Документ', en: 'Google Doc' },
  google_sheet: { ru: 'Google Таблица', en: 'Google Sheet' },
  google_slide: { ru: 'Google Презентация', en: 'Google Slides' },
};

function parseCsvPreview(csvText: string): string[][] {
  return csvText
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(0, 60)
    .map((line) => {
      const cells: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          cells.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    });
}

export function DocumentsWorkspace({
  language,
  documents,
  ragChunkCount,
  onDocumentsChange,
  onLogRefresh,
}: DocumentsWorkspaceProps) {
  const [selectedDocId, setSelectedDocId] = useState<string>(documents[0]?.id || '');
  const [mode, setMode] = useState<'docs' | 'rag'>('docs');
  const [showNewForm, setShowNewForm] = useState(false);
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [showSamplesPanel, setShowSamplesPanel] = useState(false);
  const [sampleDocs, setSampleDocs] = useState<SampleFileEntry[]>([]);
  const [importingSample, setImportingSample] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<'text' | 'rich'>('text');
  const [newContent, setNewContent] = useState('');
  const [googleUrl, setGoogleUrl] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Editor state for selected document
  const selectedDoc = documents.find((d) => d.id === selectedDocId) || documents[0];
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [savingDoc, setSavingDoc] = useState(false);

  // RAG search state
  const [ragQuery, setRagQuery] = useState('');
  const [ragHits, setRagHits] = useState<RagSearchHit[]>([]);
  const [ragSearching, setRagSearching] = useState(false);
  const [ragUsedOpenAi, setRagUsedOpenAi] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/test-samples')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { documents?: SampleFileEntry[] } | null) => {
        if (data?.documents) setSampleDocs(data.documents);
      })
      .catch(() => {
        // ignore optional sample fetch errors
      });
  }, []);

  useEffect(() => {
    if (selectedDoc) {
      setSelectedDocId(selectedDoc.id);
      setEditTitle(selectedDoc.title);
      setEditContent(selectedDoc.content);
    }
  }, [selectedDoc?.id, selectedDoc?.updatedAt]);

  const handleImportSampleDocs = async (filenames?: string[]) => {
    const key = filenames && filenames.length === 1 ? filenames[0] : '__all__';
    setImportingSample(key);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/test-samples/documents/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(filenames ? { filenames } : {}),
      });
      const data = (await res.json()) as {
        documents?: DocumentItem[];
        allDocuments?: DocumentItem[];
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok)
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Не удалось добавить тестовые документы'
              : 'Failed to import sample documents'),
        );
      const nextDocs = data.allDocuments || [...(data.documents || []), ...documents];
      onDocumentsChange(nextDocs, data.ragChunkCount ?? ragChunkCount);
      if (data.documents && data.documents[0]) {
        setSelectedDocId(data.documents[0].id);
      }
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingSample(null);
    }
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title:
            newTitle.trim() ||
            (language === 'ru' ? 'Новый документ' : 'New document'),
          sourceType: newType,
          content: newContent,
          richHtml:
            newType === 'rich'
              ? `<p>${newContent.replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`
              : undefined,
        }),
      });
      const data = (await res.json()) as {
        document?: DocumentItem;
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok || !data.document)
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Ошибка создания документа'
              : 'Failed to create document'),
        );
      onDocumentsChange([data.document, ...documents], data.ragChunkCount ?? ragChunkCount);
      setSelectedDocId(data.document.id);
      setShowNewForm(false);
      setNewTitle('');
      setNewContent('');
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      const res = await fetch('/api/documents/upload', { method: 'POST', body: fd });
      const data = (await res.json()) as {
        documents?: DocumentItem[];
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok)
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Ошибка загрузки файлов'
              : 'Failed to upload files'),
        );
      const added = data.documents || [];
      onDocumentsChange([...added, ...documents], data.ragChunkCount ?? ragChunkCount);
      if (added[0]) setSelectedDocId(added[0].id);
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddGoogleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleUrl.trim()) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/documents/google-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: googleUrl.trim() }),
      });
      const data = (await res.json()) as {
        document?: DocumentItem;
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok || !data.document)
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Не удалось загрузить ссылку'
              : 'Failed to import Google link'),
        );
      onDocumentsChange([data.document, ...documents], data.ragChunkCount ?? ragChunkCount);
      setSelectedDocId(data.document.id);
      setGoogleUrl('');
      setShowGoogleModal(false);
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleSyncGoogleDoc = async (docId: string) => {
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/sync`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        document?: DocumentItem;
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok || !data.document)
        throw new Error(
          data.error ||
            (language === 'ru' ? 'Ошибка синхронизации' : 'Sync failed'),
        );
      onDocumentsChange(
        documents.map((d) => (d.id === docId ? data.document! : d)),
        data.ragChunkCount ?? ragChunkCount,
      );
      setEditTitle(data.document.title);
      setEditContent(data.document.content);
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveSelectedDoc = async () => {
    if (!selectedDoc) return;
    setSavingDoc(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(selectedDoc.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle.trim() || selectedDoc.title,
          content: editContent,
        }),
      });
      const data = (await res.json()) as {
        document?: DocumentItem;
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok || !data.document)
        throw new Error(
          data.error ||
            (language === 'ru' ? 'Ошибка сохранения' : 'Save failed'),
        );
      onDocumentsChange(
        documents.map((d) => (d.id === selectedDoc.id ? data.document! : d)),
        data.ragChunkCount ?? ragChunkCount,
      );
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingDoc(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { ragChunkCount?: number };
    const remaining = documents.filter((d) => d.id !== docId);
    onDocumentsChange(remaining, data.ragChunkCount ?? ragChunkCount);
    if (selectedDocId === docId) {
      setSelectedDocId(remaining[0]?.id || '');
    }
  };

  const handleRagSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragQuery.trim()) return;
    setRagSearching(true);
    try {
      const res = await fetch('/api/rag/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: ragQuery.trim(), topK: 8 }),
      });
      const data = (await res.json()) as {
        hits: RagSearchHit[];
        usedOpenAi: boolean;
      };
      setRagHits(data.hits || []);
      setRagUsedOpenAi(Boolean(data.usedOpenAi));
      onLogRefresh();
    } finally {
      setRagSearching(false);
    }
  };

  const applyRichFormat = (marker: string) => {
    setEditContent((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${marker} `);
  };

  return (
    <div className="@container h-full min-w-0 flex flex-col overflow-hidden bg-white dark:bg-slate-900">
      {/* Top Toolbar */}
      <div className="px-4 @[540px]:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('docs');
              setShowNewForm((v) => !v);
              setShowGoogleModal(false);
              setShowSamplesPanel(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>{language === 'ru' ? 'Создать документ' : 'Create document'}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busyAction}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-orange-600" />
            <span>{language === 'ru' ? 'Добавить файл' : 'Upload file'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.md,.csv,.json"
            className="hidden"
            onChange={(e) => handleUploadFiles(e.target.files)}
          />

          <button
            type="button"
            onClick={() => {
              setMode('docs');
              setShowGoogleModal((v) => !v);
              setShowNewForm(false);
              setShowSamplesPanel(false);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 text-blue-600" />
            <span>{language === 'ru' ? 'Google-ссылка' : 'Google link'}</span>
          </button>

          {sampleDocs.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMode('docs');
                setShowSamplesPanel((v) => !v);
                setShowNewForm(false);
                setShowGoogleModal(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                showSamplesPanel
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <FolderDown className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                {language === 'ru' ? 'Тестовые документы' : 'Sample docs'} ({sampleDocs.length})
              </span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMode(mode === 'rag' ? 'docs' : 'rag')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            mode === 'rag'
              ? 'bg-orange-600 border-orange-600 text-white'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span>
            {language === 'ru' ? 'База RAG' : 'RAG index'} ({ragChunkCount})
          </span>
        </button>
      </div>

      {errorMsg && (
        <div className="mx-5 mt-3 p-2.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 shrink-0">
          {errorMsg}
        </div>
      )}

      {/* Create Blank/Plain/Rich Document Panel */}
      {showNewForm && (
        <form
          onSubmit={handleCreateDoc}
          className="mx-5 mt-3 p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-slate-950 space-y-2.5 shrink-0"
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={language === 'ru' ? 'Название документа...' : 'Document title...'}
              className="flex-1 min-w-[180px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as 'text' | 'rich')}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            >
              <option value="text">Plain Text</option>
              <option value="rich">Rich Text</option>
            </select>
          </div>
          <textarea
            rows={3}
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder={
              language === 'ru'
                ? 'Текст документа (можно оставить пустым)...'
                : 'Document text (optional)...'
            }
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="px-3 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              {language === 'ru' ? 'Отмена' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busyAction}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
            >
              {busyAction
                ? '...'
                : language === 'ru'
                  ? 'Создать и индексировать'
                  : 'Create & index'}
            </button>
          </div>
        </form>
      )}

      {/* Import Google Docs/Sheets/Slides Panel */}
      {showGoogleModal && (
        <form
          onSubmit={handleAddGoogleLink}
          className="mx-5 mt-3 p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-slate-950 space-y-2 shrink-0"
        >
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
            {language === 'ru'
              ? 'Вставьте открытую на чтение ссылку Google Документа, Таблицы или Презентации'
              : 'Paste a public read-only link to a Google Doc, Sheet, or Slides deck'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              required
              value={googleUrl}
              onChange={(e) => setGoogleUrl(e.target.value)}
              placeholder={
                language === 'ru'
                  ? 'https://docs.google.com/document/d/... или /spreadsheets/d/... или /presentation/d/...'
                  : 'https://docs.google.com/document/d/... or /spreadsheets/d/... or /presentation/d/...'
              }
              className="flex-1 min-w-[140px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busyAction}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0"
            >
              {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{language === 'ru' ? 'Выгрузить' : 'Import'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Sample Documents Panel */}
      {showSamplesPanel && sampleDocs.length > 0 && (
        <div className="mx-5 mt-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {language === 'ru'
                ? 'Готовые тестовые документы: можно скачать файлом или сразу добавить в базу RAG'
                : 'Ready sample documents: download files or import directly into RAG'}
            </div>
            <button
              type="button"
              disabled={
                importingSample !== null ||
                sampleDocs.every((sample) => documents.some((doc) => doc.title === sample.name))
              }
              onClick={() => handleImportSampleDocs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              {importingSample === '__all__' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderDown className="w-3.5 h-3.5" />
              )}
              <span>
                {sampleDocs.every((sample) => documents.some((doc) => doc.title === sample.name))
                  ? language === 'ru'
                    ? 'Все добавлены'
                    : 'All imported'
                  : language === 'ru'
                    ? 'Добавить все в базу'
                    : 'Import all'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {sampleDocs.map((sample) => {
              const existing = documents.find((doc) => doc.title === sample.name);
              const isBusy = importingSample === sample.name || importingSample === '__all__';
              return (
                <div
                  key={sample.name}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                      {sample.name}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {formatFileSize(sample.sizeBytes, language)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={sample.downloadUrl}
                      download={sample.name}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      title={language === 'ru' ? 'Скачать файл' : 'Download file'}
                    >
                      <Download className="w-3 h-3" />
                      <span>{language === 'ru' ? 'Скачать' : 'Download'}</span>
                    </a>
                    {existing ? (
                      <button
                        type="button"
                        onClick={() => setSelectedDocId(existing.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>{language === 'ru' ? 'В базе' : 'Added'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={importingSample !== null}
                        onClick={() => handleImportSampleDocs([sample.name])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-medium cursor-pointer"
                      >
                        {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>{language === 'ru' ? 'Добавить' : 'Add'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content Area: Documents Split OR RAG Explorer */}
      {mode === 'rag' ? (
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                  {language === 'ru'
                    ? 'Векторный поиск по RAG-базе (IndexFlatIP)'
                    : 'Vector search across RAG index (IndexFlatIP)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {language === 'ru'
                    ? 'Индексированы документы, Google-ссылки, совещания и события календаря · Всего чанков:'
                    : 'Indexed documents, Google links, meetings, Telegram chats, and calendar events · Total chunks:'}{' '}
                  <span className="font-mono font-semibold">{ragChunkCount}</span>
                </p>
              </div>
            </div>

            <form onSubmit={handleRagSearch} className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={ragQuery}
                  onChange={(e) => setRagQuery(e.target.value)}
                  placeholder={
                    language === 'ru'
                      ? 'Введите смысловой запрос для поиска по чанкам...'
                      : 'Enter a semantic query to search indexed chunks...'
                  }
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
                />
              </div>
              <button
                type="submit"
                disabled={ragSearching}
                className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer shrink-0"
              >
                {ragSearching
                  ? language === 'ru'
                    ? 'Поиск...'
                    : 'Searching...'
                  : language === 'ru'
                    ? 'Найти чанки'
                    : 'Search chunks'}
              </button>
            </form>
          </div>

          {ragHits.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs text-slate-500">
                {language === 'ru' ? 'Режим поиска:' : 'Search mode:'}{' '}
                {ragUsedOpenAi
                  ? language === 'ru'
                    ? 'OpenAI / векторные эмбеддинги (text-embedding-3-large) + косинусное сходство'
                    : 'OpenAI / vector embeddings (text-embedding-3-large) + cosine similarity'
                  : language === 'ru'
                    ? 'Локальный гибридный индекс (укажите API-ключ для векторных эмбеддингов)'
                    : 'Local hybrid index (add an API key for vector embeddings)'}
              </div>
              {ragHits.map((hit) => (
                <div
                  key={hit.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {hit.sourceTitle}{' '}
                      <span className="font-normal text-slate-400">
                        · {language === 'ru' ? 'чанк' : 'chunk'} #{hit.chunkIndex + 1} ·{' '}
                        {hit.sourceType === 'meeting'
                          ? language === 'ru'
                            ? 'Совещание'
                            : 'Meeting'
                          : hit.sourceType === 'calendar'
                            ? language === 'ru'
                              ? 'Календарь'
                              : 'Calendar'
                            : hit.sourceType === 'telegram'
                              ? 'Telegram'
                              : language === 'ru'
                                ? 'Документ'
                                : 'Document'}
                      </span>
                    </div>
                    <span className="font-mono text-blue-600 dark:text-blue-400 font-medium">
                      score: {hit.score.toFixed(3)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                    {hit.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col @[540px]:flex-row overflow-hidden min-h-0">
          {/* Documents List */}
          <div className="w-full @[540px]:w-52 @[700px]:w-64 max-h-44 @[540px]:max-h-none shrink-0 border-b @[540px]:border-b-0 @[540px]:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-y-auto p-3 space-y-1.5">
            {documents.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                {language === 'ru' ? 'Нет документов' : 'No documents'}
              </div>
            ) : (
              documents.map((doc) => {
                const active = selectedDoc?.id === doc.id;
                return (
                  <div
                    key={doc.id}
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`p-2.5 rounded-lg cursor-pointer transition-colors group border ${
                      active
                        ? 'bg-white dark:bg-slate-900 border-blue-300 dark:border-blue-800 shadow-xs'
                        : 'border-transparent hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {doc.sourceType === 'google_sheet' ? (
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                        )}
                        <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {doc.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteDoc(doc.id);
                        }}
                        className="p-0.5 text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400 mt-1">
                      <span>{SOURCE_LABELS[doc.sourceType][language]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        {formatChunkCount(doc.chunkCount, language)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Selected Document Viewer & Editor */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden p-3 @[540px]:p-5">
            {selectedDoc ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="flex-1 min-w-[120px] font-display font-semibold text-base text-slate-900 dark:text-slate-100 bg-transparent outline-none border-b border-transparent focus:border-blue-500 pb-0.5"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedDoc.sourceUrl && (
                      <>
                        <a
                          href={selectedDoc.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <span>Google</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleSyncGoogleDoc(selectedDoc.id)}
                          disabled={busyAction}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${busyAction ? 'animate-spin' : ''}`}
                          />
                          <span>{language === 'ru' ? 'Обновить' : 'Refresh'}</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={handleSaveSelectedDoc}
                      disabled={savingDoc}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {savingDoc ? '...' : language === 'ru' ? 'Сохранить' : 'Save'}
                      </span>
                    </button>
                  </div>
                </div>

                {selectedDoc.sourceType === 'rich' && (
                  <div className="flex items-center gap-1.5 py-2 border-b border-slate-100 dark:border-slate-800 text-xs shrink-0">
                    <span className="text-slate-400 mr-1">
                      {language === 'ru' ? 'Rich-формат:' : 'Rich format:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => applyRichFormat('##')}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                    >
                      H2
                    </button>
                    <button
                      type="button"
                      onClick={() => applyRichFormat('-')}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {language === 'ru' ? 'Список' : 'List'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyRichFormat(language === 'ru' ? '**Выделение**' : '**Bold**')
                      }
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold cursor-pointer"
                    >
                      B
                    </button>
                  </div>
                )}

                {selectedDoc.sourceType === 'google_sheet' ? (
                  <div className="flex-1 overflow-auto mt-3 rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs">
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {parseCsvPreview(editContent).map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? 'bg-slate-50 dark:bg-slate-800/80 font-semibold'
                                : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3 py-2 border-r last:border-r-0 border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="flex-1 mt-3 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60 p-4 text-sm text-slate-800 dark:text-slate-200 leading-relaxed outline-none focus:border-blue-500 resize-none font-sans"
                  />
                )}
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                {language === 'ru'
                  ? 'Выберите или создайте документ'
                  : 'Select or create a document'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

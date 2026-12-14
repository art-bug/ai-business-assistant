import {
  CalendarClock,
  CheckCircle2,
  Download,
  FileAudio,
  FileText,
  FileVideo,
  FolderDown,
  Loader2,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatChunkCount, localizeDurationLabel } from '../../i18n';
import type { ChatMessage, Language, MeetingItem, SuggestedTask } from '../../types';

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

interface MeetingsWorkspaceProps {
  language: Language;
  meetings: MeetingItem[];
  onMeetingsUpdated: (payload: {
    meetings: MeetingItem[];
    suggestedTasks?: SuggestedTask[];
    meetingsChatMessages?: ChatMessage[];
    ragChunkCount?: number;
  }) => void;
  onLogRefresh: () => void;
}

export function MeetingsWorkspace({
  language,
  meetings,
  onMeetingsUpdated,
  onLogRefresh,
}: MeetingsWorkspaceProps) {
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(meetings[0]?.id || '');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sampleMeetings, setSampleMeetings] = useState<SampleFileEntry[]>([]);
  const [showSamples, setShowSamples] = useState(true);
  const [importingSampleName, setImportingSampleName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/test-samples')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { meetings?: SampleFileEntry[] } | null) => {
        if (data?.meetings) setSampleMeetings(data.meetings);
      })
      .catch(() => {
        // ignore optional sample fetch errors
      });
  }, []);

  const selectedMeeting =
    meetings.find((m) => m.id === selectedMeetingId) || meetings[0];

  const handleImportSampleMeeting = async (filename: string) => {
    setImportingSampleName(filename);
    setUploadError(null);
    try {
      const res = await fetch('/api/test-samples/meetings/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename }),
      });
      const data = (await res.json()) as {
        meetings?: MeetingItem[];
        allMeetings?: MeetingItem[];
        suggestedTasks?: SuggestedTask[];
        meetingsChatMessages?: ChatMessage[];
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Не удалось расшифровать тестовое аудио'
              : 'Failed to transcribe sample audio'),
        );
      }
      const created = data.meetings || [];
      const nextList = data.allMeetings || [...created, ...meetings];
      onMeetingsUpdated({
        meetings: nextList,
        suggestedTasks: data.suggestedTasks,
        meetingsChatMessages: data.meetingsChatMessages,
        ragChunkCount: data.ragChunkCount,
      });
      if (created[0]) {
        setSelectedMeetingId(created[0].id);
      }
      onLogRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setImportingSampleName(null);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setUploadError(null);

    try {
      const fd = new FormData();
      Array.from(fileList).forEach((f) => fd.append('files', f));
      const res = await fetch('/api/meetings/upload', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as {
        meetings?: MeetingItem[];
        errors?: string[];
        suggestedTasks?: SuggestedTask[];
        meetingsChatMessages?: ChatMessage[];
        ragChunkCount?: number;
        error?: string;
      };
      if (!res.ok && (!data.meetings || data.meetings.length === 0)) {
        throw new Error(
          data.errors?.join('; ') ||
            data.error ||
            (language === 'ru'
              ? 'Не удалось обработать файлы совещания'
              : 'Failed to process meeting files'),
        );
      }
      if (data.errors && data.errors.length > 0) {
        setUploadError(data.errors.join('; '));
      }
      const created = data.meetings || [];
      const nextList = [...created, ...meetings];
      onMeetingsUpdated({
        meetings: nextList,
        suggestedTasks: data.suggestedTasks,
        meetingsChatMessages: data.meetingsChatMessages,
        ragChunkCount: data.ragChunkCount,
      });
      if (created[0]) {
        setSelectedMeetingId(created[0].id);
      }
      onLogRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteMeeting = async (id: string) => {
    const res = await fetch(`/api/meetings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { ragChunkCount?: number };
    const remaining = meetings.filter((m) => m.id !== id);
    onMeetingsUpdated({
      meetings: remaining,
      ragChunkCount: data.ragChunkCount,
    });
    if (selectedMeetingId === id) {
      setSelectedMeetingId(remaining[0]?.id || '');
    }
  };

  return (
    <div className="@container h-full min-w-0 flex flex-col overflow-hidden bg-white dark:bg-slate-900">
      {/* Top Upload Button + Persistent Drag-and-Drop Dropzone */}
      <div className="p-3 @[540px]:p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {language === 'ru' ? 'Совещания и расшифровки' : 'Meetings & transcripts'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ru'
                ? 'Загруженные встречи попадают в RAG, создают предложения задач и документы в чате'
                : 'Uploaded meetings index into RAG and propose tasks & documents'}
            </p>
          </div>

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer shrink-0"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>
              {uploading
                ? language === 'ru'
                  ? 'Обработка...'
                  : 'Processing...'
                : language === 'ru'
                  ? 'Загрузить совещание'
                  : 'Upload meeting'}
            </span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="audio/*,video/*,.mp3,.wav,.m4a,.mp4,.mov,.webm,.txt,.md,.srt,.vtt"
            className="hidden"
            onChange={(e) => handleUploadFiles(e.target.files)}
          />
        </div>

        {/* Always-ready Drag & Drop area for effortless demos without Explorer */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleUploadFiles(e.dataTransfer.files);
          }}
          className={`rounded-xl border-2 border-dashed px-4 py-3 text-center transition-colors ${
            dragging
              ? 'border-orange-500 bg-orange-50/70 dark:bg-orange-950/30'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 hover:border-blue-400'
          }`}
        >
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {uploading
              ? language === 'ru'
                ? 'Идет транскрибация аудио/видео на сервере и поиск дублей задач...'
                : 'Transcribing audio/video on server and checking for duplicate tasks...'
              : language === 'ru'
                ? 'Перетащите сюда один или несколько файлов (аудио, видео или готовый транскрипт .txt / .md / .srt)'
                : 'Drag and drop one or multiple audio, video, or transcript files here'}
          </p>
        </div>

        {sampleMeetings.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 px-3.5 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                <FolderDown className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  {language === 'ru'
                    ? `Тестовые аудиосовещания (${sampleMeetings.length})`
                    : `Sample audio meetings (${sampleMeetings.length})`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowSamples((v) => !v)}
                className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {showSamples
                  ? language === 'ru'
                    ? 'Скрыть'
                    : 'Hide'
                  : language === 'ru'
                    ? 'Показать'
                    : 'Show'}
              </button>
            </div>

            {showSamples && (
              <div className="grid grid-cols-1 gap-1.5">
                {sampleMeetings.map((sample) => {
                  const isImporting = importingSampleName === sample.name;
                  return (
                    <div
                      key={sample.name}
                      className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileAudio className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                        <span className="text-xs text-slate-800 dark:text-slate-100 truncate">
                          {sample.name}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono shrink-0">
                          {formatFileSize(sample.sizeBytes, language)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <a
                          href={sample.downloadUrl}
                          download={sample.name}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Download className="w-3 h-3" />
                          <span>{language === 'ru' ? 'Скачать' : 'Download'}</span>
                        </a>
                        <button
                          type="button"
                          disabled={uploading || importingSampleName !== null}
                          onClick={() => handleImportSampleMeeting(sample.name)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-medium cursor-pointer"
                        >
                          {isImporting ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          <span>
                            {isImporting
                              ? language === 'ru'
                                ? 'Расшифровка...'
                                : 'Transcribing...'
                              : language === 'ru'
                                ? 'Загрузить и расшифровать'
                                : 'Transcribe'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {uploadError && (
          <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {uploadError}
          </div>
        )}
      </div>

      {/* 2-pane split (List + Detail = 4th visual column on screen) */}
      <div className="flex-1 flex flex-col @[540px]:flex-row overflow-hidden min-h-0">
        {/* Column 3: Meetings List */}
        <div className="w-full @[540px]:w-52 @[700px]:w-64 max-h-44 @[540px]:max-h-none shrink-0 border-b @[540px]:border-b-0 @[540px]:border-r border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 overflow-y-auto p-3 space-y-1.5">
          {meetings.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {language === 'ru' ? 'Список совещаний пуст' : 'No meetings yet'}
            </div>
          ) : (
            meetings.map((mtg) => {
              const active = selectedMeeting?.id === mtg.id;
              const Icon =
                mtg.mediaType === 'video'
                  ? FileVideo
                  : mtg.mediaType === 'audio'
                    ? FileAudio
                    : FileText;
              return (
                <div
                  key={mtg.id}
                  onClick={() => setSelectedMeetingId(mtg.id)}
                  className={`p-3 rounded-lg cursor-pointer transition-colors group border ${
                    active
                      ? 'bg-white dark:bg-slate-900 border-blue-300 dark:border-blue-800 shadow-xs'
                      : 'border-transparent hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <Icon className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                        {mtg.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteMeeting(mtg.id);
                      }}
                      className="p-0.5 text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1.5 font-mono">
                    <span>
                      {new Date(mtg.startedAt).toLocaleDateString(
                        language === 'ru' ? 'ru-RU' : 'en-US',
                        {
                          day: '2-digit',
                          month: '2-digit',
                        },
                      )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{localizeDurationLabel(mtg.durationLabel, language)}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Column 4: Selected Meeting Summary & Transcript */}
        <div className="flex-1 min-w-0 overflow-y-auto p-3 @[540px]:p-5 space-y-5">
          {selectedMeeting ? (
            <>
              <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
                  {selectedMeeting.title}
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
                  <span className="inline-flex items-center gap-1 font-mono">
                    <CalendarClock className="w-3.5 h-3.5 text-blue-600" />
                    {new Date(selectedMeeting.startedAt).toLocaleString(
                      language === 'ru' ? 'ru-RU' : 'en-US',
                      {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      },
                    )}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{localizeDurationLabel(selectedMeeting.durationLabel, language)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedMeeting.fileName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    RAG: {formatChunkCount(selectedMeeting.chunkCount, language)}
                  </span>
                </div>
              </div>

              {/* Short Summary */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'ru' ? 'Краткое содержание' : 'Summary'}
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {selectedMeeting.summary}
                </p>
              </div>

              {/* Key Decisions */}
              {selectedMeeting.keyDecisions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {language === 'ru' ? 'Ключевые договоренности' : 'Key decisions'}
                  </div>
                  <ul className="space-y-1.5">
                    {selectedMeeting.keyDecisions.map((dec, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                        <span>{dec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Full Transcript */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'ru' ? 'Транскрибированный текст' : 'Full transcript'}
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed font-sans">
                  {selectedMeeting.transcript}
                </div>
              </div>
            </>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">
              {language === 'ru'
                ? 'Выберите совещание слева или перетащите файл выше'
                : 'Select a meeting on the left or drop a file above'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

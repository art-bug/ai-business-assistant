import {
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { I18N } from '../../i18n';
import type { CalendarEvent, Language } from '../../types';

interface CalendarWorkspaceProps {
  language: Language;
  googleConnected: boolean;
  refreshSignal: number;
  onOpenSettings: () => void;
  onLogRefresh: () => void;
}

// Authentic Google Calendar Event color palette (colorId 1..11)
const GOOGLE_CALENDAR_COLORS: Record<
  string,
  { bg: string; border: string; text: string; dot: string }
> = {
  '1': { bg: '#7986CB', border: '#5C6BC0', text: '#FFFFFF', dot: '#7986CB' }, // Lavender
  '2': { bg: '#33B679', border: '#2E7D32', text: '#FFFFFF', dot: '#33B679' }, // Sage
  '3': { bg: '#8E24AA', border: '#6A1B9A', text: '#FFFFFF', dot: '#8E24AA' }, // Grape
  '4': { bg: '#E67C73', border: '#D84315', text: '#FFFFFF', dot: '#E67C73' }, // Flamingo
  '5': { bg: '#F6BF26', border: '#F57F17', text: '#1E293B', dot: '#F6BF26' }, // Banana
  '6': { bg: '#F4511E', border: '#D84315', text: '#FFFFFF', dot: '#F4511E' }, // Tangerine
  '7': { bg: '#039BE5', border: '#0277BD', text: '#FFFFFF', dot: '#039BE5' }, // Peacock (default)
  '8': { bg: '#616161', border: '#424242', text: '#FFFFFF', dot: '#616161' }, // Graphite
  '9': { bg: '#3F51B5', border: '#283593', text: '#FFFFFF', dot: '#3F51B5' }, // Blueberry
  '10': { bg: '#0B8043', border: '#1B5E20', text: '#FFFFFF', dot: '#0B8043' }, // Basil
  '11': { bg: '#D50000', border: '#B71C1C', text: '#FFFFFF', dot: '#D50000' }, // Tomato
};

const HOURS = Array.from({ length: 14 }, (_, i) => i + 8); // 08:00 - 21:00
const HOUR_HEIGHT = 48; // px per hour

function getStartOfWeek(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  d.setDate(d.getDate() + diff);
  return d;
}

export function CalendarWorkspace({
  language,
  googleConnected,
  refreshSignal,
  onOpenSettings,
  onLogRefresh,
}: CalendarWorkspaceProps) {
  const t = I18N[language];
  const [weekStart, setWeekStart] = useState<Date>(() => getStartOfWeek(new Date()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [newSummary, setNewSummary] = useState('');
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newStartTime, setNewStartTime] = useState('10:00');
  const [newEndTime, setNewEndTime] = useState('11:00');
  const [newDesc, setNewDesc] = useState('');
  const [newColorId, setNewColorId] = useState('7');
  const [creating, setCreating] = useState(false);

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart);
        d.setDate(weekStart.getDate() + i);
        return d;
      }),
    [weekStart],
  );

  const loadEvents = async () => {
    setLoading(true);
    setErrorMsg(null);
    const timeMin = weekStart.toISOString();
    const endOfWeek = new Date(weekStart);
    endOfWeek.setDate(weekStart.getDate() + 7);
    const timeMax = endOfWeek.toISOString();

    try {
      const res = await fetch(
        `/api/calendar/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`,
      );
      const data = (await res.json()) as {
        configured: boolean;
        events: CalendarEvent[];
        error?: string;
      };
      if (data.error) setErrorMsg(data.error);
      setEvents(data.events || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (googleConnected) {
      loadEvents();
    } else {
      setEvents([]);
    }
  }, [googleConnected, weekStart, refreshSignal]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSummary.trim()) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const startIso = new Date(`${newDate}T${newStartTime}:00`).toISOString();
      const endIso = new Date(`${newDate}T${newEndTime}:00`).toISOString();
      const res = await fetch('/api/calendar/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: newSummary.trim(),
          description: newDesc.trim() || undefined,
          start: startIso,
          end: endIso,
          colorId: newColorId,
        }),
      });
      const data = (await res.json()) as { event?: CalendarEvent; error?: string };
      if (!res.ok)
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Не удалось создать событие'
              : 'Failed to create event'),
        );
      setShowCreateModal(false);
      setNewSummary('');
      setNewDesc('');
      await loadEvents();
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      await fetch(`/api/calendar/events/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      setSelectedEvent(null);
      await loadEvents();
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const shiftWeek = (deltaWeeks: number) => {
    const next = new Date(weekStart);
    next.setDate(weekStart.getDate() + deltaWeeks * 7);
    setWeekStart(next);
  };

  const locale = language === 'ru' ? 'ru-RU' : 'en-US';
  const monthLabel = weekDays[0].toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
  });

  if (!googleConnected) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center mb-4">
          <Settings className="w-6 h-6 text-blue-600 dark:text-blue-400" />
        </div>
        <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
          {t.connectCalendarTitle}
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mt-2 leading-relaxed">
          {t.connectCalendarDesc}
        </p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="mt-5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer"
        >
          {t.goToSettings}
        </button>
      </div>
    );
  }

  return (
    <div className="@container h-full min-w-0 flex flex-col overflow-hidden relative bg-white dark:bg-slate-900">
      {/* Calendar Top Controls */}
      <div className="px-4 @[540px]:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekStart(getStartOfWeek(new Date()))}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {language === 'ru' ? 'Сегодня' : 'Today'}
          </button>

          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => shiftWeek(-1)}
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Previous week"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => shiftWeek(1)}
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer border-l border-slate-200 dark:border-slate-700"
              aria-label="Next week"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 capitalize ml-1">
            {monthLabel}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadEvents}
            disabled={loading}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            title={language === 'ru' ? 'Обновить' : 'Refresh'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{language === 'ru' ? 'Создать' : 'New event'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mx-5 mt-3 p-2.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 shrink-0">
          {errorMsg}
        </div>
      )}

      {/* Scrollable Week Grid Container */}
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="min-w-[540px]">
          {/* Weekly Header Strip */}
          <div className="sticky top-0 z-20 grid grid-cols-[56px_repeat(7,1fr)] border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-xs">
            <div className="border-r border-slate-200 dark:border-slate-800" />
            {weekDays.map((day) => {
              const isToday = day.toDateString() === new Date().toDateString();
              return (
                <div
                  key={day.toISOString()}
                  className="py-2 px-2 text-center border-r last:border-r-0 border-slate-200 dark:border-slate-800"
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 uppercase">
                    {day.toLocaleDateString(locale, { weekday: 'short' })}
                  </div>
                  <div
                    className={`mt-0.5 inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-mono font-semibold ${
                      isToday
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {day.getDate()}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Hourly Grid */}
          <div
            className="grid grid-cols-[56px_repeat(7,1fr)] relative"
            style={{ height: `${HOURS.length * HOUR_HEIGHT}px` }}
          >
          {/* Time Labels Column */}
          <div className="border-r border-slate-200 dark:border-slate-800 relative">
            {HOURS.map((hr, idx) => (
              <div
                key={hr}
                style={{ top: `${idx * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                className="absolute inset-x-0 pr-2 text-right font-mono text-[10px] text-slate-400 -mt-1.5"
              >
                {String(hr).padStart(2, '0')}:00
              </div>
            ))}
          </div>

          {/* 7 Day Columns */}
          {weekDays.map((day) => {
            const dayStr = day.toDateString();
            const dayEvents = events.filter((ev) => {
              if (!ev.start) return false;
              const evDate = new Date(ev.start);
              return evDate.toDateString() === dayStr;
            });

            return (
              <div
                key={dayStr}
                className="relative border-r last:border-r-0 border-slate-200 dark:border-slate-800"
              >
                {/* Hour Grid Lines */}
                {HOURS.map((hr) => (
                  <div
                    key={hr}
                    style={{ height: `${HOUR_HEIGHT}px` }}
                    className="border-b border-slate-100 dark:border-slate-800/70"
                  />
                ))}

                {/* Event Blocks */}
                {dayEvents.map((ev) => {
                  const startDt = new Date(ev.start);
                  const endDt = ev.end ? new Date(ev.end) : new Date(startDt.getTime() + 3600_000);
                  const startHourFloat =
                    ev.allDay
                      ? 8
                      : startDt.getHours() + startDt.getMinutes() / 60;
                  const endHourFloat =
                    ev.allDay
                      ? 9
                      : endDt.getHours() + endDt.getMinutes() / 60;
                  const topPx = Math.max(0, (startHourFloat - 8) * HOUR_HEIGHT);
                  const heightPx = Math.max(
                    22,
                    (Math.max(endHourFloat - startHourFloat, 0.5)) * HOUR_HEIGHT,
                  );
                  const palette =
                    GOOGLE_CALENDAR_COLORS[ev.colorId || '7'] ||
                    GOOGLE_CALENDAR_COLORS['7'];

                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEvent(ev)}
                      style={{
                        top: `${topPx}px`,
                        height: `${heightPx}px`,
                        backgroundColor: palette.bg,
                        borderColor: palette.border,
                        color: palette.text,
                      }}
                      className="absolute left-1 right-1 rounded-md border px-1.5 py-1 text-left overflow-hidden shadow-xs hover:brightness-95 transition cursor-pointer z-10"
                    >
                      <div className="text-[11px] font-semibold truncate leading-tight">
                        {ev.summary}
                      </div>
                      <div className="text-[10px] font-mono opacity-90 truncate">
                        {ev.allDay
                          ? language === 'ru'
                            ? 'Весь день'
                            : 'All day'
                          : startDt.toLocaleTimeString(locale, {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
          </div>
        </div>
      </div>

      {/* Event Detail Popup */}
      {selectedEvent && (
        <div className="absolute inset-0 z-30 bg-slate-950/30 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-3 h-3 rounded-sm shrink-0"
                  style={{
                    backgroundColor: (
                      GOOGLE_CALENDAR_COLORS[selectedEvent.colorId || '7'] ||
                      GOOGLE_CALENDAR_COLORS['7']
                    ).bg,
                  }}
                />
                <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 truncate">
                  {selectedEvent.summary}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="font-mono">
                  {new Date(selectedEvent.start).toLocaleString(locale)} —{' '}
                  {new Date(selectedEvent.end).toLocaleTimeString(locale, {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>

              {selectedEvent.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  <span>{selectedEvent.location}</span>
                </div>
              )}

              {selectedEvent.hangoutLink && (
                <div className="flex items-center gap-2">
                  <Video className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <a
                    href={selectedEvent.hangoutLink}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    <span>Google Meet</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              {selectedEvent.attendees && selectedEvent.attendees.length > 0 && (
                <div className="flex items-start gap-2 pt-1">
                  <Users className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    {selectedEvent.attendees.map((att, idx) => (
                      <div key={idx}>
                        {att.displayName || att.email}{' '}
                        <span className="text-slate-400">({att.responseStatus || 'invited'})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedEvent.description && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 whitespace-pre-wrap leading-relaxed">
                  {selectedEvent.description}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => handleDeleteEvent(selectedEvent.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{language === 'ru' ? 'Удалить' : 'Delete'}</span>
              </button>
              {selectedEvent.htmlLink && (
                <a
                  href={selectedEvent.htmlLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <span>
                    {language === 'ru' ? 'Открыть в Google' : 'Open in Google'}
                  </span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Event Modal */}
      {showCreateModal && (
        <div className="absolute inset-0 z-30 bg-slate-950/30 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateEvent}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                {language === 'ru' ? 'Новое событие в Google Календаре' : 'New calendar event'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              required
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder={language === 'ru' ? 'Название встречи' : 'Event title'}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />

            <div className="grid grid-cols-3 gap-2">
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <input
                type="time"
                value={newStartTime}
                onChange={(e) => setNewStartTime(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <input
                type="time"
                value={newEndTime}
                onChange={(e) => setNewEndTime(e.target.value)}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {Object.entries(GOOGLE_CALENDAR_COLORS).map(([cid, col]) => (
                <button
                  key={cid}
                  type="button"
                  onClick={() => setNewColorId(cid)}
                  style={{ backgroundColor: col.bg }}
                  className={`w-5 h-5 rounded-full cursor-pointer ${
                    newColorId === cid ? 'ring-2 ring-offset-2 ring-blue-600' : ''
                  }`}
                />
              ))}
            </div>

            <textarea
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder={language === 'ru' ? 'Описание...' : 'Description...'}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                {language === 'ru' ? 'Отмена' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
              >
                {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{language === 'ru' ? 'Сохранить' : 'Save'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

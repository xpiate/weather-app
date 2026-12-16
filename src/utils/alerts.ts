import { WEATHER_API_ORIGIN } from './weatherApi';

export type AlertSeverity = 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';

/** One active NWS watch, warning or advisory for a forecast point. */
export interface WeatherAlert {
  id: string,
  /** "Winter Storm Warning" */
  event: string,
  severity: AlertSeverity,
  /** Local to the area, e.g. "2026-12-16T00:00:00-06:00"; null if not given */
  onset: string | null,
  /** When the weather itself ends; null when the NWS hasn't said ("until further notice") */
  ends: string | null,
  /** "NWS Mobile AL" */
  senderName: string,
  /** Short summary the NWS puts above the text, if any */
  headline: string,
  /** Paragraphs of the alert text; "* WHAT...Snow" style lines come back with their label split off */
  description: AlertParagraph[],
  /** What to do, as paragraphs; empty if the alert gives none */
  instruction: string[],
}

export interface AlertParagraph {
  /** "What", "Where", "When", "Impacts"... for the NWS's labelled lines; null for plain text */
  label: string | null,
  text: string,
}

const SEVERITIES: AlertSeverity[] = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];
const URGENCIES = ['Immediate', 'Expected', 'Future', 'Past', 'Unknown'];

const rank = (list: string[], value: string) => {
  const i = list.indexOf(value);
  return i === -1 ? list.length : i;
};

// NWS text is hard-wrapped at ~70 columns, with blank lines between paragraphs
function paragraphs(text: unknown): string[] {
  if (typeof text !== 'string') return [];
  return text
    .split(/\n\s*\n/)
    .map(p => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
}

// "* WHAT...Snow expected." -> { label: 'What', text: 'Snow expected.' }
function labelled(paragraph: string): AlertParagraph {
  const m = /^\*\s*([A-Z][A-Z /]+?)\.{3}\s*(.*)$/.exec(paragraph);
  if (!m) return { label: null, text: paragraph };
  const label = m[1].toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  return { label, text: m[2] };
}

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const time = (value: unknown) => (typeof value === 'string' && !isNaN(Date.parse(value)) ? value : null);

/** Most urgent first: severity, then how soon, then which starts first. */
function compareAlerts(a: WeatherAlert & { urgency: string }, b: WeatherAlert & { urgency: string }) {
  return rank(SEVERITIES, a.severity) - rank(SEVERITIES, b.severity)
    || rank(URGENCIES, a.urgency) - rank(URGENCIES, b.urgency)
    || Date.parse(a.onset ?? '') - Date.parse(b.onset ?? '')
    || 0;
}

/**
 * Active watches, warnings and advisories covering a point, most urgent first.
 * Never throws: on any failure it resolves to an empty list, so alerts can't take
 * the forecast down with them.
 */
export async function fetchActiveAlerts(latitude: number, longitude: number): Promise<WeatherAlert[]> {
  try {
    const res = await fetch(`${WEATHER_API_ORIGIN}/alerts/active?point=${latitude},${longitude}&status=actual`);
    if (!res.ok) return [];
    const features = (await res.json()).features;
    if (!Array.isArray(features)) return [];

    const props = features.map(f => f?.properties).filter(p => p && typeof p.id === 'string' && p.event);

    // An update or cancellation lists the message it replaces; show only the newest
    const replaced = new Set<string>();
    for (const p of props) {
      for (const ref of Array.isArray(p.references) ? p.references : []) {
        if (typeof ref?.identifier === 'string') replaced.add(ref.identifier);
      }
    }

    const now = Date.now();
    return props
      .filter(p => !replaced.has(p.id) && p.messageType !== 'Cancel')
      // The service worker can hand back a cached list when offline: drop what's over
      .filter(p => {
        const over = time(p.ends) ?? time(p.expires);
        return !over || Date.parse(over) > now;
      })
      .map(p => ({
        id: p.id,
        event: str(p.event),
        severity: SEVERITIES.includes(p.severity) ? p.severity : 'Unknown',
        urgency: str(p.urgency),
        onset: time(p.onset) ?? time(p.effective),
        ends: time(p.ends),
        senderName: str(p.senderName),
        headline: str(p.parameters?.NWSheadline?.[0]),
        description: paragraphs(p.description).map(labelled),
        instruction: paragraphs(p.instruction),
      }))
      .sort(compareAlerts)
      .map(({ urgency, ...alert }) => alert);
  } catch (err) {
    console.warn('Could not load weather alerts', err);
    return [];
  }
}

// NWS times are local to the area they cover ("2026-12-16T09:00:00-06:00"), so read
// the date and clock time straight from the string rather than the viewer's time zone
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/** "Wed 9 AM", "Wed 9:30 AM" in the area's own time. */
export function formatAlertTime(isoTime: string): string {
  const m = LOCAL.exec(isoTime);
  if (!m) return '';
  const [, y, mo, d, h, min] = m.map(Number);
  const weekday = new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const clock = `${h % 12 || 12}${min ? `:${String(min).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
  return `${weekday} ${clock}`;
}

/** "Until Wed 9 AM", "From Tue 6 PM until Wed 9 AM", or "" if the alert gives no times. */
export function alertTimeRange(alert: WeatherAlert, now = Date.now()): string {
  const { onset, ends } = alert;
  const until = ends ? `until ${formatAlertTime(ends)}` : '';
  const range = onset && Date.parse(onset) > now
    ? `from ${formatAlertTime(onset)}${until ? ` ${until}` : ''}`
    : until;
  return range ? range[0].toUpperCase() + range.slice(1) : '';
}

const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatDisplayDate(isoOrRaw: string | undefined, format = 'MMMM D, YYYY'): string {
  if (!isoOrRaw) return '';
  const str = String(isoOrRaw).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return str;

  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const dayNum = Number(match[3]);
  const dayPad = match[3];
  const monthPad = match[2];

  if (monthIdx < 0 || monthIdx > 11) return str;

  switch (format) {
    case 'YYYY-MM-DD':
      return `${year}-${monthPad}-${dayPad}`;
    case 'DD/MM/YYYY':
      return `${dayPad}/${monthPad}/${year}`;
    case 'MM/DD/YYYY':
      return `${monthPad}/${dayPad}/${year}`;
    case 'MMM D, YYYY':
      return `${MONTHS_SHORT[monthIdx]} ${dayNum}, ${year}`;
    case 'MMMM D, YYYY':
    default:
      return `${MONTHS_LONG[monthIdx]} ${dayNum}, ${year}`;
  }
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

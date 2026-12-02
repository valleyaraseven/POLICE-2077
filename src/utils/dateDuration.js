export const calculateCompleteYears = (startValue, endValue, inclusiveEnd = false) => {
  const parseDate = (value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return null;
    const [year, month, day] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1
      || date.getUTCDate() !== day) return null;
    return date;
  };
  const start = parseDate(startValue);
  const end = parseDate(endValue);
  if (!start || !end || end < start) return null;
  if (inclusiveEnd) end.setUTCDate(end.getUTCDate() + 1);
  let years = end.getUTCFullYear() - start.getUTCFullYear();
  if (end.getUTCMonth() < start.getUTCMonth()
    || (end.getUTCMonth() === start.getUTCMonth() && end.getUTCDate() < start.getUTCDate())) {
    years -= 1;
  }
  return Math.max(0, years);
};

export const calculatePublicServiceYears = (startDate, today = new Date()) => {
  if (!startDate) return null;
  const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const years = calculateCompleteYears(startDate, todayValue);
  return years === null ? null : String(years);
};

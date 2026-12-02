export const calculateServiceYears = (startDate, today = new Date()) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startDate || ''));
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1
    || date.getDate() !== day || date > new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
    return null;
  }

  return today.getFullYear() - year
    - (today.getMonth() + 1 < month
      || (today.getMonth() + 1 === month && today.getDate() < day) ? 1 : 0);
};

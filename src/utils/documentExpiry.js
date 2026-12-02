const toUtcDay = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (date.getUTCFullYear() !== Number(match[1])
    || date.getUTCMonth() !== Number(match[2]) - 1
    || date.getUTCDate() !== Number(match[3])) return null;
  return date;
};

export const documentExpiryStatus = (dateValue, currentDate = new Date()) => {
  const expiryDate = toUtcDay(dateValue);
  if (!expiryDate) {
    return { status: 'Fecha pendiente', daysRemaining: null, alert: true };
  }

  const today = new Date(Date.UTC(
    currentDate.getUTCFullYear(),
    currentDate.getUTCMonth(),
    currentDate.getUTCDate()
  ));
  const daysRemaining = Math.round((expiryDate - today) / 86400000);
  if (daysRemaining < 0) return { status: 'Vencido', daysRemaining, alert: true };
  if (daysRemaining === 0) return { status: 'Vence hoy', daysRemaining, alert: true };
  if (daysRemaining <= 30) return { status: 'Vence pronto', daysRemaining, alert: true };
  return { status: 'Vigente', daysRemaining, alert: false };
};

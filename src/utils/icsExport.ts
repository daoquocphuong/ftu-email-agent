function formatIcsDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    return fallback.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  }
  return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

export function generateIcsContent(params: {
  title: string;
  description: string;
  deadlineIso?: string;
  location?: string;
}): string {
  const startIso = params.deadlineIso || new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
  const startDate = new Date(startIso);
  const reminderStart = new Date(startDate.getTime() - 60 * 60 * 1000); // 1 hour before deadline
  const uid = `ftu-agent-${Date.now()}@ftu.edu.vn`;
  const cleanDesc = params.description.replace(/\r?\n/g, '\\n').replace(/,/g, '\\,');
  const cleanTitle = params.title.replace(/,/g, '\\,');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FTU Email AI Agent//VN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
    `DTSTART:${formatIcsDate(reminderStart.toISOString())}`,
    `DTEND:${formatIcsDate(startDate.toISOString())}`,
    `SUMMARY:[FTU Deadline] ${cleanTitle}`,
    `DESCRIPTION:${cleanDesc}`,
    `LOCATION:${params.location || 'Trường Đại học Ngoại thương (FTU)'}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT24H',
    'ACTION:DISPLAY',
    `DESCRIPTION:Nhắc nhở trước 24h: ${cleanTitle}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Only complete sentences copied from the verified report can reach the UI.
export function summarySentences(score, explanation, band) {
  if (!score?.grade || !['grade_only', 'scored'].includes(score.status)) return [];
  // Split only at a sentence boundary, preserving decimals.
  return [explanation, band].flatMap(text => text.split(/(?<=\.)\s+/)).filter(Boolean);
}

export function verifiedSummary(output, sentences, grade) {
  if (typeof output !== 'string') return '';
  const parts = output.trim().split(/(?<=\.)\s+/);
  if (!parts.length || parts.length > 3 || parts.some(part => !sentences.includes(part))) return '';
  if (!parts.some(part => part.toLowerCase().includes('grade ' + grade.toLowerCase()))) return '';
  return [...new Set(parts)].join(' ');
}

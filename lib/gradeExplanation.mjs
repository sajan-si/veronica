import { gradeBands } from "./nutritionScoring.mjs";
import { labelFields } from "./labelFields.mjs";
import { nutritionBasisLabel } from "./nutritionDisplay.mjs";
import model from './explainerModel.mjs';

const labels = ['Energy', 'Total sugars', 'Saturated fat', 'Salt', 'Specified sweeteners'];

export function predictContributor(points) {
  const logits = model.weights.map((weights, c) =>
    weights.reduce((sum, w, i) => sum + w * points[i], model.bias[c]));
  return logits.indexOf(Math.max(...logits));
}

export function explainGrade(score) {
  if (!score) return 'Scan the label to calculate a grade.';
  const {status, grade, rawScore, scoreRange, breakdown} = score;
  if (status === 'not_applicable') return 'This product falls outside the scoring rules.';
  if (status === 'invalid_input') return 'Check the label values and units before calculating a grade.';
  const fieldNames = {fibreG:'fibre', proteinG:'protein', sugarsG:'total sugars', saltG:'salt or sodium',
    energyKj:'energy', saturatedFatG:'saturated fat', totalFatG:'total fat',
    eligiblePlantPercent:'the percentage of eligible plant ingredients', hasSpecifiedSweeteners:'sweetener information'};
  const missing = (score.missingFields || []).map(key => fieldNames[key]).filter(Boolean);
  const missingNote = missing.length ? ' Missing from the calculation: ' + missing.join(', ') + '.' : '';
  if (status === 'insufficient_data' && scoreRange) {
    return `The possible scores run from ${scoreRange.min} to ${scoreRange.max} and span more than one grade. More label information is needed.${missingNote}`;
  }
  if (status === 'grade_only' && grade && scoreRange) {
    const known = model.features.map((key, i) => [labels[i], breakdown?.negative?.[key]])
      .filter(([, points]) => Number.isFinite(points) && points > 0)
      .sort((a, b) => b[1] - a[1]);
    const drivers = known.length ? ' Known penalty points include ' +
      known.map(([label, points]) => label.toLowerCase() + ' (' + points + ')').join(', ') + '.' : '';
    return `Every possible score from ${scoreRange.min} to ${scoreRange.max} gives grade ${grade}. The exact score depends on missing information.${drivers}${missingNote}`;
  }
  if (status !== 'scored' || !grade) return 'More product information is needed to explain the grade.';
  if (breakdown?.waterException) return `Plain water receives grade ${grade} under the water rule.`;
  const credits = Object.entries(breakdown?.positive || {}).filter(([, value]) => value > 0);
  const creditNames = {fibre:'fibre', protein:'protein', eligiblePlants:'eligible plant ingredients'};
  const deductions = credits.map(([key, value]) => `${value} for ${creditNames[key] || key}`);
  const total = breakdown?.negativeTotal;
  let arithmetic = '';
  if (Number.isFinite(total) && credits.reduce((sum, [, value]) => sum + value, rawScore) === total) {
    arithmetic = deductions.length
      ? `The rules add ${total} penalty points, then subtract ${deductions.join(' and ')}. `
      : `The rules add ${total} penalty points. No points are deducted. `;
  }
  const summary = arithmetic + `The score is ${rawScore}, which gives grade ${grade}.`;
  if (!Number.isFinite(rawScore)) return `This product received grade ${grade}.`;
  const points = model.features.map(key => breakdown?.negative?.[key]);
  if (!points.every(Number.isFinite)) return summary;
  const max = Math.max(...points);
  if (max === 0) return 'No penalty points were added. ' + summary;
  const tied = labels.filter((_, i) => points[i] === max);
  if (tied.length > 1) return `${tied.join(' and ')} each contributed ${max} penalty ${max === 1 ? 'point' : 'points'}. ${summary}`;
  const candidate = predictContributor(points);
  // Suppress unverified model claims. All displayed numbers come from the scorer.
  if (points[candidate] !== max) return summary;
  return `${labels[candidate]} contributed the most penalty points (${max}). ${summary}`;
}

export function explainBand(score) {
  if (!score?.grade || score.category === 'water') return '';
  const bands = gradeBands(score.category);
  const index = bands.findIndex(band => band.letter === score.grade);
  if (index < 0) return '';
  const {min, max} = bands[index];
  const range = min === null ? max + ' or below' : max === null ? min + ' or above' : min + ' to ' + max;
  const previous = bands[index - 1];
  const basis = score.normalized?.basis === 'per_100ml' ? '100 ml' : '100 g';
  return 'For this category, Veronica compares products per ' + basis + '. Grade ' + score.grade +
    ' covers scores of ' + range + '.' + (previous ? ' Grade ' + previous.letter + ' requires ' +
    previous.max + ' or below.' : '') + (score.category === 'beverage' ? ' A is reserved for plain water.' : '');
}

function labelText(value) {
  if (Array.isArray(value)) return value.map(labelText).filter(Boolean).join(', ');
  return typeof value === 'string' && !/^(unknown(?: product)?|n\/a)$/i.test(value.trim()) ? value.trim() : '';
}

export function productDetails(product = {}, name) {
  const nutrition = product.nutrition || {};
  const facts = [
    ['Product', labelText(name) || labelText(product.product_name) || 'Name unavailable'],
    ['Category', labelText(product.product_category)], ['Brand', labelText(product.brand)],
    ['Pack size', labelText(product.product_quantity)], ['Serving size', labelText(nutrition.serving_size)],
    ['Ingredients', labelText(product.ingredients) || 'Ingredient list unavailable'],
    ['Allergen statement', labelText(product.allergens) || 'Unavailable. Check the packet for allergens.'],
    ['Possible traces', labelText(product.traces)],
  ].filter(([, value]) => value);
  const amounts = Object.entries(labelFields).flatMap(([key, [label, unit]]) => {
    const value = nutrition[key];
    if ((typeof value !== 'number' && typeof value !== 'string') || !String(value).trim() || !Number.isFinite(Number(value)) || Number(value) < 0) return [];
    return [[label, String(value) + ' ' + unit]];
  });
  return {facts, basis: nutritionBasisLabel(nutrition), amounts};
}

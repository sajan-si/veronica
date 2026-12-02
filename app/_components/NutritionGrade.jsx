import FlanSummary from "./FlanSummary";
import { summarySentences } from "../../lib/flanSummary.mjs";
import { explainGrade, explainBand, productDetails } from "../../lib/gradeExplanation.mjs";

export default function NutritionGrade({ score, product, name }) {
  const labels = {
    energy: 'Energy', sugars: 'Total sugars', saturatedFat: 'Saturated fat',
    salt: 'Salt', sweeteners: 'Sweeteners', fibre: 'Fibre', protein: 'Eligible protein',
    eligiblePlants: 'Eligible fruit, vegetables and legumes',
    energyKj: 'Energy', sugarsG: 'Total sugars', saturatedFatG: 'Saturated fat',
    saltG: 'Salt or sodium', fibreG: 'Fibre', proteinG: 'Protein', totalFatG: 'Total fat',
    eligiblePlantPercent: 'Fruit, vegetable and legume percentage',
    hasSpecifiedSweeteners: 'Sweetener information', eligibility: 'Supported product category',
  };
  const details = productDetails(product, name);
  const explanation = explainGrade(score);
  const band = explainBand(score);
  const sentences = summarySentences(score, explanation, band);
  const status = score?.status;
  return (
    <details className="mt-3 rounded-xl border border-slate-200 bg-white/80 p-3 text-xs text-slate-700">
      <summary className="cursor-pointer font-semibold">
        {score?.grade ? `Product details and why grade ${score.grade}?` : 'Product details and grading status'}
      </summary>
      <dl className="mt-3 space-y-1">{details.facts.map(([key, value]) =>
        <div key={key}><dt className="inline font-semibold">{key}: </dt><dd className="inline">{value}</dd></div>
      )}</dl>
      <h3 className="mt-3 font-semibold">Nutrition on the packet · {details.basis}</h3>
      {details.amounts.length ? <ul>{details.amounts.map(([key, value]) =>
        <li key={key}>{key}: {value}</li>
      )}</ul> : <p>No nutrient amounts available.</p>}
      <h3 className="mt-3 font-semibold">How Veronica chose the grade</h3>
      <p>A is the most favourable nutrition grade and E is the least favourable. Lower point totals are better.</p>
      <p>{band}</p>
      <p className="mt-2">{explanation}</p>
      {sentences.length > 0 && <FlanSummary key={JSON.stringify(sentences)} sentences={sentences} grade={score.grade} />}
      {score?.rawScore != null && <p className="mt-2">Raw score: {score.rawScore}</p>}
      {status === 'grade_only' && <p className="mt-2">Possible raw score: {score.scoreRange.min}–{score.scoreRange.max}</p>}
      {score?.missingFields?.length > 0 && <p className="mt-2">Missing: {score.missingFields.map(key => labels[key] || key).join(', ')}</p>}
      {score?.issues?.map((issue, i) => <p className="mt-1" key={i}>{issue}</p>)}
      {score?.breakdown?.negative && (
        <table className="mt-3 w-full text-left">
          <thead><tr><th>Component</th><th>Points</th></tr></thead>
          <tbody>
            {Object.entries(score.breakdown.negative).map(([key,value]) => <tr key={key}><td>{labels[key] || key}</td><td>{value == null ? 'Unknown' : `+${value}`}</td></tr>)}
            {Object.entries(score.breakdown.positive).map(([key,value]) => <tr key={key}><td>{labels[key] || key}</td><td>{value == null ? 'Unknown' : `−${value}`}</td></tr>)}
          </tbody>
        </table>
      )}
      {score?.breakdown?.proteinEligible === false && <p className="mt-2">Protein points do not apply under this category’s scoring rules.</p>}
      <p className="mt-2">Nutrition quality is separate from allergies and personal dietary needs.</p>
    </details>
  );
}
